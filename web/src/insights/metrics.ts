/* Pure metric computations over Facts + raw records: rates with sample sizes,
   goal pacing, root-cause breakdowns, recruiter scorecards, source economics
   and data quality. Every measured value carries `n` (sample size) and `ex`
   (how much of it is example history) so the UI can label it honestly. */
import { MY_ID, MY_NAME } from '../shell/session';
import { normalizePhone } from '../phone/number';
import { buildPipes, isOpen, nextStepOf, recordSla, stageOf, pipeOfDriver, retention90, docsProgress, type PipeDef } from '../pipes/lifecycle';
import { LEAD_STAGE, RECRUITERS, recruiterId as recruiterIdFromName, type PipeKey } from '../pipes/stages';
import { THRESHOLDS } from './config';
import { EXAMPLE_SPEND } from './example';
import { isTaskDone, taskOverdueDays } from './facts';
import type { CallFact, Dataset, Facts, HireFact, LeadFact } from './types';
import { DAY, MIN, daysInMonth, inRange, median, prevMonthStart, rate, startOfDay, startOfMonth, sum, ts } from './util';

export interface Measured { v: number | null; n: number; ex: number }
const M = (v: number | null, n: number, ex: number): Measured => ({ v, n, ex });
export const windowsOf = (now: number, days: number) => ({ cur: [now - days * DAY, now] as [number, number], prev: [now - 2 * days * DAY, now - days * DAY] as [number, number] });

/* ───────── rates ───────── */
export function connectRate(calls: CallFact[], [from, to]: [number, number], f: (c: CallFact) => boolean = () => true): Measured {
  const xs = calls.filter((c) => c.direction === 'outbound' && inRange(c.at, from, to) && f(c));
  return M(rate(xs.filter((c) => c.outcome === 'connected').length, xs.length), xs.length, xs.filter((c) => c.example).length);
}
export function qualifiedRate(leads: LeadFact[], [from, to]: [number, number], f: (l: LeadFact) => boolean = () => true): Measured {
  const xs = leads.filter((l) => inRange(l.createdAt, from, to) && f(l));
  return M(rate(xs.filter((l) => l.qualified).length, xs.length), xs.length, xs.filter((l) => l.example).length);
}
export function replyRate(sms: Facts['sms'], [from, to]: [number, number], f: (s: Facts['sms'][number]) => boolean = () => true): Measured {
  const xs = sms.filter((s) => s.direction === 'outbound' && !s.failed && inRange(s.at, from, to) && f(s));
  return M(rate(xs.filter((s) => s.replied).length, xs.length), xs.length, xs.filter((s) => s.example).length);
}
export function speedToLead(leads: LeadFact[], [from, to]: [number, number], f: (l: LeadFact) => boolean = () => true): Measured {
  const xs = leads.filter((l) => inRange(l.createdAt, from, to) && l.firstContactMin != null && f(l));
  return M(median(xs.map((l) => l.firstContactMin as number)), xs.length, xs.filter((l) => l.example).length);
}

/* ───────── phone validity (NANP structure) ───────── */
export function phoneProblem(phone: string | null | undefined): string | null {
  const raw = String(phone || '').trim();
  if (!raw) return 'No phone number';
  const n = normalizePhone(raw);
  if (!n.e164) return `Incomplete number (${n.digits.length} digits)`;
  // country code 1 is always US/Canada: exactly 10 digits must follow it
  if (/^\s*\+/.test(raw) && n.digits.startsWith('1') && n.digits.length !== 11) return `Incomplete number (${n.digits.length - 1} digits after +1)`;
  if (n.national) {
    if (/^[01]/.test(n.national)) return `Area code ${n.national.slice(0, 3)} can't start with ${n.national[0]}`;
    if (/^[01]/.test(n.national.slice(3))) return `Exchange ${n.national.slice(3, 6)} can't start with ${n.national[3]}`;
    if (/^(\d)\1{9}$/.test(n.national) || /0000000$/.test(n.national)) return 'Placeholder number';
  }
  return null;
}

