import { describe, it, expect } from 'vitest';
import { store as hStore, svc as hSvc } from '../hire/store';
import { store as rStore, svc as rSvc } from '../recruit/store';
import { findLinkedRecord, syncTaskCompletion } from './sync';
import { callsToReturn } from '../shell/MyDay';

describe('Tasks ↔ records sync', () => {
  it('finds the linked driver by name and logs completion on its timeline', () => {
    const d = hStore.drivers.find((x: any) => !x.archived);
    const task = { id: 'tk_sync_1', title: `Verify CDL for ${d.name}`, related: d.name, relatedType: 'candidate', status: 'todo' };
    expect(findLinkedRecord(task)).toMatchObject({ kind: 'driver', id: d.id });
    syncTaskCompletion(task, true);
    expect(hSvc.driver(d.id).activities[0]).toMatchObject({ type: 'task', title: `Completed: ${task.title}` });
  });

  it('clears the record’s next step when the task was that next step, and restores it on reopen', () => {
    const d = hStore.drivers.find((x: any) => !x.archived);
    hSvc.update(d.id, { nextStep: { title: 'Collect MVR', due: new Date().toISOString(), status: 'open' } });
    const task = { id: 'tk_sync_2', title: 'collect mvr', related: d.name, relatedType: 'driver' };
    syncTaskCompletion(task, true);
    expect(hSvc.driver(d.id).nextStep.status).toBe('done');
    expect(hSvc.driver(d.id).activities[0].detail).toMatch(/next step cleared/);
    syncTaskCompletion(task, false);
    expect(hSvc.driver(d.id).nextStep.status).toBe('open');
    expect(hSvc.driver(d.id).activities[0].title).toBe('Reopened: collect mvr');
  });

  it('a different task does not touch the next step', () => {
    const d = hStore.drivers.find((x: any) => !x.archived);
    hSvc.update(d.id, { nextStep: { title: 'Confirm orientation', status: 'open' } });
    syncTaskCompletion({ id: 'tk_sync_3', title: 'Something else', related: d.name, relatedType: 'driver' }, true);
    expect(hSvc.driver(d.id).nextStep.status).toBe('open');
  });

  it('finds a lead through its own task list and ticks that copy', () => {
    const l = rStore.leads.find((x: any) => !x.archived && !x.convertedTo);
    rSvc.addTask(l.id, { id: 'tk_sync_lead', title: 'Text about home time', due: new Date().toISOString() });
    const rec = syncTaskCompletion({ id: 'tk_sync_lead', title: 'Text about home time', related: 'someone else' }, true);
    expect(rec).toMatchObject({ kind: 'lead', id: l.id });
    expect(rSvc.lead(l.id).tasks.find((t: any) => t.id === 'tk_sync_lead').status).toBe('done');
    expect(rSvc.lead(l.id).activities[0].title).toBe('Completed: Text about home time');
  });

  it('carrier/truck tasks and unknown names are not linked', () => {
    expect(findLinkedRecord({ id: 'x', related: 'RMR Transport', relatedType: 'carrier' })).toBeNull();
    expect(findLinkedRecord({ id: 'y', related: 'Nobody Atall', relatedType: 'candidate' })).toBeNull();
    expect(syncTaskCompletion({ id: 'y', title: 't', related: 'Nobody Atall' }, true)).toBeNull();
  });
});

describe('My day · calls to return', () => {
  const at = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
  it('lists missed inbound calls nobody returned, one per number', () => {
    const h = [
      { id: 'c4', direction: 'inbound', state: 'missed', number: '+12145550101', startedAt: at(5) },
      { id: 'c3', direction: 'inbound', state: 'missed', number: '+12145550101', startedAt: at(30) },
      { id: 'c2', direction: 'outbound', state: 'ended', number: '+14045550140', startedAt: at(10), answeredAt: at(10) },
      { id: 'c1', direction: 'inbound', state: 'missed', number: '+14045550140', startedAt: at(40) },
      { id: 'c0', direction: 'inbound', state: 'missed', declined: true, number: '+19725550000', startedAt: at(50) },
      { id: 'c5', direction: 'inbound', state: 'missed', number: '+13055550106', startedAt: at(60), followUp: { taskId: 'done-task' } },
    ];
    const out = callsToReturn(h, [{ id: 'done-task', status: 'complete' }]);
    expect(out.map((c) => c.id)).toEqual(['c4']);
  });
});
