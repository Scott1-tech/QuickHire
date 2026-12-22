/* The Calls page's data: RingCentral's own log, voicemail and texts, joined with
   the calls QuickHire saved. Placing calls stays in ./store. */
import React from 'react';
import { api, MY_ID, session } from '../shell/session';
import { store as recruitStore, svc as recruitSvc } from '../recruit/store';
import { normalizePhone, phoneKey, samePhone } from './number';
import { blockedLead, findRecords, openDialer, setAfterCall, store as phone, updateHistory, type Call } from './store';

export type LogCall = {
  id: string; localId?: string; direction: 'inbound' | 'outbound'; number: string; name: string; location: string;
  startedAt: string; durationSec: number; recordingId: string | null; outcome: string | null; notes: string;
  result: 'connected' | 'no_answer' | 'missed' | 'voicemail' | 'in_progress';
};
export type Voicemail = { id: string; number: string; name: string; startedAt: string; durationSec: number; unread: boolean };
export type Text = { id: string; direction: 'inbound' | 'outbound'; number: string; name: string; text: string; at: string; unread: boolean; failed: boolean };
export type Thread = { id: string; number: string; name: string; last: Text; unread: number; texts: Text[] };

export const log = {
  loaded: false, connected: false, error: '', calls: [] as LogCall[], voicemails: [] as Voicemail[],
  textsLoaded: false, textError: '', texts: [] as Text[], listOn: false,
};
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
export function useCallLog() {
  const [, force] = React.useReducer((x) => x + 1, 0);
  React.useEffect(() => { listeners.add(force); return () => { listeners.delete(force); }; }, []);
  return log;
}

/* ── rules ── */
const SAME_CALL_MS = 3 * 60000; // RingCentral stamps a call a little before or after we do
const fromLocal = (c: Call): LogCall => ({
  id: c.id, localId: c.id, direction: c.direction, number: c.number, name: c.name || c.remoteName || '', location: '', startedAt: c.startedAt, durationSec: c.duration || 0,
  recordingId: null, outcome: (c.outcome as string) === 'missed' ? null : c.outcome, notes: c.notes || '',
  result: c.answeredAt ? 'connected' : c.direction === 'inbound' ? 'missed' : 'no_answer',
});
/** One list, newest first. A call both sides know about appears once, with our notes on it. */
export function mergeCalls(remote: LogCall[], local: Call[]): LogCall[] {
  const out = remote.map((c) => ({ ...c }));
  for (const c of local) {
    const mine = fromLocal(c);
    const twin = out.find((r) => !r.localId && r.direction === c.direction && samePhone(r.number, c.number) && Math.abs(+new Date(r.startedAt) - +new Date(c.startedAt)) < SAME_CALL_MS);
    if (twin) Object.assign(twin, { localId: c.id, name: mine.name || twin.name, notes: twin.notes || mine.notes, outcome: twin.outcome || mine.outcome });
    else out.push(mine);
  }
  return out.sort((a, b) => +new Date(b.startedAt) - +new Date(a.startedAt));
}
export const allCalls = () => mergeCalls(log.calls, phone.history);
export const isMissed = (c: LogCall) => c.direction === 'inbound' && (c.result === 'missed' || c.result === 'voicemail');

export function dayLabel(iso: string, now = new Date()) {
  const d = new Date(iso); const start = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const ago = Math.round((start(now) - start(d)) / 864e5);
  return ago === 0 ? 'Today' : ago === 1 ? 'Yesterday' : d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
}
export function threads(texts: Text[]): Thread[] {
  const by = new Map<string, Text[]>();
  texts.forEach((t) => { const k = phoneKey(t.number); if (k) by.set(k, [...(by.get(k) || []), t]); });
  return [...by].map(([id, list]) => {
    const sorted = [...list].sort((a, b) => +new Date(a.at) - +new Date(b.at)); const last = sorted[sorted.length - 1];
    return { id, number: last.number, name: sorted.find((t) => t.name)?.name || '', last, unread: sorted.filter((t) => t.unread).length, texts: sorted };
  }).sort((a, b) => +new Date(b.last.at) - +new Date(a.last.at));
}
/** Open leads that are yours or nobody's and weren't called today: soonest follow-up first, nothing planned last. */
export function callQueue(leads: any[], calls: LogCall[], me: string, closed: (l: any) => boolean, now = new Date()): any[] {
  const today = new Set(calls.filter((c) => c.direction === 'outbound' && dayLabel(c.startedAt, now) === 'Today').map((c) => phoneKey(c.number)));
  const blocked = new Set(leads.filter((l) => l.consent?.doNotContact).map((l) => phoneKey(l.phone)));
  const due = (l: any) => (l.nextAction?.title && l.nextAction.status !== 'done' && l.nextAction.due ? +new Date(l.nextAction.due) : Infinity);
  const seen = new Set<string>();
  return leads.filter((l) => {
    const k = phoneKey(l.phone);
    if (closed(l) || (l.ownerId && l.ownerId !== me) || !normalizePhone(l.phone).dialable || blocked.has(k) || today.has(k) || seen.has(k)) return false;
    seen.add(k); return true;
  }).sort((a, b) => { const x = due(a), y = due(b); return x === y ? 0 : x - y; });
}

