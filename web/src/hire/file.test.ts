import { describe, expect, it } from 'vitest';
import { driverFile, historyCoverage, nextFor, policyCheck, progress } from './file';
const now = +new Date('2026-12-22T12:00:00Z'); const inDays = (n: number) => new Date(now + n * 864e5).toISOString();
const doc = (name: string, status = 'collected', more = {}) => ({ key: name, name, required: true, status, exp: null, ...more });
const step = (name: string, status = 'not_started', group = 'Risk Screening') => ({ id: 's-' + name, name, status, group, required: true });
describe('driver file', () => {
  it('joins a document and its step into one item', () => {
    const f = driverFile({ documents: [doc('MVR', 'missing')], steps: [step('MVR Check', 'complete'), step('Drug Test')] }, [], now);
    expect(f.map((i) => [i.name, i.group, i.state])).toEqual([['MVR', 'check', 'done'], ['Drug Test', 'check', 'todo']]); expect(progress(f)).toEqual({ have: 1, total: 2 });
  });
  it('watches expiry dates', () => {
    const f = driverFile({ documents: [doc('Medical Card', 'collected', { exp: inDays(-2) }), doc('CDL Front', 'collected', { exp: inDays(12) })] }, [], now);
    expect(f.map((i) => i.state)).toEqual(['problem', 'expiring']); expect(nextFor({ name: 'Ali V' }, f)).toMatchObject({ act: 'request', names: ['Medical Card'], tone: 'danger' });
  });
  it('shows a signature as waiting only when an envelope is really out', () => {
    const d = { name: 'Ali', documents: [doc('Clearinghouse Consent', 'pending')] };
    expect(driverFile(d, [], now)[0].state).toBe('todo');
    const env = { id: 'e1', status: 'viewed', documents: [{ catalogKey: 'clearinghouse_consent', name: 'x' }] };
    expect(driverFile(d, [env], now)[0]).toMatchObject({ state: 'waiting', envelopeId: 'e1' }); expect(nextFor(d, driverFile(d, [env], now)).act).toBe('remind');
    expect(driverFile(d, [{ ...env, status: 'voided' }], now)[0].state).toBe('todo');
  });
  it('goes papers, consents, checks, offer, then the next stage', () => {
    const d: any = { name: 'Ali', documents: [doc('CDL Front', 'missing'), doc('Drug Test Consent', 'missing'), doc('Offer Letter', 'missing')], steps: [step('Drug Test')] };
    const seen = []; for (const fix of [() => { d.documents[0].status = 'collected'; }, () => { d.documents[1].status = 'collected'; }, () => { d.steps[0].status = 'complete'; }, () => { d.documents[2].status = 'collected'; }, () => {}]) { const n = nextFor(d, driverFile(d, [], now)); seen.push(n.act + ':' + n.names.join()); fix(); }
    expect(seen).toEqual(['request:CDL Front', 'sign:Drug Test Consent', 'check:Drug Test', 'sign:Offer Letter', 'move:']);
  });
  it('never calls an unknown record clean', () => {
    const pol = { minExperienceYears: 1, maxMovingViolations: 2, maxAccidents: 1, maxDUI: 0 }; const d: any = { experienceYears: null, mvr: { violations: 0, accidents: 0, dui: 0 }, documents: [doc('MVR', 'missing')] };
    expect(policyCheck(d, driverFile(d, [], now), pol).map((r) => r.ok)).toEqual([null, null, null, null]);
    d.experienceYears = 0; d.documents[0].status = 'collected'; d.mvr.dui = 1; expect(policyCheck(d, driverFile(d, [], now), pol).map((r) => r.ok)).toEqual([false, true, true, false]);
  });
  it('adds up work history without counting overlaps twice', () => {
    expect(historyCoverage([{ startDate: inDays(-365), endDate: '' }, { startDate: inDays(-300), endDate: inDays(-100) }], now)).toEqual({ months: 12, full: false });
    expect(historyCoverage([{ startDate: '2020-01-01', endDate: '' }], now).full).toBe(true);
  });
});
