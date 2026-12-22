import { expect, it } from 'vitest';
import { LogCall, notListed } from './server';
const c = (id: string, number: string, at: string, direction = 'outbound') => ({ id, number, direction, startedAt: at, name: '', durationSec: 0, result: 'connected', recordingId: null }) as LogCall;
it('shows a call from both places once', () => {
  const log = [c('a', '+15125550171', '2026-12-20T15:00:20Z'), c('b', '+15125550171', '2026-12-20T18:00:00Z'), c('c', '+15125550171', '2026-12-20T15:00:10Z', 'inbound')];
  expect(notListed(log, [{ number: '(512) 555-0171', direction: 'outbound', startedAt: '2026-12-20T15:00:00Z' }]).map((x) => x.id)).toEqual(['b', 'c']);
});
