/* Global keyboard shortcuts — a small, pure engine (unit-tested) plus the
   catalogue the "?" help overlay renders.

     ⌘K / Ctrl+K   command palette (works even while typing)
     /             search (this page's search box, else global search)
     C             create
     G then D/P/T/E/M/I   go to Dashboard / Pipelines / Tasks / E-sign / Messages / Insights
     ?             keyboard shortcuts + help for this page
     Esc           close the top overlay (handled by shell/useEscape)

   Single-key shortcuts never fire while the user is typing in a field. */

export type ShortcutAction =
  | { kind: 'palette' }
  | { kind: 'search' }
  | { kind: 'create' }
  | { kind: 'help' }
  | { kind: 'go'; page: string };

export interface KeyLike { key: string; metaKey?: boolean; ctrlKey?: boolean; altKey?: boolean; shiftKey?: boolean; target?: EventTarget | null }

/** G-sequence targets. `page` is the app page key used by go(). */
export const GO_KEYS: Record<string, { page: string; label: string }> = {
  d: { page: 'dashboard', label: 'Dashboard' },
  p: { page: 'pipelines', label: 'Pipelines' },
  t: { page: 'tasks', label: 'Tasks' },
  e: { page: 'docusign', label: 'e-Signature' },
  m: { page: 'messages', label: 'Messages' },
  i: { page: 'insights', label: 'Insights' },
};

export const SEQUENCE_TIMEOUT_MS = 1200;

const TEXT_INPUT_TYPES = new Set(['text', 'search', 'email', 'number', 'password', 'tel', 'url', 'date', 'datetime-local', 'month', 'time', 'week', '']);

/** True when keystrokes should go to a field rather than to shortcuts. */
export function isTypingTarget(t: EventTarget | null | undefined): boolean {
  const el = t as HTMLElement | null;
  if (!el || typeof el !== 'object' || !('tagName' in el)) return false;
  const tag = String(el.tagName || '').toUpperCase();
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag === 'INPUT') return TEXT_INPUT_TYPES.has(String((el as HTMLInputElement).type || '').toLowerCase());
  if ((el as any).isContentEditable) return true;
  const ce = el.getAttribute?.('contenteditable');
  if (ce != null && ce !== 'false') return true;
  return el.getAttribute?.('role') === 'textbox';
}

/** Stateful matcher for single keys and the "G then X" sequence. */
export class ShortcutEngine {
  private pendingAt: number | null = null;
  constructor(private timeout = SEQUENCE_TIMEOUT_MS) {}

  /** True while waiting for the second key of a G-sequence. */
  get pending() { return this.pendingAt != null; }

  reset() { this.pendingAt = null; }

  feed(e: KeyLike, now = Date.now()): ShortcutAction | null {
    const mod = !!(e.metaKey || e.ctrlKey);
    const key = (e.key || '').length === 1 ? e.key.toLowerCase() : e.key;
    if (mod && !e.altKey && key === 'k') { this.reset(); return { kind: 'palette' }; }
    if (isTypingTarget(e.target)) { this.reset(); return null; }
    if (mod || e.altKey) { this.reset(); return null; }
    if (key === 'Shift' || key === 'Control' || key === 'Meta' || key === 'Alt') return null; // modifier alone keeps a pending sequence

    if (this.pendingAt != null) {
      const fresh = now - this.pendingAt <= this.timeout;
      this.pendingAt = null;
      if (fresh && GO_KEYS[key]) return { kind: 'go', page: GO_KEYS[key].page };
      if (!fresh && key === 'g') { this.pendingAt = now; return null; }
      if (fresh) return null; // "g" followed by something else: swallow nothing, do nothing
    }
    if (key === 'g') { this.pendingAt = now; return null; }
    if (key === '?' || (key === '/' && e.shiftKey)) return { kind: 'help' };
    if (key === '/') return { kind: 'search' };
    if (key === 'c') return { kind: 'create' };
    return null;
  }
}

export const isMac = () => typeof navigator !== 'undefined' && /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent || '');
export const modLabel = () => (isMac() ? '⌘' : 'Ctrl');

export interface ShortcutRow { keys: string[]; label: string; then?: boolean }

/** Rows for the help overlay. `pages` = page keys that exist (Insights is optional). */
export function shortcutCatalogue(pages: string[]): { title: string; rows: ShortcutRow[] }[] {
  const has = (p: string) => pages.includes(p);
  const go = Object.entries(GO_KEYS).filter(([, v]) => has(v.page)).map(([k, v]) => ({ keys: ['G', k.toUpperCase()], label: `Go to ${v.label}`, then: true }));
  return [
    { title: 'Anywhere', rows: [
      { keys: [modLabel(), 'K'], label: 'Command palette — jump, search, run actions' },
      { keys: ['/'], label: 'Search (this page’s search box, or global search)' },
      { keys: ['C'], label: 'Create something new' },
      { keys: ['?'], label: 'Show this help' },
      { keys: ['Esc'], label: 'Close the top window or menu' },
      { keys: [modLabel(), 'Z'], label: 'Undo the last action (while its Undo bar shows)' },
    ] },
    { title: 'Go to', rows: go },
  ];
}
