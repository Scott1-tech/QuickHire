import { describe, it, expect } from 'vitest';
import { ShortcutEngine, isTypingTarget, shortcutCatalogue, SEQUENCE_TIMEOUT_MS } from './shortcuts';

const key = (k: string, extra: any = {}) => ({ key: k, ...extra });

describe('ShortcutEngine', () => {
  it('maps single keys', () => {
    const e = new ShortcutEngine();
    expect(e.feed(key('?', { shiftKey: true }))).toEqual({ kind: 'help' });
    expect(e.feed(key('/'))).toEqual({ kind: 'search' });
    expect(e.feed(key('c'))).toEqual({ kind: 'create' });
    expect(e.feed(key('C', { shiftKey: true }))).toEqual({ kind: 'create' });
    expect(e.feed(key('x'))).toBeNull();
  });

  it('⌘K / Ctrl+K opens the palette — even while typing', () => {
    const e = new ShortcutEngine();
    const input = document.createElement('input');
    expect(e.feed(key('k', { metaKey: true }))).toEqual({ kind: 'palette' });
    expect(e.feed(key('K', { ctrlKey: true, target: input }))).toEqual({ kind: 'palette' });
  });

  it('handles the G-then-X sequence', () => {
    const e = new ShortcutEngine();
    expect(e.feed(key('g'), 0)).toBeNull();
    expect(e.pending).toBe(true);
    expect(e.feed(key('p'), 300)).toEqual({ kind: 'go', page: 'pipelines' });
    expect(e.pending).toBe(false);
    for (const [k, page] of [['d', 'dashboard'], ['t', 'tasks'], ['e', 'docusign'], ['m', 'messages'], ['i', 'insights']]) {
      e.feed(key('g'), 1000); expect(e.feed(key(k), 1100)).toEqual({ kind: 'go', page });
    }
  });

  it('a G sequence times out', () => {
    const e = new ShortcutEngine();
    e.feed(key('g'), 0);
    expect(e.feed(key('p'), SEQUENCE_TIMEOUT_MS + 50)).toBeNull();
    // and after a stale "g", a fresh key works normally again
    expect(e.feed(key('c'), SEQUENCE_TIMEOUT_MS + 100)).toEqual({ kind: 'create' });
  });

  it('G followed by an unknown key does nothing and resets', () => {
    const e = new ShortcutEngine();
    e.feed(key('g'), 0);
    expect(e.feed(key('z'), 10)).toBeNull();
    expect(e.pending).toBe(false);
    expect(e.feed(key('c'), 20)).toEqual({ kind: 'create' });
  });

  it('a lone modifier keeps a pending sequence (Shift between keys)', () => {
    const e = new ShortcutEngine();
    e.feed(key('g'), 0);
    expect(e.feed(key('Shift'), 5)).toBeNull();
    expect(e.feed(key('P', { shiftKey: true }), 10)).toEqual({ kind: 'go', page: 'pipelines' });
  });

  it('never fires single-key shortcuts while typing', () => {
    const e = new ShortcutEngine();
    for (const el of [document.createElement('input'), document.createElement('textarea'), document.createElement('select')]) {
      expect(e.feed(key('c', { target: el }))).toBeNull();
      expect(e.feed(key('g', { target: el }))).toBeNull();
      expect(e.feed(key('/', { target: el }))).toBeNull();
    }
    const div = document.createElement('div'); div.setAttribute('contenteditable', 'true');
    expect(e.feed(key('?', { target: div }))).toBeNull();
  });

  it('ignores keys with Ctrl/⌘/Alt (except ⌘K)', () => {
    const e = new ShortcutEngine();
    expect(e.feed(key('c', { metaKey: true }))).toBeNull();
    expect(e.feed(key('g', { altKey: true }))).toBeNull();
    expect(e.pending).toBe(false);
  });
});

describe('isTypingTarget', () => {
  it('treats text fields as typing but not buttons or checkboxes', () => {
    const text = document.createElement('input'); text.type = 'text';
    const cb = document.createElement('input'); cb.type = 'checkbox';
    expect(isTypingTarget(text)).toBe(true);
    expect(isTypingTarget(cb)).toBe(false);
    expect(isTypingTarget(document.createElement('button'))).toBe(false);
    expect(isTypingTarget(null)).toBe(false);
  });
});

describe('shortcutCatalogue', () => {
  it('lists "Go to Insights" only when that page exists', () => {
    const without = shortcutCatalogue(['dashboard', 'pipelines', 'tasks', 'docusign', 'messages']);
    const go = without.find((g) => g.title === 'Go to')!.rows.map((r) => r.label);
    expect(go).toContain('Go to Pipelines');
    expect(go).not.toContain('Go to Insights');
    const withIns = shortcutCatalogue(['dashboard', 'insights']).find((g) => g.title === 'Go to')!.rows.map((r) => r.label);
    expect(withIns).toEqual(['Go to Dashboard', 'Go to Insights']);
  });
});
