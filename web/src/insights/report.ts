/* Numbers for the Reports page. Every number keeps the people behind it, and
   only real records count: example history is never mixed in. */
import { SOURCE_LABELS } from './metrics';
import type { Facts } from './types';
import { DAY, inRange, median, recruiterNameOf } from './util';

export interface Who { kind: 'lead' | 'driver'; id: string; name: string; note: string; at: number }
export interface Step { key: string; label: string; people: Who[]; prev: number }
export interface SourceLine { key: string; label: string; leads: Who[]; hires: Who[]; spend: number | null; cost: number | null }
export interface Report { steps: Step[]; daysToHire: { v: number | null; prev: number | null; people: Who[] }; firstContact: { v: number | null; prev: number | null; people: Who[] }; sources: SourceLine[]; recruiters: { id: string; label: string; leads: Who[]; hires: Who[] }[]; weeks: { label: string; people: Who[] }[]; costPerHire: number | null; missingSpend: string[] }
export interface Range { from: number; to: number }
export interface Filter { source?: string; recruiter?: string }

const day = (t: number) => new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
export const sourceName = (k: string) => SOURCE_LABELS[k] || (k === 'unknown' || k === 'other' ? 'Unknown' : k);

export function buildReport(facts: Facts, drivers: any[], r: Range, f: Filter = {}, spend: Record<string, number | undefined> = {}, ownerOf: (d: any) => string = () => ''): Report {
  const before: Range = { from: r.from - (r.to - r.from), to: r.from };
  const ok = (source: string, who: string) => (!f.source || source === f.source) && (!f.recruiter || who === f.recruiter);
  const allLeads = facts.leads.filter((l) => !l.example && ok(l.source, l.ownerId)); const allHires = facts.hires.filter((h) => !h.example && ok(h.source, h.recruiterId));
  const src = new Map(facts.leads.map((l) => [l.id, l.source])); const sourceOf = (d: any) => d.source || src.get(d.leadId) || 'unknown';
  const applied = drivers.filter((d) => d && !d.archived && !d.example && d.appliedAt && ok(sourceOf(d), ownerOf(d)));
  const leadsIn = (x: Range) => allLeads.filter((l) => inRange(l.createdAt, x.from, x.to)); const hiresIn = (x: Range) => allHires.filter((h) => inRange(h.at, x.from, x.to)); const appsIn = (x: Range) => applied.filter((d) => inRange(+new Date(d.appliedAt), x.from, x.to));
  const lead = (l: any, note = `Added ${day(l.createdAt)}`): Who => ({ kind: 'lead', id: l.id, name: l.name, note, at: l.createdAt });
  const hire = (h: any, note = `Hired ${day(h.at)}`): Who => ({ kind: 'driver', id: h.recordId, name: h.name, note, at: h.at });
  const app = (d: any): Who => ({ kind: 'driver', id: d.id, name: d.name, note: `Applied ${day(+new Date(d.appliedAt))}`, at: +new Date(d.appliedAt) });
  const L = leadsIn(r), P = leadsIn(before), H = hiresIn(r), HP = hiresIn(before);
  const steps: Step[] = [
    { key: 'leads', label: 'New leads', people: L.map((l) => lead(l)), prev: P.length }, { key: 'reached', label: 'Reached', people: L.filter((l) => l.reached).map((l) => lead(l)), prev: P.filter((l) => l.reached).length },
    { key: 'qualified', label: 'Qualified', people: L.filter((l) => l.qualified).map((l) => lead(l)), prev: P.filter((l) => l.qualified).length },
    { key: 'applied', label: 'Applications', people: appsIn(r).map(app), prev: appsIn(before).length }, { key: 'hired', label: 'Hired', people: H.map((h) => hire(h)), prev: HP.length },
  ];
  const timed = (xs: typeof H) => xs.filter((h) => h.daysToHire != null); const called = (xs: typeof L) => xs.filter((l) => l.firstContactMin != null);
  const days = Math.max(1, (r.to - r.from) / DAY);
  const keys = [...new Set([...L.map((l) => l.source), ...H.map((h) => h.source)])];
  const sources = keys.map((key) => { const hs = H.filter((h) => h.source === key); const s = spend[key] == null ? null : (spend[key]! * days) / 30; return { key, label: sourceName(key), leads: L.filter((l) => l.source === key).map((l) => lead(l)), hires: hs.map((h) => hire(h)), spend: s, cost: s != null && hs.length ? s / hs.length : null }; }).sort((a, b) => b.hires.length - a.hires.length || b.leads.length - a.leads.length);
  const people = [...new Set([...L.map((l) => l.ownerId), ...H.map((h) => h.recruiterId)])].map((id) => ({ id, label: id ? recruiterNameOf(id) : 'No one yet', leads: L.filter((l) => l.ownerId === id).map((l) => lead(l)), hires: H.filter((h) => h.recruiterId === id).map((h) => hire(h)) })).sort((a, b) => b.hires.length - a.hires.length || b.leads.length - a.leads.length);
  const n = Math.min(26, Math.max(1, Math.ceil(days / 7)));
  const weeks = Array.from({ length: n }, (_, i) => { const to = r.to - (n - 1 - i) * 7 * DAY; const from = Math.max(r.from, to - 7 * DAY); return { label: day(from), people: H.filter((h) => inRange(h.at, from, to)).map((h) => hire(h)) }; });
  const paid = sources.filter((s) => s.spend != null); const paidHires = paid.reduce((a, s) => a + s.hires.length, 0);
  return {
    steps, sources, recruiters: people, weeks,
    daysToHire: { v: median(timed(H).map((h) => h.daysToHire!)), prev: median(timed(HP).map((h) => h.daysToHire!)), people: timed(H).map((h) => hire(h, `${h.daysToHire} days`)) },
    firstContact: { v: median(called(L).map((l) => l.firstContactMin!)), prev: median(called(P).map((l) => l.firstContactMin!)), people: called(L).sort((a, b) => b.firstContactMin! - a.firstContactMin!).map((l) => lead(l, `First contact after ${minutes(l.firstContactMin!)}`)) },
    costPerHire: paidHires ? paid.reduce((a, s) => a + s.spend!, 0) / paidHires : null, missingSpend: sources.filter((s) => s.spend == null && s.key !== 'unknown').map((s) => s.label),
  };
}
export const minutes = (m: number | null) => (m == null ? '—' : m < 60 ? `${Math.round(m)} min` : m < 1440 ? `${Math.round(m / 6) / 10} hours` : `${Math.round(m / 144) / 10} days`);
export const money = (v: number | null) => (v == null ? '—' : v.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }));