/* ───────── goal pacing ───────── */
export interface Pacing {
  goal: number; count: number; ex: number; projected: number; gap: number; expectedByNow: number; remainingDays: number; perDayNeeded: number | null;
  prevSameDay: number; prevTotal: number; status: 'on_track' | 'at_risk' | 'behind'; monthStart: number; dim: number; elapsedDays: number;
  daily: { day: number; actual: number | null; target: number; projected: number | null }[];
  factor: { dim: DimKey; key: string; label: string; cur: number; prev: number; contribution: number } | null;
}
export function pacing(facts: Facts, now: number, goal: number, f: (h: HireFact) => boolean = () => true): Pacing {
  const m0 = startOfMonth(now), dim = daysInMonth(now), m1 = prevMonthStart(now);
  const elapsedDays = Math.max(0.5, (now - m0) / DAY);
  const cur = facts.hires.filter((h) => inRange(h.at, m0, now + 1) && f(h));
  const prevSame = facts.hires.filter((h) => inRange(h.at, m1, m1 + (now - m0)) && f(h)).length;
  const prevTotal = facts.hires.filter((h) => inRange(h.at, m1, m0) && f(h)).length;
  const count = cur.length;
  const projected = Math.round((count / elapsedDays) * dim);
  const expectedByNow = (goal * elapsedDays) / dim;
  const remainingDays = Math.max(0, Math.ceil(dim - elapsedDays));
  const status = count >= expectedByNow - 0.25 ? 'on_track' : count >= expectedByNow * 0.8 ? 'at_risk' : 'behind';
  const byDay = new Array(dim).fill(0);
  cur.forEach((h) => { const d = Math.min(dim - 1, Math.floor((h.at - m0) / DAY)); byDay[d]++; });
  let run = 0; const today = Math.floor(elapsedDays);
  const daily = byDay.map((c, i) => { run += c; return { day: i + 1, actual: i <= today ? run : null, target: (goal * (i + 1)) / dim, projected: i >= today ? (count / elapsedDays) * (i + 1) : null }; });
  // biggest contributing factor vs the same point last month
  let factor: Pacing['factor'] = null; let best = 0;
  for (const d of DIMENSIONS) {
    const top = rootCause(facts, 'hires', d.key, now, f).top; if (!top) continue;
    if (Math.abs(top.excess) > best) { best = Math.abs(top.excess); factor = { dim: d.key, key: top.key, label: top.label, cur: top.cur, prev: top.prev, contribution: top.contribution }; }
  }
  return { goal, count, ex: cur.filter((h) => h.example).length, projected, gap: goal - projected, expectedByNow, remainingDays, perDayNeeded: remainingDays ? Math.max(0, goal - count) / remainingDays : null, prevSameDay: prevSame, prevTotal, status, monthStart: m0, dim, elapsedDays, daily, factor };
}

/* ───────── root cause ───────── */
export type MetricKey = 'hires' | 'qualified' | 'connect';
export type DimKey = 'source' | 'recruiterId' | 'carrier' | 'position' | 'state';
export const DIMENSIONS: { key: DimKey; label: string }[] = [
  { key: 'source', label: 'Source' }, { key: 'recruiterId', label: 'Recruiter' }, { key: 'carrier', label: 'Carrier' }, { key: 'position', label: 'Position' }, { key: 'state', label: 'State' },
];
export const METRICS: { key: MetricKey; label: string; kind: 'count' | 'rate'; period: string }[] = [
  { key: 'hires', label: 'Hires', kind: 'count', period: 'Month to date vs the same point last month' },
  { key: 'qualified', label: 'Qualified %', kind: 'rate', period: 'Leads created in the last 14 days vs the 14 days before' },
  { key: 'connect', label: 'Connect rate', kind: 'rate', period: 'Outbound calls in the last 7 days vs the 7 days before' },
];

export const SOURCE_LABELS: Record<string, string> = { anna: 'Anna AI', manual: 'Manual entry', website: 'Website form', meta: 'Facebook & Instagram', indeed: 'Indeed', generic: 'Zapier', referral: 'Referral', ad: 'Ad campaign', import: 'Import', other: 'Other', unknown: 'Unknown' };

export const SOURCE_LABELS: Record<string, string> = { anna: 'Anna AI', manual: 'Manual entry', website: 'Website form', referral: 'Referral', ad: 'Ad campaign', meta: 'Facebook / Instagram', indeed: 'Indeed', generic: 'Connected app', csv: 'CSV import', import: 'Import', other: 'Other', unknown: 'Unknown' };

export function segmentLabel(dim: DimKey, key: string) {
  if (dim === 'source') return SOURCE_LABELS[key] || key;
  if (dim === 'recruiterId') return RECRUITERS.find((r) => r.id === key)?.name || (key ? key : 'Anna / system');
  return key || 'Unknown';
}
/** `contribution` = the segment's share of the total change (they sum to the delta).
    `excess` = contribution minus what it would have been had the segment moved in
    proportion to its previous share — so a segment that is simply most of the
    volume (e.g. "Company Driver") doesn't get blamed for every change. */
