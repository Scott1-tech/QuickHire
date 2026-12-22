import React from 'react';
import { api } from '../comms/api';
import { store as recruit, svc as leads } from '../recruit/store';
import { addDays, dayKey } from '../recruit/boardModel';
import { connectLine, dialOut, disconnectLine, hangUp, InSession, line, ring, Session, setLineHooks, within } from './line';
import { fromScreening } from '../recruit/quality';
import { Call, callQueue, canDial, canTransfer, digits, formatPhone, Phase, sameNumber, screeningNotes, Text, Voicemail } from './model';

/* One phone for the whole app: the call carries on while you change pages. */
export type Target = { number: string; name?: string; leadId?: string | null };
export type Active = Target & {
  key: string; callId: string | null; kind: 'ringout' | 'browser' | 'own'; direction: 'inbound' | 'outbound'; phase: Phase; message: string;
  startedAt: string; connectedAt: number | null; seconds: number; notes: string; outcome: string; followUp: string; answers: Record<string, string>;
  session: Session | null; held: boolean; muted: boolean; recording: boolean; busy: string;
  consult: { name: string; complete: () => Promise<void>; cancel: () => Promise<void> } | null;
};
export type Incoming = Target & { key: string; session: InSession; replying: boolean };
type Mode = 'browser' | 'phone';

const MY_PHONE = 'qh_my_phone', MODE = 'qh_phone_mode';
const read = (k: string) => { try { return localStorage.getItem(k) || ''; } catch { return ''; } };
const write = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* private window */ } };

export const phone = {
  open: false, dial: '', target: null as Target | null, active: null as Active | null, others: [] as Active[], incoming: [] as Incoming[], starting: false, error: '',
  mode: (read(MODE) === 'phone' ? 'phone' : 'browser') as Mode, myPhone: read(MY_PHONE), line,
  calls: [] as Call[], voicemails: [] as Voicemail[], connected: false, setup: '', historyError: '', loaded: false,
  texts: [] as Text[], textError: '', textsLoaded: false,
  queueOn: false, queueSkipped: [] as string[],
};
const listeners = new Set<() => void>();
const emit = () => { ring(phone.incoming.length > 0); listeners.forEach((l) => l()); };
export function usePhone() {
  const [, force] = React.useReducer((x: number) => x + 1, 0);
  React.useEffect(() => { listeners.add(force); return () => { listeners.delete(force); }; }, []);
  return phone;
}

/* ── who is it ── */
export const leadFor = (number: string, leadId?: string | null) =>
  recruit.leads.find((l: any) => leadId && l.id === leadId) || recruit.leads.find((l: any) => sameNumber(l.phone, number));
export const nameFor = (c: { number: string; name?: string; leadId?: string | null }): string => leadFor(c.number, c.leadId)?.name || c.name || '';
/** Any lead with this number marked Do-Not-Contact blocks it, whichever record the call started from. */
export const isBlocked = (number: string) => recruit.leads.some((l: any) => l.consent?.doNotContact && sameNumber(l.phone, number));

/* ── history ── */
export async function loadCalls() {
  try {
    const r = await api.calls();
    Object.assign(phone, { calls: r.calls, voicemails: r.voicemails, connected: r.connected, setup: r.setup, historyError: r.error });
    if (phone.connected && phone.mode === 'browser' && line.status === 'off') connectLine();
  } catch { phone.historyError = "Call history couldn't be loaded. Trying again shortly."; }
  phone.loaded = true; emit();
}
export async function saveNotes(call: Call, patch: { outcome?: string; notes?: string }): Promise<boolean> {
  try { await api.saveCall(call.id, patch); } catch { return false; }
  phone.calls = phone.calls.map((c) => (c.id === call.id ? { ...c, ...patch } as Call : c)); emit(); return true;
}
export async function playVoicemail(id: string) {
  const url = await api.callAudio('voicemail', id);
  phone.voicemails = phone.voicemails.map((v) => (v.id === id ? { ...v, unread: false } : v)); emit(); return url;
}

