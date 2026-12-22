/* App-level Undo snackbar — one calm message at the bottom of the screen,
   styled like the Pipelines snackbar. Destructive or bulk actions call
   `showUndo(message, undoFn)` instead of asking "Are you sure?".

   - A new message replaces the previous one (the previous action stays done).
   - Undo runs at most once, then the bar closes.
   - ⌘Z / Ctrl+Z triggers Undo while the bar is visible (not while typing). */

export type SnackKind = 'success' | 'info' | 'warning' | 'danger';
export interface Snack { id: string; message: string; kind: SnackKind; undo?: () => void; undoLabel: string; at: number; ttl: number }

let current: Snack | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export const UNDO_TTL = 7000;
export const INFO_TTL = 3800;

function schedule(ttl: number) {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => { timer = null; current = null; emit(); }, ttl);
}

/** Show a message with an Undo button. Returns the snack id. */
export function showUndo(message: string, undoFn: () => void, opts: { kind?: SnackKind; undoLabel?: string; ttl?: number } = {}): string {
  const ttl = opts.ttl ?? UNDO_TTL;
  current = { id: Math.random().toString(36).slice(2), message, kind: opts.kind || 'success', undo: undoFn, undoLabel: opts.undoLabel || 'Undo', at: Date.now(), ttl };
  schedule(ttl);
  emit();
  return current.id;
}

/** Show a plain message (no Undo) in the same snackbar. */
export function showSnack(message: string, kind: SnackKind = 'success', ttl = INFO_TTL): string {
  current = { id: Math.random().toString(36).slice(2), message, kind, undoLabel: 'Undo', at: Date.now(), ttl };
  schedule(ttl);
  emit();
  return current.id;
}

/** Run the visible snack's undo (once) and close the bar. Returns true if something was undone. */
export function runUndo(id?: string): boolean {
  const s = current;
  if (!s || !s.undo || (id && s.id !== id)) return false;
  const fn = s.undo;
  current = null;
  if (timer) { clearTimeout(timer); timer = null; }
  emit();
  try { fn(); } catch (err) { console.warn('[undo] failed', err); return false; }
  showSnack('Undone', 'info', 2200);
  return true;
}

export function dismissSnack(id?: string) {
  if (!current || (id && current.id !== id)) return;
  current = null;
  if (timer) { clearTimeout(timer); timer = null; }
  emit();
}

export const currentSnack = () => current;
export function subscribeSnack(l: () => void) { listeners.add(l); return () => { listeners.delete(l); }; }

/** Test helper. */
export function __resetUndoForTests() { current = null; if (timer) clearTimeout(timer); timer = null; listeners.clear(); }
