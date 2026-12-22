import { describe, it, expect } from 'vitest';
import { goodLeadsWaiting, highQualityRate, pacing, rootCause, explain, phoneProblem, callScore, connectRate, sourceTable, dataQuality, scorecards, leaderboard, scorecardsCsv, fmtValue } from './metrics';
import { exampleFacts } from './example';
import { ds, lead, leadF, callF, NOW, DAY, HOUR } from './testkit';
import type { Facts, HireFact } from './types';
import { startOfMonth, prevMonthStart, daysInMonth } from './util';

const hire = (at: number, o: Partial<HireFact> = {}): HireFact => ({ id: 'h' + at + (o.source || ''), name: 'H', at, recruiterId: 'NP', source: 'referral', carrier: 'GRAND ONE LLC', position: 'Company Driver', state: 'TX', daysToHire: 10, example: false, ...o });
const facts = (o: Partial<Facts>): Facts => ({ leads: [], hires: [], offers: [], calls: [], sms: [], notes: [], tasks: [], ...o });
const m0 = startOfMonth(NOW), m1 = prevMonthStart(NOW);

describe('goal pacing', () => {
  it('projects month-end from the pace so far and finds the gap', () => {
    const f = facts({ hires: [1, 5, 9, 14, 20, 24].map((d) => hire(m0 + d * DAY)) });
    const p = pacing(f, NOW, 12);
    const elapsed = (NOW - m0) / DAY;
    expect(p.count).toBe(6);
    expect(p.projected).toBe(Math.round((6 / elapsed) * daysInMonth(NOW)));
    expect(p.gap).toBe(12 - p.projected);
    expect(p.status).toBe('behind');
    expect(p.daily).toHaveLength(daysInMonth(NOW));
    expect(p.daily[Math.floor(elapsed)].actual).toBe(6);
  });
  it('is on track when the count meets the expected pace', () => {
    const f = facts({ hires: Array.from({ length: 12 }, (_, i) => hire(m0 + (i * 2 + 1) * HOUR)) });
    expect(pacing(f, NOW, 12).status).toBe('on_track');
  });
  it('compares with the same point last month and names the biggest factor', () => {
    const f = facts({
      hires: [
        ...[1, 3, 5, 7, 9].map((d) => hire(m1 + d * DAY, { source: 'ad' })), hire(m1 + 2 * DAY), // last month: 5 ad + 1 referral
        hire(m0 + 2 * DAY, { source: 'ad' }), hire(m0 + 4 * DAY), // this month: 1 ad + 1 referral
      ],
    });
    const p = pacing(f, NOW, 12);
    expect(p.prevSameDay).toBe(6);
    expect(p.factor).toMatchObject({ dim: 'source', key: 'ad', cur: 1, prev: 5, contribution: -4 });
  });
});