/* ── dial pad ── */
export function openPhone(target?: Target) {
  phone.open = true;
  if (!phone.loaded) loadCalls();
  if (target && !phone.active) { phone.target = target; phone.dial = target.number; phone.error = ''; }
  emit();
}
export function closePhone() { phone.open = false; emit(); }
export function setDial(value: string) { phone.dial = value; phone.error = ''; if (phone.target && !sameNumber(phone.target.number, value)) phone.target = null; emit(); }
export function setMyPhone(value: string) { phone.myPhone = value; phone.error = ''; write(MY_PHONE, value); emit(); }
export function setMode(mode: Mode) {
  if (mode === phone.mode || phone.active || phone.starting) return;
  phone.mode = mode; phone.error = ''; write(MODE, mode);
  if (mode === 'browser') connectLine(); else { phone.incoming = []; disconnectLine(); }
  emit();
}
export const retryLine = () => { line.status = 'off'; connectLine(true); };

function target(): Target {
  const lead = leadFor(phone.dial, phone.target?.leadId);
  return { number: phone.dial, name: lead?.name || phone.target?.name || '', leadId: lead?.id || null };
}
let count = 0;
const newCall = (t: Target, p: Partial<Active>): Active => ({
  ...t, key: `c${++count}`, callId: null, kind: 'own', direction: 'outbound', phase: 'ringing_them', message: '', startedAt: new Date().toISOString(), connectedAt: null, seconds: 0,
  notes: '', outcome: '', followUp: '', answers: {}, session: null, held: false, muted: false, recording: false, busy: '', consult: null, ...p,
});
export const isLive = (a: Active | null) => !!a && a.phase !== 'ended' && a.phase !== 'failed';
export const secondsSoFar = (a: Active) => (a.connectedAt && isLive(a) ? Math.floor((Date.now() - a.connectedAt) / 1000) : a.seconds);
function apply(a: Active, phase: Phase, message = '') {
  if (!isLive(a)) return;
  if (phase === 'connected' && !a.connectedAt) a.connectedAt = Date.now();
  if (phase === 'ended' || phase === 'failed') a.seconds = secondsSoFar(a);
  a.phase = phase; a.message = message;
}

/* ── placing a call ── */
export async function startCall() {
  if (phone.starting || phone.active) return;
  const browser = phone.mode === 'browser';
  const parked = browser && /^\*\d{3,5}$/.test(phone.dial.trim());
  if (!parked && !canDial(phone.dial)) { phone.error = 'Enter a 10-digit US or Canadian number.'; return emit(); }
  if (isBlocked(phone.dial)) { phone.error = 'This driver is marked Do-Not-Contact.'; return emit(); }
  phone.starting = true; phone.error = ''; emit();
  const to = target();
  try {
    const r = await api.placeCall({ to: to.number, name: to.name, leadId: to.leadId, ...(browser ? { browser: true } : { from: phone.myPhone }) });
    if (!r.ok) phone.error = r.message;
    else if (browser) dialInBrowser(newCall(to, { kind: 'browser', callId: r.call.id, message: '' }), r.call.number, r.callerId);
    else { phone.active = newCall(to, { kind: 'ringout', callId: r.call.id, phase: 'ringing_me' }); apply(phone.active, r.phase, r.message); poll(); }
  } catch { phone.error = 'The call may not have started. Check your phone before trying again.'; }
  phone.starting = false; emit();
}
function dialInBrowser(a: Active, number: string, callerId: string) {
  phone.active = a;
  dialOut(number, callerId, (s) => {
    a.session = s;
    s.once('failed', () => { apply(a, 'failed', "The call couldn't be connected."); emit(); });
    if (!isLive(a)) hangUp(s).catch(() => {});
    follow(a, s); emit();
  }).catch((e: any) => {
    const mic = e?.name === 'NotAllowedError' ? 'Allow the microphone in your browser, then try again.' : e?.name === 'NotFoundError' ? 'No microphone was found on this computer.' : "The call couldn't be connected.";
    apply(a, 'failed', mic); a.session?.dispose(); emit();
  });
}
/** Keep the call card in step with the line. */
function follow(a: Active, s: Session) {
  const live = () => { apply(a, 'connected'); emit(); };
  if (s.state === 'answered') live(); else s.once('answered', live);
  s.once('disposed', () => { a.consult = null; a.held = false; apply(a, 'ended', a.message); emit(); });
}
/** Calling from your own phone: QuickHire can't see the call, so it only takes the notes. */
export function noteOwnCall() {
  if (isBlocked(phone.dial)) return;
  phone.active = newCall(target(), { phase: 'ended' }); emit();
}