export interface Segment { key: string; label: string; cur: number; prev: number; curN: number; prevN: number; contribution: number; excess: number; ex: boolean }
export interface RootCause { metric: MetricKey; dim: DimKey; kind: 'count' | 'rate'; cur: Measured; prev: Measured; delta: number | null; segments: Segment[]; top: Segment | null; topShare: number | null }

export function rootCause(facts: Facts, metric: MetricKey, dim: DimKey, now: number, hf: (h: HireFact) => boolean = () => true): RootCause {
  const keyOf = (x: any) => String(x[dim] ?? 'Unknown') || 'Unknown';
  type Row = { key: string; num: boolean; ex: boolean; cur: boolean };
  let rows: Row[] = []; let kind: 'count' | 'rate' = 'rate';
  if (metric === 'hires') {
    kind = 'count';
    const m0 = startOfMonth(now), m1 = prevMonthStart(now);
    for (const h of facts.hires) {
      if (!hf(h)) continue;
      if (inRange(h.at, m0, now + 1)) rows.push({ key: keyOf(h), num: true, ex: h.example, cur: true });
      else if (inRange(h.at, m1, m1 + (now - m0))) rows.push({ key: keyOf(h), num: true, ex: h.example, cur: false });
    }
  } else if (metric === 'qualified') {
    const w = windowsOf(now, THRESHOLDS.leads.qualityPeriodDays);
    for (const l of facts.leads) {
      if (inRange(l.createdAt, ...w.cur)) rows.push({ key: keyOf(l), num: l.qualified, ex: l.example, cur: true });
      else if (inRange(l.createdAt, ...w.prev)) rows.push({ key: keyOf(l), num: l.qualified, ex: l.example, cur: false });
    }
  } else {
    const w = windowsOf(now, THRESHOLDS.calls.connectPeriodDays);
    for (const c of facts.calls) {
      if (c.direction !== 'outbound' || (dim === 'recruiterId' && !c.recruiterId)) continue;
      if (inRange(c.at, ...w.cur)) rows.push({ key: keyOf(c), num: c.outcome === 'connected', ex: c.example, cur: true });
      else if (inRange(c.at, ...w.prev)) rows.push({ key: keyOf(c), num: c.outcome === 'connected', ex: c.example, cur: false });
    }
  }
  const curRows = rows.filter((r) => r.cur), prevRows = rows.filter((r) => !r.cur);
  const Nc = curRows.length, Np = prevRows.length;
  const numC = curRows.filter((r) => r.num).length, numP = prevRows.filter((r) => r.num).length;
  const cur = kind === 'count' ? M(numC, Nc, curRows.filter((r) => r.ex).length) : M(rate(numC, Nc), Nc, curRows.filter((r) => r.ex).length);
  const prev = kind === 'count' ? M(numP, Np, prevRows.filter((r) => r.ex).length) : M(rate(numP, Np), Np, prevRows.filter((r) => r.ex).length);
  const delta = cur.v == null || prev.v == null ? null : cur.v - prev.v;
  const keys = [...new Set(rows.map((r) => r.key))];
  const segments: Segment[] = keys.map((key) => {
    const c = curRows.filter((r) => r.key === key), p = prevRows.filter((r) => r.key === key);
    const cn = c.filter((r) => r.num).length, pn = p.filter((r) => r.num).length;
    const contribution = kind === 'count' ? cn - pn : (Nc ? cn / Nc : 0) - (Np ? pn / Np : 0);
    const prevShare = kind === 'count' ? (numP ? pn / numP : 0) : (Np ? p.length / Np : 0);
    const excess = contribution - prevShare * (delta || 0);
    return { key, label: segmentLabel(dim, key), cur: kind === 'count' ? cn : (rate(cn, c.length) ?? 0), prev: kind === 'count' ? pn : (rate(pn, p.length) ?? 0), curN: c.length, prevN: p.length, contribution, excess, ex: [...c, ...p].some((r) => r.ex) };
  });
  const up = delta != null && delta >= 0;
  segments.sort((a, b) => (up ? b.excess - a.excess : a.excess - b.excess) || (up ? b.contribution - a.contribution : a.contribution - b.contribution));
  const s0 = segments[0];
  const top = delta != null && delta !== 0 && s0 && Math.sign(s0.contribution) === Math.sign(delta) && Math.sign(s0.excess) === Math.sign(delta) ? s0 : null;
  return { metric, dim, kind, cur, prev, delta, segments, top, topShare: top && delta ? top.contribution / delta : null };
}
/** The single dimension + segment that explains most of a metric's change. */
export function explain(facts: Facts, metric: MetricKey, now: number) {
  let best: RootCause | null = null;
  for (const d of DIMENSIONS) {
    const rc = rootCause(facts, metric, d.key, now);
    if (!rc.top) continue;
    if (!best || !best.top || Math.abs(rc.top.excess) > Math.abs(best.top.excess)) best = rc;
  }
  return best || rootCause(facts, metric, 'source', now);
}

