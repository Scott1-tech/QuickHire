import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import { showUndo, showSnack, runUndo, dismissSnack, currentSnack, subscribeSnack, __resetUndoForTests, UNDO_TTL } from './undo';

describe('shared undo snackbar', () => {
  beforeEach(() => { vi.useFakeTimers(); __resetUndoForTests(); });
  afterEach(() => { vi.useRealTimers(); });

  it('shows a message with an undo action', () => {
    const fn = vi.fn();
    const id = showUndo('Task deleted', fn);
    expect(currentSnack()).toMatchObject({ id, message: 'Task deleted', undoLabel: 'Undo' });
    expect(fn).not.toHaveBeenCalled();
  });

  it('runs undo exactly once and confirms', () => {
    const fn = vi.fn();
    const id = showUndo('Task deleted', fn);
    expect(runUndo(id)).toBe(true);
    expect(fn).toHaveBeenCalledTimes(1);
    expect(runUndo(id)).toBe(false);
    expect(fn).toHaveBeenCalledTimes(1);
    expect(currentSnack()?.message).toBe('Undone');
    expect(currentSnack()?.undo).toBeUndefined();
  });

  it('a newer message replaces the older one (the old action stays done)', () => {
    const first = vi.fn(); const second = vi.fn();
    const a = showUndo('First', first);
    showUndo('Second', second);
    expect(runUndo(a)).toBe(false);
    expect(first).not.toHaveBeenCalled();
    expect(runUndo()).toBe(true);
    expect(second).toHaveBeenCalledTimes(1);
  });

  it('expires after its time-to-live', () => {
    const fn = vi.fn();
    showUndo('Removed', fn);
    vi.advanceTimersByTime(UNDO_TTL + 10);
    expect(currentSnack()).toBeNull();
    expect(runUndo()).toBe(false);
    expect(fn).not.toHaveBeenCalled();
  });

  it('plain snacks have no undo; dismiss clears; listeners are notified', () => {
    const l = vi.fn();
    const off = subscribeSnack(l);
    showSnack('Saved');
    expect(currentSnack()?.undo).toBeUndefined();
    expect(runUndo()).toBe(false);
    dismissSnack();
    expect(currentSnack()).toBeNull();
    expect(l).toHaveBeenCalledTimes(2);
    off();
  });

  it('a throwing undo does not crash the app', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    showUndo('Boom', () => { throw new Error('nope'); });
    expect(runUndo()).toBe(false);
    warn.mockRestore();
  });
});
