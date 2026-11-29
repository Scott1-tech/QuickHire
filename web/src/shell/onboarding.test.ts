import { describe, it, expect, beforeEach } from 'vitest';
import { detectSteps, mergeDetected, progressOf, onboardingState, __setOnboardingForTests, STEPS, Snapshot } from './onboarding';

const T0 = Date.parse('2026-11-27T10:00:00Z');
const before = new Date(T0 - 60_000).toISOString();
const after = new Date(T0 + 60_000).toISOString();
const empty = (p: Partial<Snapshot> = {}): Snapshot => ({ startedAt: T0, rcConnected: false, leads: [], envelopes: [], activities: [], records: [], ...p });

describe('detectSteps', () => {
  it('nothing is done on a fresh workspace with seed data', () => {
    const d = detectSteps(empty({
      leads: [{ createdAt: before, convertedAt: before }, { example: true, createdAt: after }],
      envelopes: [{ sentAt: before }],
      activities: [{ type: 'task', title: 'Task created — old', at: before }],
    }));
    expect(Object.values(d).some(Boolean)).toBe(false);
  });

  it('RingCentral counts when a client ID is connected', () => {
    expect(detectSteps(empty({ rcConnected: true })).ringcentral).toBe(true);
  });

  it('a lead added after the checklist started counts (store or activity log)', () => {
    expect(detectSteps(empty({ leads: [{ createdAt: after }] })).lead).toBe(true);
    expect(detectSteps(empty({ activities: [{ type: 'lead', title: 'Maria Lopez: Lead created', at: after }] })).lead).toBe(true);
  });

  it('moving any lead to Hiring counts', () => {
    expect(detectSteps(empty({ leads: [{ example: true, createdAt: before, convertedAt: after }] })).hiring).toBe(true);
  });

  it('only a real send counts as "send your first envelope"', () => {
    expect(detectSteps(empty({ envelopes: [{ sentAt: after }] })).envelope).toBe(true);
    expect(detectSteps(empty({ envelopes: [{ sentAt: after, selfSign: true }] })).envelope).toBe(false);
    expect(detectSteps(empty({ envelopes: [{ sentAt: after, deletedAt: after }] })).envelope).toBe(false);
    expect(detectSteps(empty({ envelopes: [{ status: 'draft' }] })).envelope).toBe(false);
  });

  it('task creation counts from Tasks, the Create menu and record task lists', () => {
    expect(detectSteps(empty({ activities: [{ type: 'task', title: 'Task created — Call Priya', at: after }] })).task).toBe(true);
    expect(detectSteps(empty({ activities: [{ type: 'task', title: 'Robert Johnson: Task: Collect MVR', at: after }] })).task).toBe(true);
    expect(detectSteps(empty({ activities: [{ type: 'task', title: 'Robert Johnson: Completed: Collect MVR', at: after }] })).task).toBe(false);
  });

  it('an invitation record counts as inviting a teammate', () => {
    expect(detectSteps(empty({ records: [{ type: 'invite', data: { email: 'a@b.co' } }] })).invite).toBe(true);
    expect(detectSteps(empty({ records: [{ type: 'note' }] })).invite).toBe(false);
  });
});

describe('sticky progress', () => {
  beforeEach(() => { localStorage.clear(); __setOnboardingForTests({ startedAt: T0, done: {}, dismissed: false }); });

  it('merges detected steps and keeps them done', () => {
    mergeDetected({ ringcentral: false, lead: true, hiring: false, envelope: false, task: true, invite: false });
    expect(Object.keys(onboardingState().done).sort()).toEqual(['lead', 'task']);
    // a later snapshot without the lead (e.g. after an undo) does not un-tick it
    mergeDetected({ ringcentral: false, lead: false, hiring: false, envelope: false, task: false, invite: false });
    expect(onboardingState().done.lead).toBeTruthy();
    expect(JSON.parse(localStorage.getItem('qh_onboarding_v1')!).done.task).toBeTruthy();
  });

  it('reports progress and completion', () => {
    expect(progressOf({})).toEqual({ done: 0, total: STEPS.length, complete: false });
    const all = Object.fromEntries(STEPS.map((s) => [s.key, 'x']));
    expect(progressOf(all)).toEqual({ done: 6, total: 6, complete: true });
  });
});