/* ───────── weekly series ───────── */
export function weeklyHires(facts: Facts, now: number, weeks = 8) {
  const end = startOfDay(now) + DAY;
  return Array.from({ length: weeks }, (_, i) => {
    const from = end - (weeks - i) * 7 * DAY, to = from + 7 * DAY;
    const xs = facts.hires.filter((h) => inRange(h.at, from, to));
    return { from, to, count: xs.length, ex: xs.filter((h) => h.example).length };
  });
}
export function dailySeries(now: number, days: number, fn: (from: number, to: number) => number | null) {
  const end = startOfDay(now) + DAY;
  return Array.from({ length: days }, (_, i) => { const from = end - (days - i) * DAY; return fn(from, from + DAY); });
}

/* ───────── lead quality ───────── */
/** Share of rated leads that are high quality. Leads we know too little about are left out. */
export function highQualityRate(leads: LeadFact[]): Measured {
  const rated = leads.filter((l) => l.quality && l.quality !== 'Not enough info');
  return { v: rate(rated.filter((l) => l.quality === 'High quality').length, rated.length), n: rated.length, ex: 0 };
}
/** High-quality leads still open that nobody has contacted, longest wait first. */
export const goodLeadsWaiting = (facts: Facts) =>
  facts.leads.filter((l) => l.quality === 'High quality' && l.firstContactMin == null && !l.lost && !l.converted && !l.example).sort((a, b) => a.createdAt - b.createdAt);

/* ───────── source economics ───────── */
export interface SourceRow { key: string; label: string; leads: number; highQuality: Measured; qualified: Measured; applications: number; hires: number; spend: number; spendExample: boolean; costPerHire: number | null; ex: boolean }
export function sourceTable(facts: Facts, now: number, spend: Record<string, number | undefined> = {}, days = 30): SourceRow[] {
  const from = now - days * DAY;
  const keys = [...new Set([...facts.leads.map((l) => l.source), ...facts.hires.map((h) => h.source)])].filter((k) => k && k !== 'unknown');
  return keys.map((key) => {
    const leads = facts.leads.filter((l) => l.source === key && inRange(l.createdAt, from, now + 1));
    const hires = facts.hires.filter((h) => h.source === key && inRange(h.at, from, now + 1));
    const real = spend[key];
    const s = real != null ? real : EXAMPLE_SPEND[key] ?? 0;
    const sp = (s * days) / 30;
    return {
      key, label: SOURCE_LABELS[key] || key, leads: leads.length, highQuality: highQualityRate(leads), qualified: qualifiedRate(facts.leads, [from, now + 1], (l) => l.source === key),
      applications: leads.filter((l) => l.converted).length, hires: hires.length, spend: sp, spendExample: real == null,
      costPerHire: hires.length ? sp / hires.length : null, ex: leads.some((l) => l.example) || hires.some((h) => h.example) || real == null,
    };
  }).sort((a, b) => b.hires - a.hires || b.leads - a.leads);
}

/* ───────── data quality ───────── */
export interface QualityGap { kind: 'lead' | 'driver'; id: string; name: string; missing: string[]; example: boolean }
export function dataQuality(ds: Pick<Dataset, 'leads' | 'drivers'>) {
  let filled = 0, total = 0; const gaps: QualityGap[] = [];
  const check = (kind: 'lead' | 'driver', r: any, fields: [string, boolean][]) => {
    const missing = fields.filter(([, ok]) => !ok).map(([k]) => k);
    filled += fields.length - missing.length; total += fields.length;
    if (missing.length) gaps.push({ kind, id: r.id, name: r.name, missing, example: !!r.example });
  };
  for (const l of ds.leads) {
    if (l.archived || l.convertedTo || [LEAD_STAGE.TO_HIRING, LEAD_STAGE.ARCHIVED].includes(l.stageName)) continue;
    check('lead', l, [['valid phone', !phoneProblem(l.phone)], ['email', !!String(l.email || '').trim()], ['source', !!l.source && l.source !== 'other'], ['owner', !!l.ownerId], ['location', !!String(l.location || '').trim()]]);
  }
  for (const d of ds.drivers) {
    if (d.archived) continue;
    const active = pipeOfDriver(d) === 'active';
    check('driver', d, [['valid phone', !phoneProblem(d.phone)], ['email', !!String(d.email || '').trim()], ['carrier', !!d.carrier], ['CDL class', !!d.cdlClass], ...(active ? [['hire date', !!d.hireDate] as [string, boolean], ['truck', !!(d.truckNo || d.assignedTruckId)] as [string, boolean]] : [])]);
  }
  return { pct: total ? filled / total : 1, filled, total, gaps };
}

