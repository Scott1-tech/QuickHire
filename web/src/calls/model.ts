/* Pure call rules: number formatting, filters, grouping. No React, no network. */
export type Call = {
  id: string; appId?: string; direction: 'inbound' | 'outbound'; number: string; name: string; location: string; leadId: string | null;
  startedAt: string; durationSec: number; recordingId: string | null; outcome: string | null; notes: string;
  result: 'connected' | 'no_answer' | 'missed' | 'voicemail' | 'in_progress' | 'placed' | 'logged';
};
export type Voicemail = { id: string; number: string; name: string; startedAt: string; durationSec: number; unread: boolean };
export type Phase = 'ringing_me' | 'ringing_them' | 'connected' | 'ended' | 'failed';

export const digits = (s?: string) => (s || '').replace(/\D/g, '').replace(/^1(\d{10})$/, '$1');
export const sameNumber = (a?: string, b?: string) => !!digits(a) && digits(a) === digits(b);
export function formatPhone(s?: string) {
  const d = digits(s);
  if ((s || '').trim().startsWith('+') && !(s || '').trim().startsWith('+1')) return s!.trim();
  if (d.length === 10) return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;
  return s || '';
}
export const canDial = (s?: string) => /^[2-9]\d{2}[2-9]\d{6}$/.test(digits(s)) && (!(s || '').trim().startsWith('+') || (s || '').trim().startsWith('+1'));
export const clock = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;

export const isMissed = (c: Call) => c.direction === 'inbound' && (c.result === 'missed' || c.result === 'voicemail');
const RESULT: Record<Call['result'], string> = { connected: 'Connected', no_answer: 'No answer', missed: 'Missed', voicemail: 'Went to voicemail', in_progress: 'In progress', placed: 'Call placed', logged: 'Logged by hand' };
export const resultLabel = (c: Call) => RESULT[c.result] || 'Call';

export type Tab = 'all' | 'missed' | 'recordings';
export function visibleCalls(calls: Call[], tab: Tab, query: string, nameOf: (c: Call) => string) {
  const q = query.trim().toLowerCase(); const qd = q.replace(/\D/g, '');
  return calls.filter((c) => (tab === 'all' || (tab === 'missed' ? isMissed(c) : !!c.recordingId))
    && (!q || nameOf(c).toLowerCase().includes(q) || (!!qd && digits(c.number).includes(qd)) || c.notes.toLowerCase().includes(q)));
}
export function dayLabel(iso: string, now = new Date()) {
  const d = new Date(iso); const start = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const ago = Math.round((start(now) - start(d)) / 864e5);
  return ago === 0 ? 'Today' : ago === 1 ? 'Yesterday' : d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
}
export function groupByDay<T extends { startedAt: string }>(items: T[], now = new Date()) {
  const out: { day: string; items: T[] }[] = [];
  items.forEach((i) => { const day = dayLabel(i.startedAt, now); const last = out[out.length - 1]; if (last?.day === day) last.items.push(i); else out.push({ day, items: [i] }); });
  return out;
}
