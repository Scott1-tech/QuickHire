/* RingCentral through the server: calls, voicemail and recordings of the last 30
   days for the whole team, and "ring my phone, then connect the driver". */
import React from 'react';
import { api, session } from '../shell/session';

export interface LogCall { id: string; direction: 'inbound' | 'outbound'; number: string; name: string; startedAt: string; durationSec: number; result: string; recordingId: string | null }
export interface Voicemail { id: string; number: string; name: string; startedAt: string; durationSec: number; unread: boolean }
export const line = { connected: !!session?.calls, error: '', calls: [] as LogCall[], voicemails: [] as Voicemail[], at: 0 };
/** The team has RingCentral on the server. */
export const hasLine = () => !!session?.calls;

const listeners = new Set<() => void>(); const emit = () => listeners.forEach((l) => l());
let running: Promise<void> | null = null;
export function refreshLine(force = false): Promise<void> {
  if (!hasLine() || (!force && Date.now() - line.at < 40_000)) return Promise.resolve();
  return (running ||= api('GET', '/calls').then((r) => { Object.assign(line, r, { at: Date.now() }); }).catch((e) => { line.error = e?.message || 'RingCentral could not be reached'; line.at = Date.now(); }).finally(() => { running = null; emit(); }));
}
export function useLine() {
  const [, force] = React.useReducer((x) => x + 1, 0);
  React.useEffect(() => { listeners.add(force); void refreshLine(); return () => { listeners.delete(force); }; }, []);
  return line;
}
if (hasLine() && typeof window !== 'undefined') setInterval(() => { if (document.visibilityState === 'visible') void refreshLine(); }, 60_000);

const LS = 'qh_my_phone';
export const myPhone = () => { try { return localStorage.getItem(LS) || ''; } catch { return ''; } };
export function setMyPhone(n: string) { try { localStorage.setItem(LS, n); } catch { /* private mode */ } emit(); }

export interface Ring { ok: boolean; id?: string; phase?: 'ringing_me' | 'ringing_them' | 'connected' | 'ended' | 'failed'; message?: string }
export const ring = (to: string, force: boolean): Promise<Ring> => api('POST', '/calls', { to, from: myPhone(), force });
export const ringStatus = (id: string): Promise<Ring> => api('GET', `/calls/ring/${encodeURIComponent(id)}`);
export const ringCancel = (id: string): Promise<Ring> => api('DELETE', `/calls/ring/${encodeURIComponent(id)}`);
export const heard = (id: string) => { const v = line.voicemails.find((x) => x.id === id); if (v?.unread) { v.unread = false; emit(); } };

/** RingCentral's log without the calls this app already lists: same number and direction, two minutes apart at most. */
export function notListed(calls: LogCall[], own: { number: string; direction: string; startedAt: string }[]): LogCall[] {
  const ten = (n: string) => String(n || '').replace(/\D/g, '').slice(-10);
  return calls.filter((c) => !own.some((o) => ten(o.number) === ten(c.number) && o.direction === c.direction && Math.abs(+new Date(o.startedAt) - +new Date(c.startedAt)) <= 120_000));
}