/* ───────── recruiter scorecards ───────── */
export type Fmt = 'num' | 'int' | 'pct' | 'min' | 'days' | 'score';
export interface Metric { key: string; label: string; value: number | null; prev: number | null; fmt: Fmt; better: 'up' | 'down'; ex: boolean; hint?: string }
export interface Scorecard {
  id: string; name: string;
  layers: { key: string; label: string; metrics: Metric[] }[];
  spark: { calls: (number | null)[]; connect: (number | null)[] };
  flags: { tone: 'coach' | 'win'; text: string }[];
  rank: { hires: number; applications: number; connect: number | null };
}

/** Call-note quality heuristic: did the recruiter cover CDL/experience, pay and
    a next step? 0–100 (shown as "AI call score" with the rule it uses). */
export function callScore(text: string): number {
  const t = String(text || '').toLowerCase();
  const hits = [/cdl|class a|experience|\byrs?\b|years/.test(t), /pay|cpm|per mile|\$|rate|weekly/.test(t), /follow|call back|tomorrow|schedule|next step|send|orientation|friday|monday/.test(t)];
  return Math.round((hits.filter(Boolean).length / 3) * 100);
}

const pipesFor = (ds: Pick<Dataset, 'leadStages'>) => buildPipes(ds.leadStages || []);
export function openRecordsOf(ds: Pick<Dataset, 'leads' | 'drivers' | 'leadStages'>) {
  const P = pipesFor(ds);
  const out: { pipe: PipeKey; def: PipeDef; r: any; owner: string }[] = [];
  for (const l of ds.leads) {
    if (l.archived || l.convertedTo || l.stageName === LEAD_STAGE.TO_HIRING || l.stageName === LEAD_STAGE.ARCHIVED) continue;
    if (isOpen(P.leads, l)) out.push({ pipe: 'leads', def: P.leads, r: l, owner: l.ownerId || MY_ID });
  }
  for (const d of ds.drivers) {
    if (d.archived) continue;
    const pipe = pipeOfDriver(d);
    if (isOpen(P[pipe], d)) out.push({ pipe, def: P[pipe], r: d, owner: recruiterIdFromName(d.ownerName || MY_NAME) });
  }
  return out;
}

