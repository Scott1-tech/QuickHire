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

/** A full US number or a 3–6 digit extension. */
export const canTransfer = (s: string) => canDial(s) || /^\d{3,6}$/.test(s.trim());

/* ── texts ── */
export type Text = { id: string; direction: 'inbound' | 'outbound'; number: string; name: string; text: string; at: string; unread: boolean; failed: boolean };
export type Thread = { id: string; number: string; name: string; startedAt: string; last: Text; unread: number; texts: Text[] };
export function threads(texts: Text[]): Thread[] {
  const by = new Map<string, Text[]>();
  texts.forEach((t) => { const k = digits(t.number); if (k) by.set(k, [...(by.get(k) || []), t]); });
  return [...by].map(([id, list]) => {
    const sorted = [...list].sort((a, b) => +new Date(a.at) - +new Date(b.at)); const last = sorted[sorted.length - 1];
    return { id, number: last.number, name: sorted.find((t) => t.name)?.name || '', startedAt: last.at, last, unread: sorted.filter((t) => t.unread).length, texts: sorted };
  }).sort((a, b) => +new Date(b.startedAt) - +new Date(a.startedAt));
}

/* ── call list ── */
const CLOSED = ['Hired', 'Rejected', 'Refused / Not Interested', 'Archived'];
/** Open leads not called today: soonest follow-up first, leads with nothing planned last. */
export function callQueue(leads: any[], calls: Call[], now = new Date()): any[] {
  const today = new Set(calls.filter((c) => c.direction === 'outbound' && dayLabel(c.startedAt, now) === 'Today').map((c) => digits(c.number)));
  const due = (l: any) => (l.nextAction?.title && l.nextAction.status !== 'done' && l.nextAction.due ? +new Date(l.nextAction.due) : Infinity);
  const seen = new Set<string>();
  return leads.filter((l) => !CLOSED.includes(l.stageName) && !l.consent?.doNotContact && canDial(l.phone) && !today.has(digits(l.phone)) && !seen.has(digits(l.phone)) && seen.add(digits(l.phone)))
    .sort((a, b) => { const x = due(a), y = due(b); return x === y ? 0 : x - y; });
}

/* ── screening questions ── */
export const SCREENING = [
  { key: 'cdl', label: 'CDL', options: ['Class A', 'Class B', 'None'] },
  { key: 'years', label: 'Experience', options: ['Under 1 yr', '1–2 yrs', '3+ yrs'] },
  { key: 'route', label: 'Wants', options: ['OTR', 'Regional', 'Local'] },
  { key: 'accidents', label: 'Accidents, last 3 yrs', options: ['None', '1', '2+'] },
  { key: 'start', label: 'Can start', options: ['Now', '2 weeks', 'Later'] },
];
export const screeningNotes = (answers: Record<string, string>) => SCREENING.filter((q) => answers[q.key]).map((q) => `${q.label}: ${answers[q.key]}`).join('\n');
