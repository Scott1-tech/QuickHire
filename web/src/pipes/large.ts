/* Boards and lists of a large company: the server picks who belongs on screen and
   does the counting. The people it sends land in the usual stores, so everything
   else on the page works as always. */
import React from 'react';
import { PipeDef, Filters, ColumnMetric, isHot, openStages, readyToAdvance, pipeOfDriver } from './lifecycle';
import { rateLead } from '../recruit/quality';
import { setHints } from '../shell/sync';
import { Ask, countPeople, findPeople, isLarge, loadBoard, useAsk } from '../shell/workset';
import { api } from '../shell/session';
import { pipes } from './service';
import { PipeKey } from './stages';
import { funnels } from './config';
import { showSnack } from '../shell/undo';
import type { SortState } from './ListView';

setHints((c, d) => {
  const pipe: PipeKey = c === 'recruit.leads' ? 'leads' : pipeOfDriver(d); const def = pipes()[pipe];
  try { return { ready: readyToAdvance(def, d), hot: isHot(pipe, d), quality: pipe === 'leads' ? rateLead(d).label : '' }; } catch { return undefined; }
});

export const lateOf = (def: PipeDef) => Object.fromEntries(def.stages.filter((s) => s.maxDays > 0 && !s.final).map((s) => [s.name, s.maxDays]));
export function askOf(def: PipeDef, f: Filters): Ask {
  const { pastSla, chips, ...rest } = f as any; void chips;
  return { ...rest, pipe: def.id, ...(pastSla ? { late: lateOf(def) } : {}) };
}
export interface LargeView {
  metrics: Record<string, ColumnMetric> | null; counts: Record<string, number>; tabs: Record<string, number>; total: number | null;
  more: (stage?: string) => void; busy: boolean; error: string;
}
/** Everything the pipeline page needs from the server, or null when it already holds everybody. */
export function useLarge(def: PipeDef, f: Filters, view: string, sort: SortState): LargeView | null {
  const large = isLarge(); const ask = askOf(def, f); const key = JSON.stringify([def.id, ask]); const stages = openStages(def).map((s) => s.name);
  const pages = React.useRef<{ key: string; n: Record<string, number> }>({ key: '', n: {} }); if (pages.current.key !== key + view) pages.current = { key: key + view, n: {} };
  const board = useAsk(large && view === 'board' ? 'b' + key + stages.join() : null, () => loadBoard(ask, stages));
  const SORT: Record<string, string> = { name: 'name', stage: 'stage', days: 'since', recruiter: 'owner', next: 'due' };
  const by = view === 'list' ? { sort: SORT[sort.key] || 'name', down: sort.key === 'days' ? sort.dir === 1 : sort.dir === -1 } : { sort: 'due', down: false };
  const list = useAsk(large && view !== 'board' ? 'l' + key + view + JSON.stringify(by) : null, () => findPeople(view === 'list' ? ask : { ...ask, planned: true }, { ...by, limit: view === 'list' ? 50 : 200 }));
  const { overdue, today, noNext, pastSla, ready, review, stage, ...plain } = f as any;
  const n = useAsk(large ? 'n' + JSON.stringify([def.id, plain]) : null, () => countPeople(askOf(def, plain), lateOf(def)));
  const all = useAsk<Record<string, Record<string, number>>>(large ? 'pipes' : null, () => api('GET', '/people/pipes'));
  if (!large) return null;
  const sum = (pipe: string, skip: string[]) => Object.entries(all.v?.[pipe] || {}).reduce((a, [s, x]) => a + (skip.includes(s) ? 0 : x), 0);
  const tabs = { leads: sum('leads', ['Not qualified']), hiring: sum('hiring', ['Withdrawn / Rejected']), active: sum('active', []), inactive: sum('inactive', ['Do not rehire']), ...Object.fromEntries(funnels().map((x) => [x.id, sum(x.id, ['Not qualified'])])) };
  const cols = board.v?.columns; const src = view === 'board' ? board : list;
  return {
    metrics: cols ? Object.fromEntries(Object.entries(cols).map(([s, c]) => [s, { count: c.count, avgDays: c.avgDays, pastSla: 0, conversion: null }])) : null,
    counts: { overdue: n.v?.overdue || 0, today: n.v?.today || 0, noNext: n.v?.noNext || 0, pastSla: n.v?.late || 0, ready: n.v?.ready || 0, review: n.v?.review || 0 }, tabs,
    total: view === 'board' ? board.v?.total ?? null : list.v?.total ?? null, busy: src.busy, error: src.error,
    more: (s = '') => {
      const page = pages.current.n[s] = (pages.current.n[s] || 0) + 1;
      void (s ? loadBoard(ask, [s], 25, page * 25) : findPeople(ask, { ...by, limit: 50, skip: page * 50, count: false })).catch((e) => { pages.current.n[s]--; showSnack(e.message, 'warning'); });
    },
  };
}
/** How many people are in a stage or an extra pipeline right now, wherever they are. */
export async function peopleIn(pipe: string, stage?: string): Promise<number> { const p = (await api('GET', '/people/pipes'))[pipe] || {}; return stage ? p[stage] || 0 : Object.values<number>(p).reduce((a, b) => a + b, 0); }
