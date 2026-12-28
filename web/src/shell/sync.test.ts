import { beforeEach, describe, expect, it, vi } from 'vitest';
const sent: any[] = [];
vi.mock('./session', () => ({
  session: { user: { id: 'u1' } }, ApiError: class extends Error {},
  api: vi.fn(async (_m: string, _p: string, b: any) => { sent.push(...b.items); return { results: b.items.map((i: any) => ({ c: i.c, id: i.id, rev: i.base + 1 })) }; }),
}));
import { disk } from './disk';
import { __resetSyncForTests, absorb, pushNow } from './sync';

const get = (key: string) => JSON.parse(disk.getItem(key) || 'null');
const row = (c: string, id: string, rev = 1) => ({ c, id, rev, data: { id, body: 'x', title: id, at: '2026-01-01' } });
beforeEach(() => { sent.length = 0; __resetSyncForTests(); ['qh_phone_v1', 'qh_tasks_v1', 'qh_comms_v1'].forEach((x) => disk.removeItem(x)); });

describe('records missing from this browser', () => {
  it('a call dropped from a long history is not deleted for the team', async () => {
    absorb([row('phone.calls', 'a'), row('phone.calls', 'b')]);
    disk.setItem('qh_phone_v1', JSON.stringify({ history: get('qh_phone_v1').history.filter((h: any) => h.id !== 'a') }));
    await pushNow(); expect(sent).toEqual([]);
    absorb([row('phone.calls', 'a')]); // and it can be fetched again
    expect(get('qh_phone_v1').history.map((h: any) => h.id).sort()).toEqual(['a', 'b']);
  });
  it('a task someone deletes is still deleted', async () => {
    absorb([row('tasks.items', 't1'), row('tasks.items', 't2')]);
    disk.setItem('qh_tasks_v1', JSON.stringify(get('qh_tasks_v1').filter((t: any) => t.id !== 't1')));
    await pushNow(); expect(sent).toMatchObject([{ c: 'tasks.items', id: 't1', data: null, base: 1 }]);
  });
});