export function scorecards(ds: Dataset, now: number, days = 7): Scorecard[] {
  const f = ds.facts; const cur = windowsOf(now, days).cur, prev = windowsOf(now, days).prev;
  const open = openRecordsOf(ds);
  const teamSpeed = speedToLead(f.leads, cur).v;
  const callsIn = (rid: string, [a, b]: [number, number]) => f.calls.filter((c) => c.recruiterId === rid && c.direction === 'outbound' && inRange(c.at, a, b));
  const missedCallback = (rid: string, [a, b]: [number, number]) => {
    const mins: number[] = []; let ex = 0;
    for (const m of f.calls) {
      if (m.recruiterId !== rid || m.outcome !== 'missed' || !inRange(m.at, a, b) || !(m.recordId || m.number)) continue;
      const back = f.calls.find((c) => c.direction === 'outbound' && c.at > m.at && ((m.recordId && c.recordId === m.recordId) || (!m.recordId && c.number && c.number === m.number)));
      if (back) { mins.push((back.at - m.at) / MIN); if (m.example) ex++; }
    }
    return { v: median(mins), ex };
  };
  const followUps = (rid: string) => {
    let done = 0, late = 0;
    for (const o of open) {
      if (o.owner !== rid) continue;
      const n = o.pipe === 'leads' ? o.r.nextAction : o.r.nextStep; const due = ts(n?.due);
      if (!n || !isFinite(due) || due > now || due < now - 14 * DAY) continue;
      if (n.status === 'done') done++; else late++;
    }
    for (const t of f.tasks) {
      if (t.example || t.assignee !== rid || !t.due) continue;
      const due = +new Date(t.due + 'T23:59:59'); if (due > now || due < now - 14 * DAY) continue;
      if (isTaskDone(t)) done++; else late++;
    }
    return rate(done, done + late);
  };
  return RECRUITERS.map((rec) => {
    const rid = rec.id;
    const exOf = (...xs: { example: boolean }[][]) => xs.some((a) => a.some((x) => x.example));
    const cC = callsIn(rid, cur), cP = callsIn(rid, prev);
    const talk = (xs: CallFact[]) => sum(xs.filter((c) => c.outcome === 'connected').map((c) => c.talkSec)) / 60 / days;
    const smsC = f.sms.filter((s) => s.recruiterId === rid && s.direction === 'outbound' && inRange(s.at, ...cur));
    const smsP = f.sms.filter((s) => s.recruiterId === rid && s.direction === 'outbound' && inRange(s.at, ...prev));
    const notesIn = ([a, b]: [number, number]) => f.notes.filter((n) => n.recruiterId === rid && inRange(n.at, a, b)).length + f.calls.filter((c) => c.recruiterId === rid && c.noted && inRange(c.at, a, b)).length;
    const tasksIn = ([a, b]: [number, number]) => f.tasks.filter((t) => t.assignee === rid && t.doneAt != null && inRange(t.doneAt, a, b));
    const own = (l: LeadFact) => l.ownerId === rid;
    const sC = speedToLead(f.leads, cur, own), sP = speedToLead(f.leads, prev, own);
    const mine = ([a, b]: [number, number]) => f.leads.filter((l) => own(l) && !l.example && inRange(l.createdAt, a, b));
    const goodIn = (w: [number, number]) => mine(w).filter((l) => l.quality === 'High quality').length;
    const contactedIn = (w: [number, number]) => { const xs = mine(w); return rate(xs.filter((l) => l.firstContactMin != null).length, xs.length); };
    const mbC = missedCallback(rid, cur), mbP = missedCallback(rid, prev);
    const overdue = f.tasks.filter((t) => !t.example && t.assignee === rid && taskOverdueDays(t, now) > 0).length
      + open.filter((o) => o.owner === rid && (() => { const n = nextStepOf(o.pipe, o.r); return !!n?.due && ts(n.due) < startOfDay(now); })()).length;
    const conC = connectRate(f.calls, cur, (c) => c.recruiterId === rid), conP = connectRate(f.calls, prev, (c) => c.recruiterId === rid);
    const reachedIn = ([a, b]: [number, number]) => f.leads.filter((l) => own(l) && l.reached && inRange(l.createdAt, a, b));
    const r2aC = reachedIn(cur), r2aP = reachedIn(prev);
    const ownedOpen = open.filter((o) => o.owner === rid);
    const quality = dataQuality({ leads: ownedOpen.filter((o) => o.pipe === 'leads').map((o) => o.r), drivers: ownedOpen.filter((o) => o.pipe !== 'leads').map((o) => o.r) });
    const completeness = quality.total ? quality.pct : null;
    const scoreOf = (xs: CallFact[]) => { const s = xs.filter((c) => c.outcome === 'connected' && c.noted).map((c) => callScore(c.notes)); return s.length ? sum(s) / s.length : null; };
    const appsIn = ([a, b]: [number, number]) => f.leads.filter((l) => own(l) && l.convertedAt != null && inRange(l.convertedAt, a, b));
    const hiresIn = ([a, b]: [number, number]) => f.hires.filter((h) => h.recruiterId === rid && inRange(h.at, a, b));
    const offersIn = ([a, b]: [number, number]) => f.offers.filter((o) => o.recruiterId === rid && inRange(o.at, a, b));
    const hC = hiresIn(cur), hP = hiresIn(prev), oC = offersIn(cur), oP = offersIn(prev), aC = appsIn(cur), aP = appsIn(prev);
    const ret = retention90(ds.drivers.filter((d) => recruiterIdFromName(d.ownerName || MY_NAME) === rid), now);
    const P = pipesFor(ds);
    const pastSla = ownedOpen.filter((o) => recordSla(P[o.pipe], o.r, now) === 'over').length;
    const noNext = ownedOpen.filter((o) => !nextStepOf(o.pipe, o.r)).length;
    const m = (key: string, label: string, value: number | null, prevV: number | null, fmt: Fmt, better: 'up' | 'down', ex: boolean, hint?: string): Metric => ({ key, label, value, prev: prevV, fmt, better, ex, hint });
    const layers = [
      { key: 'activity', label: 'Activity', metrics: [
        m('callsPerDay', 'Calls / day', cC.length / days, cP.length / days, 'num', 'up', exOf(cC, cP)),
        m('talk', 'Talk time / day', talk(cC), talk(cP), 'min', 'up', exOf(cC, cP), 'Connected minutes per day'),
        m('sms', 'Texts sent', smsC.length, smsP.length, 'int', 'up', exOf(smsC, smsP)),
        m('notes', 'Notes logged', notesIn(cur), notesIn(prev), 'int', 'up', f.notes.some((n) => n.example) || exOf(cC)),
        m('tasks', 'Tasks done', tasksIn(cur).length, tasksIn(prev).length, 'int', 'up', exOf(tasksIn(cur), tasksIn(prev)), 'Real task completions have no timestamp yet; counts come from example history'),
      ] },
      { key: 'speed', label: 'Speed', metrics: [
        m('speed', 'Speed-to-lead', sC.v, sP.v, 'min', 'down', sC.ex + sP.ex > 0, teamSpeed != null ? `Median minutes to first call · team ${Math.round(teamSpeed)}m` : 'Median minutes to first call'),
        m('callback', 'Missed-call callback', mbC.v, mbP.v, 'min', 'down', mbC.ex + mbP.ex > 0, 'Median minutes from a missed call to the call back'),
        m('overdue', 'Overdue follow-ups', overdue, null, 'int', 'down', false, 'Open tasks and next steps past their due date (right now)'),
        m('ontime', 'On-time follow-up', followUps(rid), null, 'pct', 'up', false, 'Follow-ups due in the last 14 days that were done'),
      ] },
      { key: 'quality', label: 'Quality', metrics: [
        m('goodLeads', 'High-quality leads', goodIn(cur), goodIn(prev), 'int', 'up', false, 'New leads they own that are rated High quality'),
        m('contacted', 'Leads contacted', contactedIn(cur), contactedIn(prev), 'pct', 'up', false, 'New leads they own that have been called, texted or emailed'),
        m('connect', 'Connect rate', conC.v, conP.v, 'pct', 'up', conC.ex + conP.ex > 0),
        m('callToApp', 'Reached → application', rate(r2aC.filter((l) => l.converted).length, r2aC.length), rate(r2aP.filter((l) => l.converted).length, r2aP.length), 'pct', 'up', exOf(r2aC, r2aP), 'Leads reached by phone that moved to Hiring'),
        m('complete', 'Data completeness', completeness, null, 'pct', 'up', false, 'Key fields filled on your open records'),
        m('aiScore', 'AI call score', scoreOf(cC), scoreOf(cP), 'score', 'up', exOf(cC, cP), 'From call notes: asked CDL/experience · explained pay · set a next step'),
      ] },
      { key: 'outcomes', label: 'Outcomes', metrics: [
        m('apps', 'Applications', aC.length, aP.length, 'int', 'up', exOf(aC, aP)),
        m('hires', 'Hires', hC.length, hP.length, 'int', 'up', exOf(hC, hP)),
        m('tth', 'Time to hire', median(hC.map((h) => h.daysToHire ?? NaN)), median(hP.map((h) => h.daysToHire ?? NaN)), 'days', 'down', exOf(hC, hP)),
        m('accept', 'Offer acceptance', rate(oC.filter((o) => o.accepted).length, oC.length), rate(oP.filter((o) => o.accepted).length, oP.length), 'pct', 'up', exOf(oC, oP)),
        m('retention', '90-day retention', ret.pct == null ? null : ret.pct / 100, null, 'pct', 'up', false, `${ret.kept} of ${ret.cohort} of their hires stayed 90+ days (Active/Inactive pipelines)`),
      ] },
      { key: 'hygiene', label: 'Pipeline hygiene', metrics: [
        m('noNext', 'No next step', noNext, null, 'int', 'down', false),
        m('pastSla', 'Past stage SLA', pastSla, null, 'int', 'down', false),
        m('workload', 'Open records', ownedOpen.length, null, 'int', 'down', false, `Capacity guide: ${THRESHOLDS.team.capacityMaxOpen}`),
      ] },
    ];
    const spark = {
      calls: dailySeries(now, 14, (a, b) => f.calls.filter((c) => c.recruiterId === rid && c.direction === 'outbound' && inRange(c.at, a, b)).length),
      connect: dailySeries(now, 14, (a, b) => connectRate(f.calls, [a, b], (c) => c.recruiterId === rid).v),
    };
    const flags: Scorecard['flags'] = [];
    const g = (k: string) => layers.flatMap((l) => l.metrics).find((x) => x.key === k)!;
    const calls = g('callsPerDay'), con = g('connect'), sp = g('speed'), notes = g('notes');
    if (calls.prev && calls.value != null && calls.value < calls.prev * (1 - THRESHOLDS.team.volumeDropShare)) flags.push({ tone: 'coach', text: `Call volume is ${Math.round((1 - calls.value / calls.prev) * 100)}% below your previous ${days} days. Two protected call blocks a day usually brings it back.` });
    if (con.value != null && con.prev != null && con.prev - con.value >= THRESHOLDS.calls.connectDropPts / 100) flags.push({ tone: 'coach', text: `Connect rate moved from ${Math.round(con.prev * 100)}% to ${Math.round(con.value * 100)}%. Try a different calling window and send a text before calling.` });
    if (sp.value != null && teamSpeed != null && sp.value >= teamSpeed * THRESHOLDS.leads.slowSpeedFactor && sp.value - teamSpeed >= THRESHOLDS.leads.slowSpeedMinGapMin) flags.push({ tone: 'coach', text: `New leads wait about ${Math.round(sp.value)} min for a first call (team median ${Math.round(teamSpeed)} min). New-lead alerts can help.` });
    if (notes.prev && notes.value != null && notes.value < notes.prev * 0.6) flags.push({ tone: 'coach', text: `Fewer notes logged than your previous ${days} days (${notes.value} vs ${notes.prev}). A one-line note after each call helps whoever picks it up next.` });
    if (overdue > 0) flags.push({ tone: 'coach', text: `${overdue} follow-up${overdue === 1 ? ' is' : 's are'} overdue — clearing ${overdue === 1 ? 'it' : 'them'} first keeps drivers warm.` });
    if (sp.value != null && teamSpeed != null && sp.value <= teamSpeed * 0.6) flags.push({ tone: 'win', text: `Fastest first call on the team — ${Math.round(sp.value)} min median.` });
    if (con.value != null && con.prev != null && con.value - con.prev >= 0.05) flags.push({ tone: 'win', text: `Connect rate up ${Math.round((con.value - con.prev) * 100)} pts vs your previous ${days} days.` });
    if (hC.length > hP.length && hC.length > 0) flags.push({ tone: 'win', text: `${hC.length} hire${hC.length === 1 ? '' : 's'} this period, up from ${hP.length}.` });
    return { id: rid, name: rec.name, layers, spark, flags, rank: { hires: hC.length, applications: aC.length, connect: conC.v } };
  });
}
/** Leaderboard order is fully visible: hires, then applications, then connect rate. */
export function leaderboard(cards: Scorecard[]) {
  return cards.slice().sort((a, b) => b.rank.hires - a.rank.hires || b.rank.applications - a.rank.applications || (b.rank.connect ?? -1) - (a.rank.connect ?? -1));
}

