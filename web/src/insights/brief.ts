/* Morning brief — pure: yesterday's numbers (vs the 7 days before), today's
   top 3 issues and wins. Rendered at the top of Insights and exported so the
   Dashboard can show it too. */
import { connectRate } from './metrics';
import type { HistoryEntry } from './state';
import type { Dataset, Issue } from './types';
import { DAY, inRange, plural, startOfDay, ts } from './util';

export interface BriefNumber { key: string; label: string; value: number | null; avg: number | null; fmt: 'int' | 'pct'; ex: boolean; better: 'up' | 'down' }
export interface Brief { date: number; numbers: BriefNumber[]; top: Issue[]; wins: string[]; criticalCount: number }

const SEV: Record<string, number> = { critical: 0, warning: 1, opportunity: 2 };

export function morningBrief(ds: Dataset, issues: Issue[], history: HistoryEntry[], now = ds.now): Brief {
  const today = startOfDay(now); const y0 = today - DAY;
  const f = ds.facts;
  const per = (fn: (a: number, b: number) => { v: number | null; ex: boolean }) => {
    const y = fn(y0, today);
    const prior = Array.from({ length: 7 }, (_, i) => fn(y0 - (i + 1) * DAY, y0 - i * DAY));
    const vals = prior.map((p) => p.v).filter((v): v is number => v != null);
    return { value: y.v, avg: vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null, ex: y.ex || prior.some((p) => p.ex) };
  };
  const count = <T extends { example: boolean }>(xs: T[], at: (x: T) => number, pred: (x: T) => boolean = () => true) => (a: number, b: number) => { const hit = xs.filter((x) => pred(x) && inRange(at(x), a, b)); return { v: hit.length, ex: hit.some((x) => x.example) }; };
  const signed = (a: number, b: number) => { const n = ds.envelopes.filter((e) => e.status === 'completed' && inRange(ts(e.completedAt), a, b)).length; return { v: n, ex: false }; };
  const checkIns = (a: number, b: number) => { let n = 0; for (const d of ds.drivers) for (const c of d.checkIns || []) if (c.doneAt && inRange(ts(c.doneAt), a, b)) n++; return { v: n, ex: false }; };
  const numbers: BriefNumber[] = [
    { key: 'leads', label: 'New leads', ...per(count(f.leads, (l) => l.createdAt)), fmt: 'int', better: 'up' },
    { key: 'calls', label: 'Calls made', ...per(count(f.calls, (c) => c.at, (c) => c.direction === 'outbound')), fmt: 'int', better: 'up' },
    { key: 'connect', label: 'Connect rate', ...per((a, b) => { const m = connectRate(f.calls, [a, b]); return { v: m.n ? m.v : null, ex: m.ex > 0 }; }), fmt: 'pct', better: 'up' },
    { key: 'texts', label: 'Texts sent', ...per(count(f.sms, (s) => s.at, (s) => s.direction === 'outbound')), fmt: 'int', better: 'up' },
    { key: 'apps', label: 'Applications', ...per(count(f.leads, (l) => l.convertedAt ?? NaN, (l) => l.convertedAt != null)), fmt: 'int', better: 'up' },
    { key: 'hires', label: 'Hires', ...per(count(f.hires, (h) => h.at)), fmt: 'int', better: 'up' },
    { key: 'signed', label: 'Envelopes signed', ...per(signed), fmt: 'int', better: 'up' },
    { key: 'checkins', label: 'Check-ins done', ...per(checkIns), fmt: 'int', better: 'up' },
  ];
  const active = issues.filter((i: any) => !i.state || ['open', 'assigned', 'in_progress'].includes(i.state.status));
  const top = active.slice().sort((a, b) => SEV[a.severity] - SEV[b.severity] || (a.example ? 1 : 0) - (b.example ? 1 : 0) || b.affected.length - a.affected.length).slice(0, 3);
  const wins: string[] = [];
  const resolved = history.filter((h) => h.event === 'resolved' && +new Date(h.at) >= y0);
  if (resolved.length) wins.push(`${plural(resolved.length, 'issue')} resolved since yesterday${resolved[0] ? ` — latest: ${resolved[0].title}` : ''}.`);
  const hiresY = f.hires.filter((h) => inRange(h.at, y0, today));
  if (hiresY.length) wins.push(`${plural(hiresY.length, 'hire')} yesterday${hiresY.some((h) => !h.example) ? `: ${hiresY.filter((h) => !h.example).map((h) => h.name).join(', ')}` : ''}.`);
  const sig = numbers.find((n) => n.key === 'signed');
  if (sig?.value) wins.push(`${plural(sig.value, 'envelope')} signed yesterday.`);
  const conn = numbers.find((n) => n.key === 'connect');
  if (conn?.value != null && conn.avg != null && conn.value - conn.avg >= 0.05) wins.push(`Connect rate ${Math.round(conn.value * 100)}% yesterday — above the 7-day average of ${Math.round(conn.avg * 100)}%.`);
  const opp = active.filter((i) => i.severity === 'opportunity');
  if (opp.length) wins.push(`${plural(opp.length, 'opportunity', 'opportunities')} ready: ${opp.slice(0, 2).map((i) => i.title).join('; ')}.`);
  return { date: y0, numbers, top, wins: wins.slice(0, 4), criticalCount: active.filter((i) => i.severity === 'critical').length };
}
