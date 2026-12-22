/* Shared Escape-to-close for every overlay in the app.

   Why a stack instead of one listener per overlay:
   - A listener that re-registers on every render (`useEffect(..., [onClose])`
     with an inline onClose) misses the key press whenever another window
     listener re-renders React mid-dispatch: for trusted events the browser
     drains microtasks between listeners, React commits, the effect cleanup
     removes the listener that was about to run, and the new one is not
     invoked for the event already in flight.
   - With several overlays open (a menu inside a task drawer), Esc should close
     only the one on top.

   So there is exactly one window listener, installed once and never removed,
   and a stack of handlers. Each `useEscape` registers once (per `enabled`
   change) and reads the latest handler through a ref. The most recently
   opened overlay is on top. */
import React from 'react';

type Entry = { id: number; run: () => void; blocking: boolean };
const stack: Entry[] = [];
let seq = 0;
let installed = false;

function onKeyDown(e: KeyboardEvent) {
  if (e.key !== 'Escape' && e.key !== 'Esc') return;
  // a field that handles Esc itself (inline editor, autocomplete) wins
  if (e.defaultPrevented) return;
  const top = stack[stack.length - 1];
  if (!top) return;
  top.run();
}

function install() {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  window.addEventListener('keydown', onKeyDown);
}

/** Imperative form (class components): returns an unregister function. */
export function pushEscape(run: () => void, opts: { blocking?: boolean } = {}): () => void {
  install();
  const entry = { id: ++seq, run, blocking: opts.blocking !== false };
  stack.push(entry);
  return () => { const i = stack.indexOf(entry); if (i >= 0) stack.splice(i, 1); };
}

/** Number of overlays currently listening for Escape (0 = nothing open). */
export const escapeDepth = () => stack.length;
/** Overlays that own the keyboard (dialogs, drawers, menus) — global single-key
    shortcuts pause while any is open. Side panels (e.g. a quick peek) don't count. */
export const blockingDepth = () => stack.filter((e) => e.blocking).length;

/** Close-on-Escape for an overlay. Registers once while `enabled`; always calls
    the latest `handler`. Overlays opened later sit on top and close first.
    `blocking: false` for non-modal side panels that shouldn't pause shortcuts. */
export function useEscape(handler?: (() => void) | null, enabled = true, opts: { blocking?: boolean } = {}) {
  const ref = React.useRef(handler);
  ref.current = handler;
  const blocking = opts.blocking !== false;
  React.useEffect(() => {
    if (!enabled) return;
    return pushEscape(() => ref.current?.(), { blocking });
  }, [enabled, blocking]);
}

/** Wrap an overlay rendered by a class component so Esc closes it. */
export function EscapeLayer({ onEscape, children }: { onEscape: () => void; children?: React.ReactNode }) {
  useEscape(onEscape);
  return <>{children}</>;
}

/** Test helper: reset module state between unit tests. */
export function __resetEscapeForTests() { stack.length = 0; }