export function scorecardsCsv(cards: Scorecard[], days: number): string[][] {
  const head = ['Recruiter', 'Layer', 'Metric', `Last ${days} days`, `Previous ${days} days`, 'Includes example data'];
  const rows: string[][] = [head];
  for (const c of cards) for (const l of c.layers) for (const x of l.metrics) rows.push([c.name, l.label, x.label, fmtValue(x.value, x.fmt), fmtValue(x.prev, x.fmt), x.ex ? 'yes' : 'no']);
  return rows;
}

export function fmtValue(v: number | null | undefined, fmt: Fmt): string {
  if (v == null || !isFinite(v)) return '—';
  switch (fmt) {
    case 'pct': return `${Math.round(v * 100)}%`;
    case 'min': return v < 60 ? `${Math.round(v)}m` : `${(v / 60).toFixed(1).replace(/\.0$/, '')}h`;
    case 'days': return `${Math.round(v)}d`;
    case 'int': return String(Math.round(v));
    case 'score': return `${Math.round(v)}`;
    default: return v >= 10 ? String(Math.round(v)) : v.toFixed(1).replace(/\.0$/, '');
  }
}

/** Funnel snapshot used by the analytics tab and the answer engine. */
export function stageCounts(ds: Pick<Dataset, 'leads' | 'drivers' | 'leadStages'>) {
  const P = pipesFor(ds);
  const open = openRecordsOf(ds);
  return (['leads', 'hiring', 'active', 'inactive'] as PipeKey[]).map((pipe) => ({
    pipe, label: P[pipe].label,
    stages: P[pipe].stages.filter((s) => !s.final).map((s) => ({ name: s.name, color: s.color, count: open.filter((o) => o.pipe === pipe && stageOf(pipe, o.r) === s.name).length })),
  }));
}
export { docsProgress };