export const PRESETS = [['7', 'Last 7 days'], ['30', 'Last 30 days'], ['90', 'Last 90 days'], ['month', 'This month'], ['last', 'Last month'], ['own', 'Choose dates']] as const;
export type Preset = (typeof PRESETS)[number][0];
export function rangeOf(p: Preset, own: { from: string; to: string }, now = Date.now()): Range {
  const d = new Date(now); const first = (m: number) => +new Date(d.getFullYear(), d.getMonth() + m, 1);
  if (p === 'month') return { from: first(0), to: now + 1 }; if (p === 'last') return { from: first(-1), to: first(0) };
  if (p === 'own') { const a = +new Date(own.from + 'T00:00:00'), b = +new Date(own.to + 'T00:00:00'); if (isFinite(a) && isFinite(b) && b >= a) { const e = new Date(b); e.setDate(e.getDate() + 1); return { from: a, to: +e }; } return { from: now - 30 * DAY, to: now + 1 }; }
  return { from: now - +p * DAY, to: now + 1 };
}
export function reportCsv(r: Report): string[][] {
  return [['Step', 'Now', 'Before'], ...r.steps.map((s) => [s.label, String(s.people.length), String(s.prev)]), ['Median days to hire', String(r.daysToHire.v ?? ''), String(r.daysToHire.prev ?? '')], ['Median minutes to first contact', String(r.firstContact.v ?? ''), String(r.firstContact.prev ?? '')], [],
    ['Source', 'Leads', 'Hires', 'Spend', 'Cost per hire'], ...r.sources.map((s) => [s.label, String(s.leads.length), String(s.hires.length), s.spend == null ? '' : s.spend.toFixed(0), s.cost == null ? '' : s.cost.toFixed(0)]), [],
    ['Recruiter', 'Leads', 'Hires'], ...r.recruiters.map((x) => [x.label, String(x.leads.length), String(x.hires.length)]), [], ['Hired', 'When'], ...r.steps[4].people.map((p) => [p.name, new Date(p.at).toISOString().slice(0, 10)])];
}