let timer: any = null;
function poll() {
  clearTimeout(timer);
  const a = phone.active; if (!a || a.kind !== 'ringout' || !isLive(a) || !a.callId) return;
  timer = setTimeout(async () => {
    try { const r = await api.callStatus(a.callId!); if (r.ok) apply(a, r.phase, r.message); else if (isLive(a)) a.message = r.message; }
    catch { if (isLive(a)) a.message = 'Lost touch with the call. Still checking…'; }
    if (phone.active === a) { emit(); poll(); }
  }, a.phase === 'connected' ? 5000 : 2000);
}

/* ── during a call ── */
export async function endCall() {
  const a = phone.active; if (!a || !isLive(a)) return;
  if (a.kind === 'browser') {
    const s = a.session; apply(a, 'ended'); emit();
    if (s) try { await hangUp(s); } catch { s.dispose(); a.message = "RingCentral didn't confirm the hang-up. If the call is still going, close this tab."; emit(); }
    return;
  }
  const wasConnected = a.phase === 'connected';
  let message = 'Hang up your phone to end the call.';
  if (!wasConnected && a.callId) {
    message = 'If your phone is still ringing or connected, hang it up.';
    try { const r = await api.cancelCall(a.callId); if (!r.ok) message = `RingCentral couldn't stop the call. ${message}`; } catch { message = `The call couldn't be stopped from here. ${message}`; }
  }
  apply(a, 'ended', message); emit();
}
/** Run one in-call action, showing it as busy and explaining a failure instead of hiding it. */
async function act(a: Active, name: string, failed: string, run: (s: Session) => void | Promise<unknown>) {
  if (!a.session || a.busy) return;
  a.busy = name; a.message = ''; emit();
  try { await within(run(a.session), name === 'transfer' ? 45000 : 15000); } catch { if (isLive(a)) a.message = failed; }
  a.busy = ''; emit();
}
export const toggleMute = (a: Active) => act(a, 'mute', "Mute didn't work.", (s) => { if (a.muted) s.unmute(); else s.mute(); a.muted = !a.muted; });
export const toggleHold = (a: Active) => act(a, 'hold', "Hold didn't work. Try again.", async (s) => { if (a.held) await s.unhold(); else await s.hold(); a.held = !a.held; if (!a.held && a.muted) s.mute(); });
export const toggleRecording = (a: Active) => act(a, 'record', "Recording couldn't be changed. Check that call recording is on in RingCentral.", async (s) => {
  const r = a.recording ? await s.stopRecording() : await s.startRecording();
  if (r && r.code !== 0) throw new Error(r.description);
  a.recording = !a.recording;
});
export const sendKey = (a: Active, key: string) => { try { a.session?.sendDtmf(key); } catch { a.message = "The keypad didn't work."; emit(); } };
export const parkCall = (a: Active) => act(a, 'park', "The call couldn't be parked.", async (s) => {
  const r = await s.park(); if (r.code !== 0) throw new Error(r.description);
  apply(a, 'ended', `Parked. Dial *${r['park extension']} to pick it up.`); if (!isLive(a)) a.message = `Parked. Dial *${r['park extension']} to pick it up.`;
});
const dialable = (to: string) => { const d = digits(to); return d.length === 10 ? `1${d}` : d; };
export const transferNow = (a: Active, to: string) => act(a, 'transfer', "The transfer didn't go through. You're still on the call.", async (s) => {
  if (!canTransfer(to) || isBlocked(to)) throw new Error('number');
  await s.transfer(dialable(to)); a.message = `Transferred to ${formatPhone(to)}.`; apply(a, 'ended', a.message);
});
/** Talk to the other person first, with the driver on hold. */
export const askFirst = (a: Active, to: string) => act(a, 'transfer', "They couldn't be reached. The driver may still be on hold.", async (s) => {
  if (!canTransfer(to) || isBlocked(to)) throw new Error('number');
  a.held = true;
  const { complete, cancel, newSession } = await s.warmTransfer(dialable(to));
  if (newSession.state === 'disposed' || newSession.state === 'failed') throw new Error('unreachable');
  a.consult = { name: formatPhone(to), complete, cancel };
  newSession.once('disposed', () => { if (isLive(a)) { a.consult = null; emit(); } });
});
export const finishTransfer = (a: Active) => act(a, 'transfer', "The transfer didn't go through.", async () => { const c = a.consult!; await c.complete(); a.message = `Transferred to ${c.name}.`; apply(a, 'ended', a.message); });
export const cancelTransfer = (a: Active) => act(a, 'transfer', "The transfer couldn't be cancelled.", async (s) => { await a.consult!.cancel(); a.consult = null; a.held = false; if (a.muted) s.mute(); });
export function editCall(a: Active, patch: Partial<Pick<Active, 'notes' | 'outcome' | 'followUp' | 'answers'>>) { Object.assign(a, patch); emit(); }

