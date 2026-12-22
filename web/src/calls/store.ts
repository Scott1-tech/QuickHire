import React from 'react';
import { api } from '../comms/api';
import { store as recruit, svc as leads } from '../recruit/store';
import { Call, canDial, Phase, sameNumber, Voicemail } from './model';

/* One phone for the whole app: the call carries on while you change pages. */
export type Target = { number: string; name?: string; leadId?: string | null };
type Active = Target & { callId: string | null; byHand: boolean; phase: Phase; message: string; connectedAt: number | null; seconds: number };

const MY_PHONE = 'qh_my_phone';
const readPhone = () => { try { return localStorage.getItem(MY_PHONE) || ''; } catch { return ''; } };

export const phone = {
  open: false, dial: '', target: null as Target | null, active: null as Active | null, starting: false, error: '',
  myPhone: readPhone(),
  calls: [] as Call[], voicemails: [] as Voicemail[], connected: false, setup: '', historyError: '', loaded: false,
};
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
export function usePhone() {
  const [, force] = React.useReducer((x: number) => x + 1, 0);
  React.useEffect(() => { listeners.add(force); return () => { listeners.delete(force); }; }, []);
  return phone;
}

export const leadFor = (number: string, leadId?: string | null) =>
  recruit.leads.find((l: any) => leadId && l.id === leadId) || recruit.leads.find((l: any) => sameNumber(l.phone, number));
export const nameFor = (c: { number: string; name?: string; leadId?: string | null }): string => leadFor(c.number, c.leadId)?.name || c.name || '';
/** Any lead with this number marked Do-Not-Contact blocks it, whichever record the call started from. */
export const isBlocked = (number: string) => recruit.leads.some((l: any) => l.consent?.doNotContact && sameNumber(l.phone, number));

export async function loadCalls() {
  try {
    const r = await api.calls();
    Object.assign(phone, { calls: r.calls, voicemails: r.voicemails, connected: r.connected, setup: r.setup, historyError: r.error });
  } catch { phone.historyError = "Call history couldn't be loaded. Trying again shortly."; }
  phone.loaded = true; emit();
}

export function openPhone(target?: Target) {
  phone.open = true;
  if (!phone.loaded) loadCalls();
  if (target && !phone.active) { phone.target = target; phone.dial = target.number; phone.error = ''; }
  emit();
}
export function closePhone() { phone.open = false; emit(); }
export function setDial(value: string) { phone.dial = value; phone.error = ''; if (phone.target && !sameNumber(phone.target.number, value)) phone.target = null; emit(); }
export function setMyPhone(value: string) { phone.myPhone = value; phone.error = ''; try { localStorage.setItem(MY_PHONE, value); } catch { /* private window */ } emit(); }

function target(): Target {
  const lead = leadFor(phone.dial, phone.target?.leadId);
  return { number: phone.dial, name: lead?.name || phone.target?.name || '', leadId: lead?.id || null };
}

export async function startCall() {
  if (phone.starting || phone.active) return;
  if (!canDial(phone.dial)) { phone.error = 'Enter a 10-digit US or Canadian number.'; return emit(); }
  if (isBlocked(phone.dial)) { phone.error = 'This driver is marked Do-Not-Contact.'; return emit(); }
  phone.starting = true; phone.error = ''; emit();
  const to = target();
  try {
    const r = await api.placeCall({ to: to.number, from: phone.myPhone, name: to.name, leadId: to.leadId });
    if (r.ok) { phone.active = { ...to, callId: r.call.id, byHand: false, phase: r.phase, message: r.message, connectedAt: null, seconds: 0 }; apply(r); poll(); }
    else phone.error = r.message;
  } catch { phone.error = "The call may not have started. Check your phone before trying again."; }
  phone.starting = false; emit();
}

/** Calling from your own phone: QuickHire can't see the call, so it only takes the notes. */
export function noteOwnCall() {
  if (isBlocked(phone.dial)) return;
  phone.active = { ...target(), callId: null, byHand: true, phase: 'ended', message: '', connectedAt: null, seconds: 0 }; emit();
}

const live = (a: Active | null) => !!a && a.phase !== 'ended' && a.phase !== 'failed';
export const secondsSoFar = (a: Active) => (a.connectedAt && live(a) ? Math.floor((Date.now() - a.connectedAt) / 1000) : a.seconds);
function apply(r: { phase: Phase; message: string }) {
  const a = phone.active; if (!a) return;
  if (r.phase === 'connected' && !a.connectedAt) a.connectedAt = Date.now();
  if (live(a) && (r.phase === 'ended' || r.phase === 'failed')) a.seconds = secondsSoFar(a);
  a.phase = r.phase; a.message = r.message;
}
let timer: any = null;
function poll() {
  clearTimeout(timer);
  const a = phone.active; if (!a || !live(a) || !a.callId) return;
  timer = setTimeout(async () => {
    try { const r = await api.callStatus(a.callId!); if (phone.active === a && live(a)) { if (r.ok) apply(r); else a.message = r.message; } }
    catch { if (phone.active === a && live(a)) a.message = 'Lost touch with the call. Still checking…'; }
    if (phone.active === a) { emit(); poll(); }
  }, a.phase === 'connected' ? 5000 : 2000);
}

export async function endCall() {
  const a = phone.active; if (!a || !live(a)) return;
  const wasConnected = a.phase === 'connected';
  let message = 'Hang up your phone to end the call.';
  if (!wasConnected && a.callId) {
    message = 'If your phone is still ringing or connected, hang it up.';
    try { const r = await api.cancelCall(a.callId); if (!r.ok) message = `RingCentral couldn't stop the call. ${message}`; } catch { message = `The call couldn't be stopped from here. ${message}`; }
  }
  if (phone.active !== a) return;
  apply({ phase: 'ended', message }); emit();
}

/** Save the outcome and notes, and put the call on the lead's timeline. */
export async function finishCall(outcome: string, outcomeLabel: string, notes: string): Promise<boolean> {
  const a = phone.active; if (!a) return false;
  try {
    if (a.callId) await api.saveCall(a.callId, { outcome, notes, durationSec: a.seconds });
    else await api.logCall({ to: a.number, name: a.name, leadId: a.leadId, outcome, notes });
  } catch { return false; }
  if (a.leadId) leads.logComm(a.leadId, { channel: 'call', direction: 'outbound', outcome: outcomeLabel, duration: a.seconds, note: notes });
  resetPhone(); loadCalls(); return true;
}
export function resetPhone() { clearTimeout(timer); Object.assign(phone, { active: null, target: null, dial: '', error: '' }); emit(); }

export async function saveNotes(call: Call, patch: { outcome?: string; notes?: string }): Promise<boolean> {
  try { await api.saveCall(call.id, patch); } catch { return false; }
  phone.calls = phone.calls.map((c) => (c.id === call.id ? { ...c, ...patch } as Call : c)); emit(); return true;
}
export async function playVoicemail(id: string) {
  const url = await api.callAudio('voicemail', id);
  phone.voicemails = phone.voicemails.map((v) => (v.id === id ? { ...v, unread: false } : v)); emit(); return url;
}
