import { describe, expect, it } from 'vitest';
import { axisTop, bestToCall, duration, employees, kpis, median } from './model';

const now = +new Date(2026, 5, 15, 12);
const ago = (d: number, h = 0) => new Date(now - d * 864e5 - h * 36e5).toISOString();
const lead = (id: string, created: string, x: any = {}) => ({ id, createdAt: created, source: 'meta', ownerId: 'NP', stageName: 'New Lead', phone: '', activities: [], ...x });
const hired = (at: string) => ({ stageName: 'Hired', stageSince: at, activities: [{ type: 'stage', title: 'Moved: New Lead → Hired', at }] });
const call = (leadId: string, startedAt: string, direction = 'outbound'): any => ({ id: startedAt, leadId, startedAt, direction, number: '' });

describe('kpis', () => {
  it('compares with the period before and keeps the two apart', () => {
    const k = kpis([lead('a', ago(1)), lead('b', ago(2), hired(ago(1))), lead('c', ago(9)), lead('d', ago(10), hired(ago(3)))], [], 7, now);
    expect(k.leads).toEqual({ value: 2, before: 2 });
    expect(k.hires).toEqual({ value: 2, before: 0 });
    expect(k.hireRate).toEqual({ value: 50, before: 0 }); // d was not hired yet by the end of its own period
    expect(k.daysToHire.value).toBe(4);
  });

  it('counts a lead moved back out of Hired as not hired', () => {
    expect(kpis([lead('a', ago(2), { ...hired(ago(1)), stageName: 'New Lead' })], [], 7, now).hires.value).toBe(0);
  });

  it('times first contact from logged messages and calls, ignoring incoming ones', () => {
    const texted = lead('a', ago(3), { activities: [{ type: 'comm', direction: 'outbound', at: ago(3, -5) }] });
    const k = kpis([texted, lead('b', ago(2)), lead('c', ago(2))], [call('a', ago(3, -2)), call('b', ago(2, -4)), call('c', ago(1), 'inbound')], 7, now);
    expect(k.firstContactHours.value).toBeCloseTo(3); expect(k.contacted).toBe(2);
    expect(k.calls.value).toBe(2);
  });

  it('does not compare calls beyond the history we have', () => {
    expect(kpis([], [], 7, now).calls.before).toBe(0);
    expect(kpis([], [], 30, now).calls.before).toBeNull();
  });

  it('puts every lead of the period in exactly one bar', () => {
    const leads = Array.from({ length: 90 }, (_, i) => lead(String(i), ago(i)));
    [7, 30, 90].forEach((d) => { const k = kpis(leads, [], d, now); expect(k.buckets.reduce((s, b) => s + b.leads, 0)).toBe(d); expect(k.leads.value).toBe(d); });
    expect(kpis(leads, [], 90, now).buckets).toHaveLength(13);
  });

  it('has no made-up values when there is no data', () => {
    const k = kpis([], [], 30, now);
    expect([k.hireRate.value, k.daysToHire.value, k.firstContactHours.value]).toEqual([null, null, null]);
  });
});

describe('employees and lead quality', () => {
  const good = { licenseType: 'Class A', experienceYears: 5, phone: '+1 512-555-0101' };
  const leads = [lead('a', ago(2), { ...good, ...hired(ago(1)) }), lead('b', ago(3), { ownerId: 'DR', phone: '+1 512-555-0102' }), lead('c', ago(4), good), lead('d', ago(5), { ...good, consent: { doNotContact: true } })];

  it('gives each employee their own leads, calls and hires', () => {
    const [np, dr, sp] = employees(['SP', 'DR', 'NP'], leads, [{ ...call('', ago(1)), number: '5125550102' }, call('a', ago(1, 2)), { ...call('', ago(1)), number: '5125559999' }], 7, now);
    expect([np.key, np.leads, np.high, np.hires, np.calls]).toEqual(['NP', 3, 2, 1, 1]);
    expect([dr.key, dr.leads, dr.contacted, dr.calls, dr.hires]).toEqual(['DR', 1, 1, 1, 0]);
    expect([sp.key, sp.leads, sp.hireRate]).toEqual(['SP', 0, null]);
  });

  it('puts every lead in one quality group', () => {
    const q = kpis(leads, [], 7, now).quality;
    expect(q.map((x) => x.leads)).toEqual([2, 0, 1, 1]);
  });

  it('lists only good leads nobody has contacted', () => {
    expect(bestToCall(leads, []).map((l) => l.id)).toEqual(['c']);
    expect(bestToCall(leads, [call('c', ago(1))])).toEqual([]);
  });
});

it('formats', () => {
  expect([median([]), median([3, 1, 2]), median([1, 2])]).toEqual([null, 2, 1.5]);
  expect([duration(0.5), duration(3.25), duration(72)]).toEqual(['30 min', '3.3 hr', '3 days']);
  expect([0, 5, 9, 11, 150].map(axisTop)).toEqual([4, 8, 10, 20, 200]);
});