/** Put the current call on hold and pick up another one that's waiting. */
export async function switchTo(key: string) {
  const next = phone.others.find((o) => o.key === key); if (!next) return;
  try { await setAside(); } catch { return; } // the call card already says why
  phone.others = phone.others.filter((o) => o !== next); phone.active = next; emit();
  if (isLive(next) && next.held) await toggleHold(next);
}
async function setAside() {
  const a = phone.active; if (!a) return;
  if (isLive(a) && a.session && !a.held) await toggleHold(a);
  if (isLive(a) && !a.held) throw new Error('hold'); // never talk to two people at once by accident
  phone.others = [...phone.others, a]; phone.active = null;
}

/* ── incoming calls ── */
function onIncoming(session: InSession) {
  let name = ''; try { name = session.rcApiCallInfo?.callerIdName || ''; } catch { /* no caller details */ }
  let number = ''; try { number = session.remoteNumber; } catch { /* hidden number */ } const lead = leadFor(number);
  const call: Incoming = { key: `i${++count}`, session, number, name: lead?.name || name, leadId: lead?.id || null, replying: false };
  phone.incoming = [...phone.incoming, call];
  session.once('disposed', () => { if (phone.incoming.includes(call)) { drop(call); setTimeout(loadCalls, 3000); } });
  emit();
}
const drop = (i: Incoming) => { phone.incoming = phone.incoming.filter((x) => x !== i); emit(); };
export async function answer(i: Incoming) {
  try { await setAside(); } catch { phone.error = "Your current call couldn't be put on hold, so the new one wasn't answered."; return emit(); }
  const a = newCall(i, { kind: 'browser', direction: 'inbound', session: i.session, phase: 'ringing_them', message: '' });
  follow(a, i.session); phone.active = a; phone.open = true; drop(i);
  try { await i.session.answer(); apply(a, 'connected'); }
  catch (e: any) { apply(a, 'failed', e?.name === 'NotAllowedError' ? 'Allow the microphone in your browser to answer calls.' : "The call couldn't be answered."); }
  emit();
}
const leave = async (i: Incoming, run: () => Promise<unknown>) => { drop(i); try { await run(); } catch { /* the caller hung up first */ } setTimeout(loadCalls, 3000); };
export const decline = (i: Incoming) => leave(i, () => i.session.decline());
export const toVoicemail = (i: Incoming) => leave(i, () => i.session.toVoicemail());
export const replyWith = (i: Incoming, text: string) => leave(i, () => i.session.reply(text));
export function startReply(i: Incoming) { i.replying = true; i.session.startReply().catch(() => {}); emit(); }