/* ── loading ── */
export async function loadCalls() {
  if (!session) { log.loaded = true; emit(); return; }
  try { const r = await api('GET', '/calls'); Object.assign(log, { connected: r.connected, error: r.error, calls: r.calls, voicemails: r.voicemails }); }
  catch { log.error = "Call history couldn't be loaded. It will try again shortly."; }
  log.loaded = true; emit();
}
export async function loadTexts() {
  if (!session) { log.textsLoaded = true; emit(); return; }
  try { const r = await api('GET', '/calls/texts'); Object.assign(log, { texts: r.texts, textError: r.error }); }
  catch { log.textError = "Texts couldn't be loaded. It will try again shortly."; }
  log.textsLoaded = true; emit();
}
export async function saveNotes(c: LogCall, w: { outcome?: string; notes: string }): Promise<boolean> {
  try {
    if (c.id.startsWith('rc-')) { await api('PATCH', `/calls/${c.id}`, w); log.calls = log.calls.map((x) => (x.id === c.id ? { ...x, ...w } : x)); }
    if (c.localId) updateHistory(c.localId, w);
    emit(); return true;
  } catch { return false; }
}
export async function loadAudio(kind: 'recording' | 'voicemail', id: string): Promise<string> {
  const bytes = await api<Uint8Array>('GET', `/calls/audio/${kind}/${id}`);
  if (kind === 'voicemail') { log.voicemails = log.voicemails.map((v) => (v.id === id ? { ...v, unread: false } : v)); emit(); }
  return URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'audio/mpeg' }));
}

/* ── texts ── */
/** Empty when sent, otherwise what to tell the recruiter. */
export async function sendText(number: string, text: string): Promise<string> {
  if (blockedLead(number)) return 'This driver is marked Do-Not-Contact.';
  try {
    const r = await api('POST', '/calls/texts', { to: number, text });
    if (!r.ok) return r.message;
    log.texts = [...log.texts, r.text];
    const lead = findRecords(number).find((x) => x.kind === 'lead');
    if (lead) recruitSvc.logComm(lead.id, { channel: 'sms', direction: 'outbound', outcome: 'sent', note: text });
    emit(); return '';
  } catch { return 'The message may not have been sent. Check the conversation before trying again.'; }
}
export async function markTextsRead(ids: string[]) {
  if (!ids.length) return;
  log.texts = log.texts.map((t) => (ids.includes(t.id) ? { ...t, unread: false } : t)); emit();
  try { await api('POST', '/calls/texts/read', { ids: ids.slice(-50) }); } catch { /* shows as unread again on the next refresh */ }
}

/* ── call list: lines up the next lead, but a person always presses Call ── */
const closedLead = (l: any) => l.archived || !!l.convertedTo || !!recruitSvc.allStages().find((s: any) => s.name === l.stageName)?.terminal;
export const queue = () => callQueue(recruitStore.leads, allCalls(), MY_ID, closedLead);
function lineUp() {
  if (!log.listOn) return;
  const next = queue()[0];
  if (next) openDialer(next.phone); else log.listOn = false;
  emit();
}
export function startList() { log.listOn = true; setAfterCall(lineUp); lineUp(); }
export function stopList() { log.listOn = false; setAfterCall(null); emit(); }
