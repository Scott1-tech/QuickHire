/* KPI rules: pure functions over leads and calls. No React, no network. */
import { Call, sameNumber } from '../calls/model';
import { isClosed } from '../recruit/boardModel';
import { QUALITY, rateLead } from '../recruit/quality';

const DAY = 864e5;
/** Call history from the server reaches back this far. */
export const CALL_HISTORY_DAYS = 30;
export const PERIODS = [7, 30, 90];

export type Kpi = { value: number | null; before: number | null };
export type Bucket = { from: number; to: number; leads: number };
export type Row = { key: string; leads: number; high: number; hires: number };
export type Employee = Row & { contacted: number; firstContactHours: number | null; calls: number; hireRate: number | null; overdue: number };

const at = (iso?: string) => (iso ? +new Date(iso) : NaN);
const startOfDay = (ms: number) => new Date(ms).setHours(0, 0, 0, 0);
/** Local midnight `days` calendar days away, safe across clock changes. */
const shiftDays = (ms: number, days: number) => { const d = new Date(ms); d.setDate(d.getDate() + days); return +d; };
const within = (t: number, from: number, to: number) => t >= from && t < to;
export function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export function hiredAt(l: any): number {
  if (l.stageName !== 'Hired') return NaN;
  return at((l.activities || []).find((a: any) => a.type === 'stage' && /→ Hired$/.test(a.title))?.at || l.stageSince);
}
/** First outgoing call, text or email after the lead came in. */
export function firstContactAt(l: any, calls: Call[]): number {
  const created = at(l.createdAt);
  const times = [
    ...(l.activities || []).filter((a: any) => a.type === 'comm' && a.direction === 'outbound').map((a: any) => at(a.at)),
    ...calls.filter((c) => c.direction === 'outbound' && (c.leadId === l.id || sameNumber(c.number, l.phone))).map((c) => at(c.startedAt)),
  ].filter((t) => t >= created);
  return times.length ? Math.min(...times) : NaN;
}

export function kpis(leads: any[], calls: Call[], days: number, now = Date.now()) {
  const from = shiftDays(startOfDay(now), 1 - days); const to = now + 1;
  // Same stretch of the days before, so a part-finished today is compared fairly.
  const prevFrom = shiftDays(from, -days); const prevTo = shiftDays(to, -days);

  const measure = (a: number, b: number) => {
    const received = leads.filter((l) => within(at(l.createdAt), a, b));
    const hired = leads.filter((l) => within(hiredAt(l), a, b));
    const waits = received.map((l) => firstContactAt(l, calls) - at(l.createdAt)).filter((x) => x >= 0);
    return {
      leads: received.length, hires: hired.length, contacted: waits.length,
      hireRate: received.length ? (received.filter((l) => hiredAt(l) < b).length / received.length) * 100 : null,
      firstContactHours: (() => { const m = median(waits); return m === null ? null : m / 36e5; })(),
      daysToHire: median(hired.map((l) => (hiredAt(l) - at(l.createdAt)) / DAY)),
      calls: calls.filter((c) => c.direction === 'outbound' && within(at(c.startedAt), a, b)).length,
    };
  };
  const cur = measure(from, to); const prev = measure(prevFrom, prevTo);
  const callsBefore = days * 2 <= CALL_HISTORY_DAYS; // older calls are not loaded, so there is nothing fair to compare
  const pair = (k: keyof typeof cur): Kpi => ({ value: cur[k], before: prev[k] });

  const step = days > 30 ? 7 : 1; const buckets: Bucket[] = [];
  for (let end = shiftDays(startOfDay(now), 1); end > from; end = shiftDays(end, -step)) {
    const start = Math.max(from, shiftDays(end, -step));
    buckets.unshift({ from: start, to: end, leads: leads.filter((l) => within(at(l.createdAt), start, end)).length });
  }

  const group = (keyOf: (l: any) => string): Row[] => {
    const rows = new Map<string, Row>(); const row = (l: any) => { const key = keyOf(l) || ''; if (!rows.has(key)) rows.set(key, { key, leads: 0, high: 0, hires: 0 }); return rows.get(key)!; };
    leads.forEach((l) => { if (within(at(l.createdAt), from, to)) { row(l).leads++; if (rateLead(l).label === 'High quality') row(l).high++; } if (within(hiredAt(l), from, to)) row(l).hires++; });
    return [...rows.values()].sort((a, b) => b.hires - a.hires || b.leads - a.leads);
  };

  const open = leads.filter((l) => !isClosed(l));
  return {
    from, received: cur.leads, contacted: cur.contacted,
    leads: pair('leads'), hires: pair('hires'), hireRate: pair('hireRate'), daysToHire: pair('daysToHire'),
    firstContactHours: { value: cur.firstContactHours, before: callsBefore ? prev.firstContactHours : null } as Kpi,
    calls: { value: cur.calls, before: callsBefore ? prev.calls : null } as Kpi,
    buckets, sources: group((l) => l.source),
    quality: QUALITY.map((label) => ({ label, leads: leads.filter((l) => within(at(l.createdAt), from, to) && rateLead(l).label === label).length })),
    openLeads: open.length,
    overdue: overdueCount(open, now),
    toReview: open.filter((l) => l.review).length,
  };
}

const overdueCount = (open: any[], now: number) => open.filter((l) => !l.review && l.nextAction?.title && l.nextAction.status !== 'done' && at(l.nextAction.due) < now).length;

/** One employee's leads, and the calls made to them. Calls belong to whoever owns the lead. */
export function ownedBy(id: string, leads: any[], calls: Call[]) {
  const own = leads.filter((l) => l.ownerId === id);
  return { leads: own, calls: calls.filter((c) => { const l = leads.find((x) => c.leadId && x.id === c.leadId) || leads.find((x) => sameNumber(x.phone, c.number)); return l?.ownerId === id; }) };
}
export function employees(ids: string[], leads: any[], calls: Call[], days: number, now = Date.now()): Employee[] {
  return ids.map((id) => {
    const own = ownedBy(id, leads, calls); const k = kpis(own.leads, own.calls, days, now);
    return { key: id, leads: k.received, high: k.quality[0].leads, hires: k.hires.value!, contacted: k.contacted, firstContactHours: k.firstContactHours.value, calls: k.calls.value!, hireRate: k.hireRate.value, overdue: k.overdue };
  }).sort((a, b) => b.hires - a.hires || b.leads - a.leads);
}
/** The best open leads nobody has contacted yet, longest wait first within a rating. */
export function bestToCall(leads: any[], calls: Call[]): any[] {
  return leads.filter((l) => !isClosed(l) && !l.consent?.doNotContact && ['High quality', 'Medium quality'].includes(rateLead(l).label) && Number.isNaN(firstContactAt(l, calls)))
    .sort((a, b) => QUALITY.indexOf(rateLead(a).label) - QUALITY.indexOf(rateLead(b).label) || at(a.createdAt) - at(b.createdAt));
}

export function duration(hours: number): string {
  if (hours < 1) return `${Math.max(1, Math.round(hours * 60))} min`;
  return hours < 48 ? `${+hours.toFixed(1)} hr` : `${+(hours / 24).toFixed(1)} days`;
}
/** A clean axis top: 4, 8, 20, 40, 100… so half of it is a whole number too. */
export function axisTop(max: number): number {
  for (let p = 1; ; p *= 10) for (const m of [4, 8, 10, 20]) if (m * p >= max) return m * p;
}
