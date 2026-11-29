import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { pushEscape, escapeDepth, blockingDepth, useEscape, __resetEscapeForTests } from './useEscape';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
const esc = (init: KeyboardEventInit = {}) => { const e = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true, ...init }); window.dispatchEvent(e); return e; };

describe('shared Escape stack', () => {
  beforeEach(() => __resetEscapeForTests());

  it('closes only the top overlay per press', () => {
    const a = vi.fn(); const b = vi.fn();
    const offA = pushEscape(a); const offB = pushEscape(b);
    esc();
    expect(b).toHaveBeenCalledTimes(1); expect(a).not.toHaveBeenCalled();
    offB(); esc();
    expect(a).toHaveBeenCalledTimes(1);
    offA(); expect(escapeDepth()).toBe(0);
  });

  it('non-blocking side panels close on Esc but do not pause shortcuts', () => {
    const peek = vi.fn();
    const off = pushEscape(peek, { blocking: false });
    expect(escapeDepth()).toBe(1);
    expect(blockingDepth()).toBe(0);
    const offModal = pushEscape(() => {});
    expect(blockingDepth()).toBe(1);
    offModal(); esc();
    expect(peek).toHaveBeenCalledTimes(1);
    off();
  });

  it('respects a field that handled Esc itself', () => {
    const a = vi.fn(); const off = pushEscape(a);
    const input = document.createElement('input'); document.body.appendChild(input);
    input.addEventListener('keydown', (e) => e.preventDefault());
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect(a).not.toHaveBeenCalled();
    off(); input.remove();
  });

  it('useEscape registers once and always calls the latest handler', () => {
    const host = document.createElement('div'); document.body.appendChild(host);
    const root = createRoot(host);
    const calls: string[] = [];
    function Overlay({ label }: { label: string }) { useEscape(() => calls.push(label)); return null; }
    act(() => root.render(<Overlay label="first" />));
    expect(escapeDepth()).toBe(1);
    act(() => root.render(<Overlay label="second" />)); // re-render with a new inline handler
    expect(escapeDepth()).toBe(1);                       // not re-registered
    esc();
    expect(calls).toEqual(['second']);
    act(() => root.unmount());
    expect(escapeDepth()).toBe(0);
    host.remove();
  });

  it('a re-render triggered by another Esc listener does not drop the press', () => {
    // simulate the shell: an earlier window listener that re-renders React on Esc
    const host = document.createElement('div'); document.body.appendChild(host);
    const root = createRoot(host);
    const closed = vi.fn();
    let bump: () => void = () => {};
    function Shell() { const [n, setN] = React.useState(0); bump = () => setN(n + 1); return <Drawer key="d" n={n} />; }
    function Drawer({ n }: { n: number }) { useEscape(() => closed(n)); return null; }
    act(() => root.render(<Shell />));
    const shellListener = (e: KeyboardEvent) => { if (e.key === 'Escape') act(() => bump()); };
    window.addEventListener('keydown', shellListener, { capture: true });
    act(() => { esc(); });
    expect(closed).toHaveBeenCalledTimes(1);
    window.removeEventListener('keydown', shellListener, { capture: true });
    act(() => root.unmount()); host.remove();
  });
});
