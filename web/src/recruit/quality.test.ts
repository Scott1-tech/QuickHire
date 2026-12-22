import { describe, expect, it } from 'vitest';
import { fromScreening, licenseClass, rateLead } from './quality';

const lead = (p: any = {}) => ({ phone: '+1 512-555-0199', email: '', licenseType: '', experienceYears: null, activities: [], screening: {}, ...p });
const label = (p: any) => rateLead(lead(p)).label;
const tried = (n: number, outcome = 'No answer') => Array.from({ length: n }, () => ({ type: 'comm', direction: 'outbound', outcome }));

describe('lead quality', () => {
  it('tells license classes apart', () => {
    expect(['Class A', 'Class B', 'Class C', 'No CDL', ''].map((licenseType) => licenseClass({ licenseType }))).toEqual(['A', 'B', 'C', 'none', '']);
  });

  it('rates strong, average and weak drivers', () => {
    expect(label({ licenseType: 'Class A', experienceYears: 5 })).toBe('High quality');
    expect(label({ licenseType: 'Class B', experienceYears: 2 })).toBe('Medium quality');
    expect(label({ licenseType: 'Class C', experienceYears: 0 })).toBe('Low quality');
  });

  it('says so when it does not know, instead of guessing', () => {
    const q = rateLead(lead({ licenseType: 'Class A' }));
    expect(q.label).toBe('Not enough info'); expect(q.missing).toContain('experience');
  });

  it('lets a deal-breaker outweigh everything good', () => {
    const good = { licenseType: 'Class A', experienceYears: 9, interest: 'high', availability: 'immediate' };
    expect(label({ ...good, consent: { doNotContact: true } })).toBe('Low quality');
    expect(label({ ...good, phone: '', email: '' })).toBe('Low quality');
    expect(label({ ...good, screening: { cdlValid: false } })).toBe('Low quality');
    expect(label({ ...good, licenseType: 'No CDL' })).toBe('Low quality');
  });

  it('counts unanswered tries, but not calls that connected', () => {
    const has = (activities: any[]) => rateLead(lead({ activities })).reasons.some((r) => /No answer/.test(r.text));
    expect([has(tried(2)), has(tried(3)), has(tried(3, 'Interested'))]).toEqual([false, true, false]);
  });

  it('takes answers from a screening call without losing exact experience', () => {
    const answers = { cdl: 'Class A', years: '3+ yrs', start: 'Now', accidents: 'None', route: 'OTR' };
    expect(fromScreening(lead({ screening: { medical: true } }), answers)).toEqual({ licenseType: 'Class A', experienceYears: 3, availability: 'immediate', screening: { medical: true, accidents: 'None' } });
    expect(fromScreening(lead({ experienceYears: 8 }), answers)).not.toHaveProperty('experienceYears');
    expect(fromScreening(lead({ experienceYears: 8 }), { years: 'Under 1 yr' }).experienceYears).toBe(0);
  });
});
