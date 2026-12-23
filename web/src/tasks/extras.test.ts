import { describe, expect, it } from 'vitest';
import { blockers, circular, fmtTime, freedBy, nextDue, parseTime, withRepeats, workload } from './extras';

const day = (s: string) => new Date(s + 'T10:00:00');
const task = (id: string, p: any = {}) => ({ id, title: id, status: 'todo', due: null, assignee: 'NP', checklist: [], subtasks: [], comments: [], attachments: [], activity: [], ...p });
const weekly = { every: 1, unit: 'week' as const, from: 'due' as const };

describe('repeating tasks', () => {
  it('keeps the weekday and skips missed rounds', () => {
    expect(nextDue(weekly, '2026-12-21', day('2026-12-21'))).toBe('2026-12-28');
    expect(nextDue(weekly, '2026-12-01', day('2026-12-23'))).toBe('2026-12-29');
    expect(nextDue({ ...weekly, from: 'done' }, '2026-12-01', day('2026-12-23'))).toBe('2026-12-30');
  });
  it('handles the end of the month', () => {
    const m = { every: 1, unit: 'month' as const, from: 'due' as const };
    expect(nextDue(m, '2027-01-31', day('2027-01-31'))).toBe('2027-02-28');
    expect(nextDue(m, '2027-01-31', day('2027-03-01'))).toBe('2027-03-31');
  });
  it('creates the next one once, and takes it back when reopened', () => {
    const done = task('a', { status: 'complete', repeat: weekly, due: '2026-12-21', checklist: [{ id: 'c', done: true }] });
    const one = withRepeats([done], day('2026-12-21'));
    expect(one.map((t) => [t.id, t.status, t.due])).toEqual([['a_r1', 'todo', '2026-12-28'], ['a', 'complete', '2026-12-21']]);
    expect(one[0].checklist[0].done).toBe(false);
    expect(withRepeats(one, day('2026-12-21'))).toBe(one);
    expect(withRepeats(one.map((t) => (t.id === 'a' ? { ...t, status: 'todo' } : t))).map((t) => t.id)).toEqual(['a']);
    const started = one.map((t) => (t.id === 'a' ? { ...t, status: 'todo' } : { ...t, comments: [{}] }));
    expect(withRepeats(started)).toHaveLength(2);
  });
});
it('knows what waits for what', () => {
  const a = task('a'), b = task('b', { waitsFor: ['a'] }), c = task('c', { waitsFor: ['a', 'b'] }); const all = [a, b, c];
  expect(blockers(c, all).map((t: any) => t.id)).toEqual(['a', 'b']);
  expect(freedBy(a, all).map((t) => t.id)).toEqual(['b']);
  expect(circular(a, 'c', all)).toBe(true); expect(circular(c, 'a', all)).toBe(false);
});
it('reads and writes time', () => {
  expect(['1h 30m', '90', '1.5h', '45 min', '', 'soon'].map(parseTime)).toEqual([90, 90, 90, 45, 0, null]);
  expect([0, 45, 60, 95].map(fmtTime)).toEqual(['0m', '45m', '1h', '1h 35m']);
});
it('adds up work per person', () => {
  const list = [task('a', { due: '2026-12-20', estimate: 60, tracked: [{ min: 20 }] }), task('b', { due: '2026-12-26' }), task('c', { due: '2027-02-01', estimate: 500 }), task('d', { status: 'complete', due: '2026-12-22', estimate: 60 })];
  expect(workload(list, [{ initials: 'NP', name: 'Nina' }], day('2026-12-23'))[0]).toMatchObject({ open: 3, overdue: 1, week: 2, minutes: 40, unsized: 1 });
});
