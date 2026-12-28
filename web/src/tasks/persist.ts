/* Persisted task list for the Tasks workspace (and readers outside it, like
   My day). Before this, the workspace kept tasks in component state only, so a
   completed task came back as open after navigating away.

   The list = the saved list (or the seed on first run) + any task pushed
   through the bus since, minus tasks an Undo withdrew. */
import { disk } from '../shell/disk';
import { SEED_TASKS } from './data';
import { withRepeats } from './extras';
import { session } from '../shell/session';
import { externalTasks, withdrawnIds, subscribeTasks, subscribeWithdrawn, clearExternal } from './bus';

const LS = 'qh_tasks_v1';
const MAX = session ? Infinity : 4000; // a teammate may still need what is dropped here
let cache: any[] | null = null;
const listeners = new Set<() => void>();
const remote = new Set<(list: any[]) => void>();

function read(): any[] | null {
  try { const r = disk.getItem(LS); const v = r ? JSON.parse(r) : null; return Array.isArray(v) ? v : null; } catch { return null; }
}

export function loadTasks(): any[] {
  if (!cache) cache = read() || SEED_TASKS.map((t) => ({ ...t }));
  const gone = new Set(withdrawnIds());
  const have = new Set(cache.map((t) => t.id));
  const fresh = externalTasks().filter((t) => !have.has(t.id) && !gone.has(t.id));
  return [...fresh, ...cache.filter((t) => !gone.has(t.id))];
}

export function saveTasks(list: any[]) {
  const next = withRepeats(list); if (next !== list) queueMicrotask(() => remote.forEach((l) => l(loadTasks())));
  // too many to keep: the oldest finished ones go first
  cache = next.length <= MAX ? next : (() => { let over = next.length - MAX; return next.slice().reverse().filter((t) => !(t.status === 'complete' && over-- > 0)).reverse(); })();
  try { disk.setItem(LS, JSON.stringify(cache)); } catch { /* quota — keep in memory */ }
  listeners.forEach((l) => l());
}

/** Patch one task from outside the workspace (e.g. completing it from My day). */
export function patchTask(id: string, patch: any): any | null {
  let hit: any = null;
  const next = loadTasks().map((t) => { if (t.id !== id) return t; hit = { ...t, ...patch }; return hit; });
  if (hit) saveTasks(next);
  return hit;
}

export function subscribeTaskList(l: () => void) { listeners.add(l); return () => { listeners.delete(l); }; }

// tasks pushed by other modules (phone callbacks, pipelines, Create menu) count right away
subscribeTasks(() => {
  // with a shared workspace they join the saved list at once, so teammates get them too
  if (session) { const list = loadTasks(); clearExternal(); saveTasks(list); } else listeners.forEach((l) => l());
});
if (typeof window !== 'undefined') window.addEventListener('storage', (e) => {
  if (e.key !== LS || !e.newValue) return;
  cache = read(); remote.forEach((l) => l(loadTasks())); listeners.forEach((l) => l());
});
/** The saved list was replaced by another tab or a teammate. */
export function subscribeRemoteTasks(l: (list: any[]) => void) { remote.add(l); return () => { remote.delete(l); }; }
subscribeWithdrawn(() => listeners.forEach((l) => l()));

/** Test helper. */
export function __resetTaskCacheForTests() { cache = null; }
