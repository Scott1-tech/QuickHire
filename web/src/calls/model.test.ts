import { describe, expect, it } from 'vitest';
import { Call, canDial, clock, formatPhone, groupByDay, sameNumber, visibleCalls } from './model';

const call = (p: Partial<Call>): Call => ({ id: 'x', direction: 'outbound', number: '+15125550171', name: '', location: '', leadId: null, startedAt: '2026-01-05T12:00:00', durationSec: 0, recordingId: null, outcome: null, notes: '', result: 'connected', ...p });

describe('phone numbers', () => {
  it('formats and compares US numbers however they were typed', () => {
    expect(formatPhone('15125550171')).toBe('(512) 555-0171');
    expect(formatPhone('+44 20 7946 0958')).toBe('+44 20 7946 0958');
    expect(sameNumber('+1 512-555-0171', '(512) 555-0171')).toBe(true);
    expect(sameNumber('', '')).toBe(false);
  });
  it('only dials complete US numbers', () => {
    expect(canDial('512-555-0171')).toBe(true);
    ['911', '512555', '+525125550171', ''].forEach((n) => expect(canDial(n)).toBe(false));
  });
  it('shows call length', () => expect(clock(125)).toBe('2:05'));
});

describe('history', () => {
  const list = [call({ id: 'a', name: 'Walt' }), call({ id: 'b', direction: 'inbound', result: 'missed' }), call({ id: 'c', direction: 'inbound', result: 'voicemail', startedAt: '2026-01-04T12:00:00' }), call({ id: 'd', recordingId: '9', number: '+13125550100', startedAt: '2026-01-01T12:00:00' })];
  const ids = (tab: any, q = '') => visibleCalls(list, tab, q, (c) => c.name).map((c) => c.id).join('');
  it('filters by tab and search', () => {
    expect([ids('all'), ids('missed'), ids('recordings'), ids('all', 'walt'), ids('all', '312-555')]).toEqual(['abcd', 'bc', 'd', 'a', 'd']);
  });
  it('groups by day', () => {
    expect(groupByDay(list, new Date('2026-01-05T20:00:00')).map((g) => [g.day.slice(0, 9), g.items.length])).toEqual([['Today', 2], ['Yesterday', 1], [expect.any(String), 1]]);
  });
});
