import { describe, it, expect } from 'vitest';
import { callQueue, mergeCalls, threads, type LogCall } from './callLog';

const remote = (p: Partial<LogCall>): LogCall => ({ id: 'rc-1', direction: 'outbound', number: '+15125550171', name: '', location: '', startedAt: '2026-01-05T15:00:20Z', durationSec: 60, recordingId: '7', outcome: null, notes: '', result: 'connected', ...p });
const local = (p: any = {}): any => ({ id: 'call_1', direction: 'outbound', number: '5125550171', name: 'Walt', startedAt: '2026-01-05T15:00:00Z', answeredAt: '2026-01-05T15:00:05Z', duration: 55, notes: 'hi', outcome: 'connected', ...p });

describe('call log', () => {
  it('shows a call both sides know about once, with our notes', () => {
    const got = mergeCalls([remote({}), remote({ id: 'rc-2', startedAt: '2026-01-05T18:00:00Z' })], [local(), local({ id: 'call_2', number: '5125550199', answeredAt: null })]);
    expect(got.map((c) => [c.id, c.localId, c.notes])).toEqual([['rc-2', undefined, ''], ['rc-1', 'call_1', 'hi'], ['call_2', 'call_2', 'hi']]);
    expect(got[1].recordingId).toBe('7'); expect(got[2].result).toBe('no_answer');
  });
  it('groups texts by number however it is written', () => {
    const t = (id: string, number: string, at: string, unread = false): any => ({ id, number, at, unread, name: '', text: id, direction: 'inbound' });
    const got = threads([t('b', '(512) 555-0171', '2026-01-02', true), t('a', '+15125550171', '2026-01-01'), t('c', '+15125550172', '2026-01-03')]);
    expect(got.map((x) => [x.last.id, x.unread, x.texts.length])).toEqual([['c', 0, 1], ['b', 1, 2]]);
  });
  it('lines up my own and unassigned leads, never an opted-out number', () => {
    const now = new Date('2026-01-05T20:00:00');
    const l = (id: string, phone: string, p: any = {}) => ({ id, phone, ownerId: 'ME', stageName: 'New lead', ...p });
    const leads = [l('none', '5125550101'), l('late', '5125550102', { nextAction: { title: 'x', due: '2026-01-01', status: 'open' } }), l('theirs', '5125550103', { ownerId: 'XX' }), l('free', '5125550104', { ownerId: '' }),
      l('dnc', '5125550105', { consent: { doNotContact: true }, ownerId: 'XX' }), l('dncTwin', '+1 512-555-0105'), l('today', '5125550106'), l('closed', '5125550107', { archived: true }), l('same', '5125550101')];
    expect(callQueue(leads, [remote({ number: '5125550106', startedAt: now.toISOString() })], 'ME', (x) => !!x.archived, now).map((x) => x.id)).toEqual(['late', 'none', 'free']);
  });
});
