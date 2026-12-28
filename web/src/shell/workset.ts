/* Large companies: the browser holds only the people on screen ("working set") and
   asks the server for everything else. Small companies hold everybody, and all of
   this does nothing. */
import React from 'react';
import { api, session } from './session';
import { absorb, holdsEverybody, peopleHeld, touch } from './sync';

export const isLarge = () => !holdsEverybody();
export type Ask = Record<string, any>;
export const startOfToday = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return +d / 1000; };
const withDay = (f: Ask = {}) => ({ ...f, today0: startOfToday() });

/** Put what the server sent where the pages look for it. */
function take(items: any[]) { absorb(items); touch(items); return items; }

export async function findPeople(f: Ask, opts: { sort?: string; down?: boolean; limit?: number; skip?: number; count?: boolean } = {}): Promise<{ items: any[]; total: number | null }> {
  const r = await api('POST', '/people/find', { f: withDay(f), ...opts }); take(r.items); return r;
}
export async function loadBoard(f: Ask, stages: string[], per = 25, skip = 0): Promise<{ columns: Record<string, { count: number; avgDays: number | null; ids: string[] }>; total: number }> {
  const r = await api('POST', '/people/board', { f: withDay(f), stages, per, skip }); take(Object.values<any>(r.columns).flatMap((c) => c.items)); return r;
}
export const countPeople = (f: Ask, late: Record<string, number>) => api('POST', '/people/counts', { f: withDay(f), late });

/** Make sure these people can be opened. Does nothing when they are already here. */
export async function ensurePeople(ids: (string | null | undefined)[]): Promise<void> {
  if (!isLarge()) return;
  const held = peopleHeld(); const need = [...new Set(ids.filter((x): x is string => !!x && !held.has(x)))].slice(0, 200);
  if (need.length) take((await api('POST', '/people/get', { ids: need })).items);
}
/** Before adding someone: bring in whoever already has this phone or email, so the usual duplicate check sees them. */
export async function ensureSame(phone?: string, email?: string): Promise<void> {
  if (isLarge() && (phone || email)) take((await api('POST', '/people/same', { phone, email })).items);
}

/* ── what a browser does not start with: finished and older tasks, documents, messages and calls ── */
const known = new Map<string, number>(); // people and files already asked about
/** Everything about these people (all the ids they have had) and these files. */
export async function bringAbout(ids: (string | null | undefined)[], files: (string | null | undefined)[] = []): Promise<void> {
  if (!session) return;
  const now = Date.now(); const need = (xs: typeof ids, k: string) => [...new Set(xs.filter((x): x is string => !!x && now - (known.get(k + x) || 0) > 600_000))].slice(0, 200);
  const p = need(ids, 'p:'), f = need(files, 'f:'); if (!p.length && !f.length) return;
  const mark = (at: number) => { p.forEach((x) => known.set('p:' + x, at)); f.forEach((x) => known.set('f:' + x, at)); };
  mark(now);
  try { absorb((await api('POST', '/workspace/about', { ids: p, files: f })).items); } catch (e) { mark(0); throw e; }
}
/** Bring in the older records of whoever is on screen. */
export function useAbout(r: any) {
  const ids = r ? [r.id, r.leadId, r.convertedTo] : []; const files = (r?.documents || []).map((d: any) => d.fileId);
  React.useEffect(() => { void bringAbout(ids, files).catch(() => {}); }, [ids.join(), files.join()]); // eslint-disable-line react-hooks/exhaustive-deps
}
export async function findOlder(c: string, q = '', before = 0): Promise<{ before: number; more: boolean; items: any[] }> {
  const r = await api('POST', '/workspace/older', { c, q, before }); absorb(r.items); return r;
}

/** Ask again when the question changes, after something was saved, and every so often. */
export function useAsk<V>(key: string | null, run: () => Promise<V>, every = 20000): { v: V | null; busy: boolean; error: string; again: () => void } {
  const [s, set] = React.useState<{ key: string | null; v: V | null; error: string }>({ key: null, v: null, error: '' });
  const [n, again] = React.useReducer((x: number) => x + 1, 0); const latest = React.useRef(run); latest.current = run;
  React.useEffect(() => {
    if (key == null) return; let on = true; let wait: any;
    const go = () => latest.current().then((v) => on && set({ key, v, error: '' }), (e) => on && set((p) => ({ ...p, key, error: e.message || 'Could not load' })));
    const soon = () => { clearTimeout(wait); wait = setTimeout(go, 300); };
    wait = setTimeout(go, s.key == null ? 0 : 180);
    const t = setInterval(() => { if (document.visibilityState === 'visible') void go(); }, every);
    window.addEventListener('qh:saved', soon);
    return () => { on = false; clearTimeout(wait); clearInterval(t); window.removeEventListener('qh:saved', soon); };
  }, [key, n]); // eslint-disable-line react-hooks/exhaustive-deps
  return { v: s.v, busy: key != null && s.key !== key, error: s.key === key ? s.error : '', again };
}
/** For search boxes that look through the people held here: brings in the matches from the server. */
export function useRemoteSearch(q: string, f: Ask = {}, limit = 12): { v: unknown; busy: boolean } {
  const s = q.trim(); return useAsk(isLarge() && s.length > 1 ? JSON.stringify([s, f]) : null, () => findPeople({ ...f, q: s }, { limit, count: false }), 600000);
}
/** The same for tasks and documents, which every browser holds only in part. */
export function useOlderSearch(c: string, q: string): { v: unknown; busy: boolean } {
  const s = q.trim(); return useAsk(session && s.length > 1 ? JSON.stringify([c, s]) : null, () => findOlder(c, s), 600000);
}
