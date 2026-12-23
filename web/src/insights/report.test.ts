import { expect, it } from 'vitest';
import { buildReport, minutes, rangeOf } from './report';
import { DAY } from './util';

const now = +new Date('2026-12-23T12:00:00');
const lead = (id: string, ago: number, p: any = {}) => ({ id, name: id, createdAt: now - ago * DAY, source: 'ad', ownerId: 'NP', reached: false, qualified: false, firstContactMin: null, example: false, ...p });
const hire = (id: string, ago: number, p: any = {}) => ({ id, name: id, recordId: id, at: now - ago * DAY, source: 'ad', recruiterId: 'NP', daysToHire: 10, example: false, ...p });
const facts: any = { leads: [lead('a', 2, { reached: true, firstContactMin: 5 }), lead('b', 3, { source: 'referral', ownerId: 'DR' }), lead('old', 40), lead('fake', 1, { example: true })], hires: [hire('h1', 5), hire('h2', 6, { daysToHire: 20 }), hire('h0', 45), hire('fake', 1, { example: true })] };
const month = { from: now - 30 * DAY, to: now + 1 };

it('counts real people only, with the period before', () => {
  const r = buildReport(facts, [], month);
  expect(r.steps.map((s) => [s.key, s.people.map((p) => p.id), s.prev])).toEqual([['leads', ['a', 'b'], 1], ['reached', ['a'], 0], ['qualified', [], 0], ['applied', [], 0], ['hired', ['h1', 'h2'], 1]]);
  expect([r.daysToHire.v, r.firstContact.v]).toEqual([15, 5]);
  expect(r.weeks.reduce((n, w) => n + w.people.length, 0)).toBe(2);
});
it('filters by source and recruiter', () => {
  expect(buildReport(facts, [], month, { source: 'referral' }).steps[0].people.map((p) => p.id)).toEqual(['b']);
  expect(buildReport(facts, [], month, { recruiter: 'DR' }).steps[4].people).toEqual([]);
});
it('shows cost per hire only from spend someone entered', () => {
  expect(buildReport(facts, [], month).costPerHire).toBeNull();
  const r = buildReport(facts, [], month, {}, { ad: 600 });
  expect(Math.round(r.costPerHire!)).toBe(300); expect(r.missingSpend).toEqual(['Referral']);
});
it('includes the whole last day of chosen dates', () => {
  const r = rangeOf('own', { from: '2026-12-01', to: '2026-12-02' }, now);
  expect([new Date(r.from).getDate(), new Date(r.to).getDate()]).toEqual([1, 3]); expect(rangeOf('last', { from: '', to: '' }, now).to).toBe(+new Date(2026, 11, 1));
});
it('writes waiting time in words', () => expect([5, 90, 2880, null].map(minutes)).toEqual(['5 min', '1.5 hours', '2 days', '—']));