describe('root-cause breakdown', () => {
  it('count metric: segment changes add up to the total change', () => {
    const f = facts({ hires: [hire(m1 + DAY, { source: 'ad' }), hire(m1 + 2 * DAY, { source: 'ad' }), hire(m1 + 3 * DAY, { source: 'referral' }), hire(m0 + DAY, { source: 'referral' })] });
    const rc = rootCause(f, 'hires', 'source', NOW);
    expect(rc.delta).toBe(-2);
    expect(rc.segments.reduce((s, x) => s + x.contribution, 0)).toBe(-2);
    expect(rc.top?.key).toBe('ad');
    expect(rc.topShare).toBe(1);
  });
  it('rate metric: contributions add up to the rate change and the worst segment is highlighted', () => {
    const mk = (n: number, q: number, src: string, at: number) => Array.from({ length: n }, (_, i) => leadF({ createdAt: at, source: src, qualified: i < q }));
    const f = facts({ leads: [...mk(20, 10, 'ad', NOW - 20 * DAY), ...mk(20, 8, 'referral', NOW - 20 * DAY), ...mk(20, 2, 'ad', NOW - 3 * DAY), ...mk(20, 8, 'referral', NOW - 3 * DAY)] });
    const rc = rootCause(f, 'qualified', 'source', NOW);
    expect(rc.cur.v).toBeCloseTo(0.25); expect(rc.prev.v).toBeCloseTo(0.45);
    expect(rc.segments.reduce((s, x) => s + x.contribution, 0)).toBeCloseTo(rc.delta as number);
    expect(rc.top?.key).toBe('ad');
    expect(explain(f, 'qualified', NOW).top?.key).toBe('ad');
  });
  it('does not blame a segment that is simply most of the volume', () => {
    // 11 of 12 hires were Company Drivers last month; the drop is really Ad campaign (5 → 1)
    const prev = [...Array.from({ length: 5 }, (_, i) => hire(m1 + (i + 1) * DAY, { source: 'ad' })), ...Array.from({ length: 6 }, (_, i) => hire(m1 + (i + 1) * DAY + HOUR, { source: ['referral', 'website', 'anna'][i % 3] })), hire(m1 + 3 * DAY, { source: 'referral', position: 'Owner Operator' })];
    const cur = [hire(m0 + DAY, { source: 'ad' }), ...Array.from({ length: 5 }, (_, i) => hire(m0 + (i + 2) * DAY, { source: ['referral', 'website', 'anna'][i % 3] })), hire(m0 + 3 * DAY, { source: 'website', position: 'Owner Operator' })];
    const f = facts({ hires: [...prev, ...cur] });
    const byPos = rootCause(f, 'hires', 'position', NOW);
    expect(byPos.segments.find((s) => s.key === 'Company Driver')!.contribution).toBe(-5); // most of the change in raw terms…
    const best = explain(f, 'hires', NOW);
    expect(best.dim).toBe('source'); expect(best.top?.key).toBe('ad'); // …but the disproportionate drop is Ad campaign
    expect(pacing(f, NOW, 12).factor?.key).toBe('ad');
  });
  it('connect rate by recruiter', () => {
    const f = facts({ calls: [...Array.from({ length: 10 }, (_, i) => callF({ at: NOW - 10 * DAY, recruiterId: 'DR', outcome: i < 5 ? 'connected' : 'no_answer' })), ...Array.from({ length: 10 }, (_, i) => callF({ at: NOW - DAY, recruiterId: 'DR', outcome: i < 1 ? 'connected' : 'no_answer' })), ...Array.from({ length: 10 }, (_, i) => callF({ at: NOW - 10 * DAY, recruiterId: 'NP', outcome: i < 3 ? 'connected' : 'no_answer' })), ...Array.from({ length: 10 }, (_, i) => callF({ at: NOW - DAY, recruiterId: 'NP', outcome: i < 3 ? 'connected' : 'no_answer' }))] });
    const rc = rootCause(f, 'connect', 'recruiterId', NOW);
    expect(rc.top?.label).toBe('Dana Reed');
    expect(connectRate(f.calls, [NOW - 7 * DAY, NOW], (c) => c.recruiterId === 'DR').v).toBeCloseTo(0.1);
  });
});

describe('helpers', () => {
  it('phoneProblem checks US number structure', () => {
    expect(phoneProblem('+1 469-555-0188')).toBeNull();
    expect(phoneProblem('(469) 555-0188')).toBeNull();
    expect(phoneProblem('')).toBe('No phone number');
    expect(phoneProblem('+1 214-555-01')).toMatch(/Incomplete/);
    expect(phoneProblem('(555) 010-0101')).toMatch(/Exchange 010/);
    expect(phoneProblem('(155) 210-0101')).toMatch(/Area code/);
    expect(phoneProblem('(214) 000-0000')).toBeTruthy();
  });
  it('callScore rewards CDL/experience, pay and a next step', () => {
    expect(callScore('Confirmed CDL-A, 5 years. Explained $0.62/mi pay. Follow up tomorrow.')).toBe(100);
    expect(callScore('Asked about pay')).toBe(33);
    expect(callScore('ok')).toBe(0);
  });
  it('source table: cost per hire from spend ÷ hires, example spend labelled', () => {
    const f = facts({ leads: [leadF({ source: 'ad', createdAt: NOW - DAY })], hires: [hire(NOW - 2 * DAY, { source: 'ad' }), hire(NOW - 3 * DAY, { source: 'ad' })] });
    const ad = sourceTable(f, NOW, { ad: 3000 }).find((r) => r.key === 'ad')!;
    expect(ad.costPerHire).toBe(1500); expect(ad.spendExample).toBe(false);
    expect(sourceTable(f, NOW, {}).find((r) => r.key === 'ad')!.spendExample).toBe(true);
  });
  it('data quality counts filled key fields', () => {
    const q = dataQuality({ leads: [lead(), lead({ email: '' })], drivers: [] });
    expect(q.total).toBe(10); expect(q.filled).toBe(9); expect(q.gaps[0].missing).toEqual(['email']);
  });
  it('fmtValue formats each metric kind', () => {
    expect(fmtValue(0.384, 'pct')).toBe('38%'); expect(fmtValue(95, 'min')).toBe('1.6h'); expect(fmtValue(4.25, 'num')).toBe('4.3'); expect(fmtValue(null, 'int')).toBe('—');
  });
});

