import { expect, it } from 'vitest';
import { arrange, dueSteps, stuck, waitingReplies } from './home';
import { buildPipes } from '../pipes/lifecycle';
import { MY_ID } from './session';
const now = +new Date('2026-12-22T15:00:00'); const at = (d: number) => new Date(now + d * 864e5).toISOString(); const defs = buildPipes([]);
const drv = (id: string, o: any = {}) => ({ id, name: id, lifecycle: 'hiring', stage: 'Application', stageSince: at(0), ownerName: 'Nina Patel', documents: [], activities: [], ...o });
const load = (list: any[]) => (p: string) => (p === 'hiring' ? list : []);
it('puts what is due today in the list and leaves tomorrow out', () => {
  const l = load([drv('a', { nextStep: { title: 'Call', due: at(-1), status: 'open' } }), drv('b', { nextStep: { title: 'Text', due: at(0), status: 'open' } }), drv('c', { nextStep: { title: 'Later', due: at(2), status: 'open' } }), drv('d', { nextStep: { title: 'x', due: at(0), status: 'done' } })]);
  expect(dueSteps(defs, l, MY_ID, now).map((x) => [x.r.id, x.when])).toEqual([['a', 'overdue'], ['b', 'today']]);
});
it('lists people without a plan once, not in both places', () => {
  const l = load([drv('late', { stageSince: at(-30), nextStep: { title: 'Call', due: at(-1), status: 'open' } }), drv('none')]);
  expect(stuck(defs, l, MY_ID, now).map((x) => x.r.id)).toEqual(['none']);
});
it('counts a reply as waiting only when the driver wrote last', () => {
  const m = (contactId: string, direction: string, h: number) => ({ contactId, channel: 'sms', direction, body: direction, time: at(h / 24) });
  expect(waitingReplies([m('a', 'inbound', -3), m('a', 'outbound', -2), m('b', 'outbound', -3), m('b', 'inbound', -1)], [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], null).map((x) => x.id)).toEqual(['b']);
});
it('keeps a saved layout when cards are added or removed later', () => {
  expect(arrange({ order: ['c', 'gone', 'a'], hidden: ['a', 'gone'] }, ['a', 'b', 'c'])).toEqual({ order: ['c', 'b', 'a'], hidden: ['a'] });
});
