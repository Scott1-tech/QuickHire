import { describe, expect, it } from 'vitest';
import { NO_FILTER, STAGE_COLORS, bucketOf, compareBy, dayKey, daysUntil, localDay, matches, monthGrid, textOn } from './boardModel';

const now = new Date(2026, 0, 14, 15, 0);
const lead = (p: any = {}) => ({ name: 'Ann Lee', phone: '+1 (214) 555-0101', email: 'a@x.com', location: '', stageName: 'New Lead', ownerId: 'NP', source: 'meta', scoreLabel: 'Medium quality', score: 70, ...p });
const due = (d: string | null, status = 'open') => lead({ nextAction: { title: 'Call', due: d, status } });

describe('due dates', () => {
  it('reads a plain date as that day here, not UTC midnight', () => {
    expect(dayKey(localDay('2026-01-14'))).toBe('2026-01-14');
    expect(daysUntil('2026-01-14', now)).toBe(0);
    expect(daysUntil('2026-04-14', now)).toBe(90); // across a clock change
  });
  it('sorts leads into activity buckets', () => {
    const b = (d: string | null, s?: string) => bucketOf(due(d, s), now);
    expect([b('2026-01-13'), b('2026-01-14'), b('2026-01-15'), b('2026-01-21'), b('2026-01-22'), b(null), b('2026-01-13', 'done')]).toEqual(['overdue', 'today', 'tomorrow', 'week', 'later', 'nodate', 'none']);
  });
});

describe('filter', () => {
  const m = (l: any, f: any = {}) => matches(l, { ...NO_FILTER, ...f }, 'NP');
  it('separates open and closed leads', () => {
    const hired = lead({ stageName: 'Hired' }); const archived = lead({ archived: true });
    expect([m(lead()), m(hired), m(archived)]).toEqual([true, false, false]);
    expect([m(lead(), { preset: 'closed' }), m(hired, { preset: 'closed' }), m(archived, { preset: 'closed' })]).toEqual([false, true, true]);
    expect(m(lead({ ownerId: 'DR' }), { preset: 'mine' })).toBe(false);
  });
  it('finds a phone number however it is typed', () => {
    expect(m(lead(), { q: '214-555' })).toBe(true);
    expect(m(lead(), { q: '2145550101' })).toBe(true);
    expect(m(lead(), { q: 'bob 214' })).toBe(false);
  });
});

it('sorts leads without a due date last', () => {
  const s = [due(null), due('2026-02-01'), due('2026-01-01')].sort(compareBy({ key: 'activity', dir: 1 }));
  expect(s.map((l) => l.nextAction.due)).toEqual(['2026-01-01', '2026-02-01', null]);
});
it('covers the month in whole weeks', () => {
  const g = monthGrid(now); expect([g.length, g[0].getDay(), g.some((d) => dayKey(d) === '2026-01-31')]).toEqual([42, 0, true]);
});
it('picks readable text for every stage colour', () => {
  expect(STAGE_COLORS.map(textOn).every((c) => c === '#1D1D1F')).toBe(true);
  expect(textOn('#1E3A5F')).toBe('#FFFFFF');
});