describe('team scorecards', () => {
  it('builds five layers per recruiter compared with their previous period, a transparent leaderboard and CSV', () => {
    const d = ds({}, { exampleHistory: true });
    const cards = scorecards(d, NOW, 7);
    expect(cards.map((c) => c.id)).toEqual(['NP', 'DR', 'SP']);
    cards.forEach((c) => expect(c.layers.map((l) => l.key)).toEqual(['activity', 'speed', 'quality', 'outcomes', 'hygiene']));
    const sp = cards.find((c) => c.id === 'SP')!;
    const calls = sp.layers[0].metrics.find((m) => m.key === 'callsPerDay')!;
    expect(calls.ex).toBe(true); expect(calls.value!).toBeLessThan(calls.prev!);
    expect(sp.flags.some((f) => f.tone === 'coach' && /Call volume/.test(f.text))).toBe(true);
    const lb = leaderboard(cards);
    for (let i = 1; i < lb.length; i++) expect(lb[i - 1].rank.hires).toBeGreaterThanOrEqual(lb[i].rank.hires);
    const csv = scorecardsCsv(cards, 7);
    expect(csv[0]).toEqual(['Recruiter', 'Layer', 'Metric', 'Last 7 days', 'Previous 7 days', 'Includes example data']);
    expect(csv.length).toBe(1 + cards.reduce((n, c) => n + c.layers.reduce((k, l) => k + l.metrics.length, 0), 0));
  });
});

describe('example history', () => {
  it('is deterministic, flagged and never inside the last 24 hours', () => {
    const a = exampleFacts(NOW), b = exampleFacts(NOW);
    expect(a.calls.length).toBe(b.calls.length); expect(a.leads.map((l) => l.id)).toEqual(b.leads.map((l) => l.id));
    const all = [...a.leads.map((x) => x.createdAt), ...a.hires.map((x) => x.at), ...a.calls.map((x) => x.at), ...a.sms.map((x) => x.at)];
    expect(all.every((t) => t <= NOW - DAY)).toBe(true);
    expect([...a.leads, ...a.hires, ...a.calls, ...a.sms].every((x) => x.example)).toBe(true);
  });
});

describe('lead quality', () => {
  const rated = [leadF({ id: 'a', quality: 'High quality', firstContactMin: null, createdAt: NOW - HOUR }), leadF({ id: 'b', quality: 'High quality', firstContactMin: null, createdAt: NOW - DAY }),
    leadF({ id: 'c', quality: 'High quality', firstContactMin: 5 }), leadF({ id: 'd', quality: 'Low quality' }), leadF({ id: 'e', quality: 'Not enough info' }), leadF({ id: 'f' })];
  it('leaves out leads we know too little about', () => { expect(highQualityRate(rated)).toMatchObject({ v: 0.75, n: 4 }); });
  it('lists good leads nobody has contacted, longest wait first', () => { expect(goodLeadsWaiting(facts({ leads: rated })).map((l) => l.id)).toEqual(['b', 'a']); });
});