/* ── wrapping up ── */
export const FOLLOW_UPS = [['', 'None'], ['1', 'Tomorrow'], ['3', 'In 3 days'], ['7', 'Next week']];
/** Save the outcome and notes, put the call on the lead's timeline and plan the next step. */
export async function finishCall(outcomeLabel: string): Promise<boolean> {
  const a = phone.active; if (!a) return false;
  const notes = [screeningNotes(a.answers), a.notes.trim()].filter(Boolean).join('\n');
  try {
    if (a.callId) await api.saveCall(a.callId, { outcome: a.outcome, notes, durationSec: a.seconds });
    else await api.logCall({ to: a.number, name: a.name, leadId: a.leadId, outcome: a.outcome, notes, durationSec: a.seconds, direction: a.direction, browser: a.kind === 'browser', startedAt: a.startedAt });
  } catch { return false; }
  if (a.leadId && leads.lead(a.leadId)) {
    if (Object.keys(a.answers).length) leads.update(a.leadId, fromScreening(leads.lead(a.leadId), a.answers));
    leads.logComm(a.leadId, { channel: 'call', direction: a.direction, outcome: outcomeLabel, duration: a.seconds, note: notes });
    if (a.followUp) leads.planActivity(a.leadId, dayKey(addDays(new Date(), Number(a.followUp))));
  }
  if (phone.queueOn && a.leadId) phone.queueSkipped = [...phone.queueSkipped, a.leadId];
  resetPhone(); loadCalls(); return true;
}
export function resetPhone() {
  clearTimeout(timer);
  Object.assign(phone, { active: phone.others[0] || null, others: phone.others.slice(1), target: null, dial: '', error: '' });
  if (phone.queueOn && !phone.active) loadNext(); else emit();
}

/* ── call list: work through leads one at a time. Every call still needs a click. ── */
export const queue = () => callQueue(recruit.leads, phone.calls).filter((l) => !phone.queueSkipped.includes(l.id) && !isBlocked(l.phone));
function loadNext() {
  const next = queue()[0];
  if (next) Object.assign(phone, { target: { number: next.phone, name: next.name, leadId: next.id }, dial: formatPhone(next.phone), error: '' }); else phone.queueOn = false;
  emit();
}
export function startQueue() { phone.queueOn = true; phone.queueSkipped = []; phone.open = true; if (!phone.active) loadNext(); else emit(); }
export function stopQueue() { Object.assign(phone, { queueOn: false, target: null, dial: '' }); emit(); }
export function skipLead() { const id = phone.target?.leadId; if (id) phone.queueSkipped = [...phone.queueSkipped, id]; loadNext(); }

/* ── texts ── */
export async function loadTexts() {
  try { const r = await api.texts(); phone.texts = r.texts; phone.textError = r.error; } catch { phone.textError = "Messages couldn't be loaded. Trying again shortly."; }
  phone.textsLoaded = true; emit();
}
export async function sendText(number: string, text: string): Promise<string> {
  if (isBlocked(number)) return 'This driver is marked Do-Not-Contact.';
  try {
    const r = await api.sendText({ to: number, text }); if (!r.ok) return r.message;
    phone.texts = [...phone.texts, r.text]; const lead = leadFor(number);
    if (lead) leads.logComm(lead.id, { channel: 'sms', direction: 'outbound', outcome: 'sent', note: text });
    emit(); return '';
  } catch { return 'The message may not have been sent. Check the conversation before trying again.'; }
}
export async function markTextsRead(ids: string[]) {
  if (!ids.length) return;
  phone.texts = phone.texts.map((t) => (ids.includes(t.id) ? { ...t, unread: false } : t)); emit();
  try { await api.readTexts(ids.slice(-50)); } catch { /* shows as unread again on the next refresh */ }
}

setLineHooks({ changed: emit, incoming: onIncoming });
if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', (e) => { if ([phone.active, ...phone.others].some((a) => a?.kind === 'browser' && isLive(a))) e.preventDefault(); });
  window.addEventListener('pagehide', () => { if (line.status !== 'off') disconnectLine(); });
  window.addEventListener('pageshow', (e) => { if (e.persisted) loadCalls(); });
}
