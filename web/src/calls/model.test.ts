import { describe, expect, it } from 'vitest';
import { Call, callQueue, canDial, canTransfer, clock, screeningNotes, threads, formatPhone, groupByDay, sameNumber, visibleCalls } from './model';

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

describe('call list', () => {
  const now = new Date('2026-01-05T15:00:00'); const lead = (id: string, p: any = {}) => ({ id, phone: `512-555-01${id}`, stageName: 'New Lead', ...p });
  it('puts due follow-ups first and leaves out anyone who should not be called', () => {
    const leads = [lead('10'), lead('11', { nextAction: { title: 'x', due: '2026-01-06' } }), lead('12', { nextAction: { title: 'x', due: '2026-01-02' } }), lead('13', { consent: { doNotContact: true } }), lead('14', { stageName: 'Hired' }), lead('15'), lead('16', { phone: '911' }), lead('17', { phone: '512-555-0110' })];
    const calls = [call({ number: '+15125550115', startedAt: '2026-01-05T09:00:00' })];
    expect(callQueue(leads, calls, now).map((l) => l.id)).toEqual(['12', '11', '10']);
  });
});
describe('texts, transfer, screening', () => {
  it('groups texts into conversations, newest first', () => {
    const t = (id: string, number: string, at: string, unread = false): any => ({ id, number, at, unread, name: '', text: id, direction: 'inbound' });
    expect(threads([t('1', '+15125550171', '2026-01-01T00:00:00Z', true), t('2', '5125550171', '2026-01-02T00:00:00Z'), t('3', '+13125550100', '2026-01-03T00:00:00Z')]).map((x) => [x.last.id, x.texts.length, x.unread])).toEqual([['3', 1, 0], ['2', 2, 1]]);
  });
  it('transfers to numbers and extensions only', () => expect(['102', '512-555-0171', '911911911', '*813'].map(canTransfer)).toEqual([true, true, false, false]));
  it('writes answers as notes', () => expect(screeningNotes({ route: 'OTR', cdl: 'Class A' })).toBe('CDL: Class A\nWants: OTR'));
});
