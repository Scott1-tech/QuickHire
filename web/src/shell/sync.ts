/* Keeps this browser's stores and the shared workspace in step.

   The stores write to `disk` (memory, in a real workspace). Every second
   this module compares them with the last version the server confirmed (the
   shadow), sends what changed, and every few seconds fetches what teammates
   changed. Incoming changes are merged field by field and handed to the stores
   as `storage` events, the same way another tab would. */
import React from 'react';
import { api, ApiError, session } from './session';
import { merge3, same } from './merge';
import { DATA_KEYS, LOGS, Rec, SLICES, Slice } from './slices';
import { disk } from './disk';

type Entry = { rev: number; data: any };
type Change = { c: string; id: string; rev: number; data: any };
export type SyncState = 'saved' | 'saving' | 'offline' | 'signed_out' | 'error';

const META = 'qh_sync_v1';
const shadow = new Map<string, Entry>();
const seen = new Map<string, string | null>(); // store key -> raw text already compared
let since = '0'; // where the server said to go on from
let pushing = false;
let retryAt = 0;
let status: SyncState = 'saved';
let problem = '';
const listeners = new Set<() => void>();
const k = (c: string, id: string) => c + '|' + id;
const sliceOf = new Map(SLICES.flatMap((s) => s.cols.map((c) => [c, s] as const)));

function setStatus(s: SyncState, why = '') { if (s === status && why === problem) return; status = s; problem = why; listeners.forEach((l) => l()); }
export function useSyncState() {
  const [, force] = React.useReducer((x) => x + 1, 0);
  React.useEffect(() => { listeners.add(force); return () => { listeners.delete(force); }; }, []);
  return { status, problem };
}

/** Sent envelopes belong to the server; from here only their filing can change. */
const FILING = ['folder', 'deletedAt', 'signedFileId', 'staleNotifiedAt', 'driverId', 'leadId'];
const owned = (c: string, d: any) => c === 'esign.envelopes' && !!d?.server;
const equal = (c: string, mine: any, base: any) => (owned(c, base) && mine ? FILING.every((f) => (mine[f] ?? null) === (base[f] ?? null)) : same(mine, base));
const combine = (c: string, base: any, mine: any, theirs: any) => (owned(c, theirs) ? { ...theirs, ...Object.fromEntries(FILING.filter((f) => base && (mine[f] ?? null) !== (base[f] ?? null)).map((f) => [f, mine[f]])) } : merge3(base, mine, theirs));

const parse = (raw: string | null) => { try { return raw ? JSON.parse(raw) : null; } catch { return null; } };
/* Work that has not reached the server yet is also kept in localStorage, so closing the browser does not lose it. */
type Unsent = Record<string, { base: number; data: any }>;
function readMeta(): { uid?: string; dirty: Unsent } { const m = parse(localStorage.getItem(META)); const d = m?.dirty || {}; return { uid: m?.uid, dirty: Object.fromEntries(Object.entries<any>(d).filter(([, x]) => x && typeof x === 'object')) }; }
function writeMeta(todo: (Rec & { base: number })[]) { try { localStorage.setItem(META, JSON.stringify({ uid: session?.user.id, dirty: Object.fromEntries(todo.map((t) => [k(t.c, t.id), { base: t.base, data: t.data }])) })); } catch { /* full */ } }

/* ── large companies hold only some people ── */
const PEOPLE = ['recruit.leads', 'hire.drivers'];
const MOST = 1200; // people held at once
let whole = true;
const used = new Map<string, number>(); // when a person was last asked for
export const holdsEverybody = () => whole;
export function touch(items: { c: string; id: string }[]) { const t = Date.now(); if (!whole) { items.forEach((i) => used.set(k(i.c, i.id), t)); trim(t); } }
export function peopleHeld(): Set<string> { const out = new Set<string>(); for (const [key, e] of shadow) { const cut = key.indexOf('|'); if (e.data != null && PEOPLE.includes(key.slice(0, cut))) out.add(key.slice(cut + 1)); } return out; }
/** Let go of people nobody has looked at for a while. Anything unsent stays. */
function trim(t: number) {
  const held = [...shadow.keys()].filter((key) => PEOPLE.includes(key.slice(0, key.indexOf('|'))));
  if (held.length <= MOST) return;
  const busy = new Set(changes().map((x) => k(x.c, x.id)));
  const go = new Set(held.filter((key) => !busy.has(key) && t - (used.get(key) || 0) > 120_000).sort((a, b) => (used.get(a) || 0) - (used.get(b) || 0)).slice(0, held.length - MOST));
  if (!go.size) return;
  for (const s of SLICES.filter((x) => x.cols.some((c) => PEOPLE.includes(c)))) {
    const v = parse(disk.getItem(s.key)); const now = new Map<string, Map<string, any>>(s.cols.map((c) => [c, new Map()]));
    for (const r of s.read(v)) if (!go.has(k(r.c, r.id))) now.get(r.c)!.set(r.id, r.data);
    const next = JSON.stringify(s.write(v, (c) => now.get(c)!));
    disk.setItem(s.key, next); window.dispatchEvent(new StorageEvent('storage', { key: s.key, newValue: next }));
  }
  go.forEach((key) => { shadow.delete(key); used.delete(key); });
}
/** What only the browser can work out about a person, sent along when they are saved. */
let hints: (c: string, data: any) => any = () => undefined;
export function setHints(fn: typeof hints) { hints = fn; }

/** Local records that differ from what the server has. */
function changes(slices: Slice[] = SLICES): (Rec & { base: number })[] {
  const out: (Rec & { base: number })[] = [];
  for (const s of slices) {
    const v = parse(disk.getItem(s.key));
    if (v == null) continue; // cleared storage is never a delete
    const mine = new Set<string>();
    for (const r of s.read(v)) {
      const key = k(r.c, r.id); mine.add(key);
      const sh = shadow.get(key);
      if (!sh || !equal(r.c, r.data, sh.data)) out.push({ ...r, base: sh?.rev || 0 });
    }
    for (const [key, e] of shadow) { const [c, id] = [key.slice(0, key.indexOf('|')), key.slice(key.indexOf('|') + 1)]; if (!s.cols.includes(c) || e.data == null || mine.has(key)) continue; if (LOGS.has(c)) shadow.delete(key); else out.push({ c, id, data: null, base: e.rev }); }
  }
  return out;
}

/** Fold server records into the local stores, keeping unsent local edits. */
export function absorb(items: Change[]) {
  if (!items.length) return;
  window.dispatchEvent(new Event('qh:flush')); // stores that save on a delay write now
  const touched = new Set(items.map((i) => sliceOf.get(i.c)).filter(Boolean) as Slice[]);
  for (const s of touched) {
    const raw = disk.getItem(s.key); const v = parse(raw);
    const now = new Map<string, Map<string, any>>(s.cols.map((c) => [c, new Map()]));
    for (const r of s.read(v)) now.get(r.c)!.set(r.id, r.data);
    for (const i of items) {
      if (!s.cols.includes(i.c)) continue;
      const key = k(i.c, i.id); const sh = shadow.get(key); const m = now.get(i.c)!; const mine = m.get(i.id);
      if (sh && sh.rev >= i.rev) continue; // already have this version
      shadow.set(key, { rev: i.rev, data: i.data });
      const edited = !equal(i.c, mine, sh?.data);
      if (i.data == null) { if (!edited) m.delete(i.id); else if (mine != null) shadow.delete(key); } // deleted there, edited here: keep the edit
      else if (!edited) m.set(i.id, i.data);
      else if (mine != null) m.set(i.id, combine(i.c, sh?.data, mine, i.data));
      else if (LOGS.has(i.c)) m.set(i.id, i.data);
      else m.delete(i.id); // deleted here; the delete goes out next
    }
    const next = JSON.stringify(s.write(v, (c) => now.get(c)!));
    if (next === raw) continue;
    try { disk.setItem(s.key, next); } catch { setStatus('error', 'This browser is out of storage space.'); }
    window.dispatchEvent(new StorageEvent('storage', { key: s.key, newValue: next }));
  }
}

async function send(items: (Rec & { base: number })[], keepalive = false) {
  for (let i = 0; i < items.length;) {
    const batch: typeof items = []; let size = 0;
    for (; i < items.length && batch.length < 100; i++) { const n = JSON.stringify(items[i]).length; if (batch.length && size + n > (keepalive ? 50_000 : 2_000_000)) break; size += n; batch.push(items[i]); }
    const sent = batch.map((b) => ({ c: b.c, id: b.id, base: b.base, data: b.data, ...(b.data && PEOPLE.includes(b.c) ? { x: hints(b.c, b.data) } : {}) }));
    const res = await api('POST', '/workspace/push', { items: sent }, { keepalive });
    const back: Change[] = [];
    (res.results as any[]).forEach((r, n) => { if (r.conflict) back.push(r); else shadow.set(k(r.c, r.id), { rev: r.rev, data: sent[n].data }); });
    absorb(back);
  }
}

function fail(e: any) {
  retryAt = Date.now() + 5000;
  if (e instanceof ApiError && e.status === 401) setStatus('signed_out');
  else if (e instanceof ApiError && e.status < 500) setStatus('error', e.message);
  else setStatus('offline');
}

export async function pushNow(): Promise<void> {
  if (pushing || status === 'signed_out' || Date.now() < retryAt) return;
  const stale = SLICES.filter((s) => seen.get(s.key) !== disk.getItem(s.key));
  if (!stale.length && status === 'saved') return;
  const todo = changes(status === 'saved' ? stale : SLICES);
  const raws = SLICES.map((s) => [s.key, disk.getItem(s.key)] as const);
  writeMeta(todo);
  if (!todo.length) { raws.forEach(([key, r]) => seen.set(key, r)); setStatus('saved'); return; }
  pushing = true; setStatus('saving');
  try {
    // copies, so an edit made while the request is out is not mistaken for sent
    await send(todo.map((t) => ({ ...t, data: t.data == null ? null : JSON.parse(JSON.stringify(t.data)) })));
    raws.forEach(([key, r]) => seen.set(key, r)); writeMeta([]); setStatus('saved'); window.dispatchEvent(new Event('qh:saved'));
  } catch (e) { fail(e); } finally { pushing = false; }
}

/** Kinds with more open records than a browser starts with. */
let cutOff: string[] = [];
export const startedWithout = (c: string) => cutOff.includes(c);

async function fetchNew(): Promise<{ items: Change[]; rev: string; more: boolean; cutOff?: string[] }> {
  if (whole) return api('GET', `/workspace/changes?since=${encodeURIComponent(since)}`);
  const have = Object.fromEntries([...shadow].filter(([key]) => PEOPLE.includes(key.slice(0, key.indexOf('|')))).map(([key, e]) => [key, e.rev]));
  const r = await api('POST', '/workspace/poll', { since, have });
  return { ...r, items: [...r.items, ...r.people] };
}

export async function pullNow(): Promise<void> {
  if (status === 'signed_out') return;
  try {
    for (;;) {
      const r = await fetchNew();
      absorb(r.items); since = r.rev;
      if (!r.more) break;
    }
    if (status === 'offline') { retryAt = 0; setStatus('saving'); await pushNow(); }
  } catch (e) { fail(e); }
}
/** Send, then fetch: used right after an action that needs the server's answer. */
export async function syncNow() { window.dispatchEvent(new Event('qh:flush')); await pushNow(); await pullNow(); }

export function clearLocalData() { [...DATA_KEYS, META].forEach((x) => { try { localStorage.removeItem(x); } catch { /* blocked */ } }); }

const sliceKeys = new Set(SLICES.map((s) => s.key));
/** Fill the local stores before the app is imported. */
export async function loadWorkspace() {
  const meta = readMeta();
  if (meta.uid !== session!.user.id) { clearLocalData(); meta.dirty = {}; }
  DATA_KEYS.filter((x) => sliceKeys.has(x)).forEach((x) => localStorage.removeItem(x)); // left by an earlier version
  whole = (await api('GET', '/people/size')).whole;
  const all: Change[] = [];
  for (;;) { const r = await fetchNew(); all.push(...r.items); since = r.rev; if (r.cutOff) cutOff = r.cutOff; if (!r.more) break; }
  if (!whole) { // people with unsent work, and those I look after
    const ids = Object.keys(meta.dirty).filter((x) => PEOPLE.includes(x.slice(0, x.indexOf('|')))).map((x) => x.slice(x.indexOf('|') + 1));
    if (ids.length) all.push(...(await api('POST', '/people/get', { ids })).items);
  }
  const latest = new Map(all.map((i) => [k(i.c, i.id), i]));
  for (const [key, i] of latest) shadow.set(key, { rev: i.rev, data: i.data });
  for (const s of SLICES) {
    const v = parse(disk.getItem(s.key));
    const now = new Map<string, Map<string, any>>(s.cols.map((c) => [c, new Map()]));
    for (const i of latest.values()) if (s.cols.includes(i.c) && i.data != null) now.get(i.c)!.set(i.id, i.data);
    // edits that never reached the server last time
    for (const [key, { base, data: mine }] of Object.entries(meta.dirty)) {
      const cut = key.indexOf('|'); const c = key.slice(0, cut), id = key.slice(cut + 1);
      if (!s.cols.includes(c)) continue;
      const srv = shadow.get(key);
      if (mine == null) { if (!LOGS.has(c) && srv && srv.rev === base) now.get(c)!.delete(id); }
      else now.get(c)!.set(id, srv?.data && (srv.rev !== base || owned(c, srv.data)) ? combine(c, null, mine, srv.data) : mine);
    }
    const next = JSON.stringify(s.write(v, (c) => now.get(c)!));
    try { disk.setItem(s.key, next); } catch { setStatus('error', 'This browser is out of storage space.'); }
  }
  if (Object.keys(meta.dirty).length) status = 'saving';
}

/** Upload everything currently in this browser (first setup). */
export async function uploadAll() { await send(changes()); writeMeta([]); }

export function startSync() {
  if (!session) return;
  setInterval(() => { void pushNow(); }, 1000);
  setInterval(() => { if (document.visibilityState === 'visible') void pullNow(); }, 4000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void pullNow(); });
  window.addEventListener('pagehide', () => {
    if (sessionStorage.getItem('qh_signing_out')) { clearLocalData(); return; }
    window.dispatchEvent(new Event('qh:flush'));
    const todo = changes(); writeMeta(todo);
    if (todo.length && status !== 'signed_out') void send(todo, true).catch(() => {});
  });
}

/** Test helper. */
export function __resetSyncForTests() { shadow.clear(); seen.clear(); since = '0'; status = 'saved'; pushing = false; retryAt = 0; whole = true; used.clear(); cutOff = []; }
