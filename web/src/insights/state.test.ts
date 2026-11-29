import { describe, it, expect } from 'vitest';
import { reconcile, transition, emptyState, resolutionStats, feedbackByRule } from './state';
import type { Issue } from './types';

const T0 = '2026-11-27T10:00:00.000Z', T1 = '2026-11-27T13:00:00.000Z', T2 = '2026-11-27T15:00:00.000Z';
const issue = (id: string, o: Partial<Issue> = {}): Issue => ({ id, ruleId: id.split(':')[0], severity: 'warning', category: 'leads', title: 'Issue ' + id, evidence: ['e'], affected: [], impact: 'i', suggestedFix: { label: 'Fix', actionKind: 'createTasks', params: {} }, fingerprint: 'fp1', firstSeenAt: T0, ...o });

describe('workflow reconcile', () => {
  it('opens new issues and reports them once', () => {
    const r = reconcile(emptyState(), [issue('a:1', { severity: 'critical' })], T0);
    expect(r.state.issues['a:1'].status).toBe('open');
    expect(r.opened.map((i) => i.id)).toEqual(['a:1']);
    expect(r.state.history[0]).toMatchObject({ event: 'opened', issueId: 'a:1' });
    const again = reconcile(r.state, [issue('a:1', { severity: 'critical' })], T1);
    expect(again.opened).toHaveLength(0);
    expect(again.changed).toBe(false);
    expect(again.state).toBe(r.state); // no churn when nothing changed
  });
  it('auto-verifies resolution when the rule stops firing, with time to resolve', () => {
    let s = reconcile(emptyState(), [issue('a:1')], T0).state;
    s = transition(s, 'a:1', { to: 'in_progress', fix: 'Create tasks' }, T1);
    expect(s.issues['a:1'].status).toBe('in_progress');
    const r = reconcile(s, [], T2);
    expect(r.state.issues['a:1'].status).toBe('resolved');
    const h = r.state.history.find((x) => x.event === 'resolved')!;
    expect(h.by).toBe('Auto-verified'); expect(h.durationMs).toBe(5 * 36e5);
    expect(resolutionStats(r.state, +new Date(T2)).count).toBe(1);
  });
  it('reopens a resolved issue whose condition comes back', () => {
    let s = reconcile(emptyState(), [issue('a:1')], T0).state;
    s = reconcile(s, [], T1).state;
    const r = reconcile(s, [issue('a:1')], T2);
    expect(r.state.issues['a:1']).toMatchObject({ status: 'open', reopened: 1, openedAt: T2 });
    expect(r.opened).toHaveLength(1);
  });
  it('ignore needs a reason and stays hidden until the data changes', () => {
    let s = reconcile(emptyState(), [issue('a:1')], T0).state;
    expect(transition(s, 'a:1', { to: 'ignored', reason: '  ', fingerprint: 'fp1' }, T1)).toBe(s); // rejected
    s = transition(s, 'a:1', { to: 'ignored', reason: 'Driver asked for next week', fingerprint: 'fp1' }, T1);
    expect(s.issues['a:1']).toMatchObject({ status: 'ignored', ignoredReason: 'Driver asked for next week' });
    expect(reconcile(s, [issue('a:1')], T2).state.issues['a:1'].status).toBe('ignored');
    const changed = reconcile(s, [issue('a:1', { fingerprint: 'fp2' })], T2);
    expect(changed.state.issues['a:1'].status).toBe('open');
    expect(changed.state.history[0].event).toBe('unignored');
  });
  it('"not a real problem" suppresses like ignore and counts as rule feedback', () => {
    let s = reconcile(emptyState(), [issue('lead_dup:all')], T0).state;
    s = transition(s, 'lead_dup:all', { to: 'not_real', fingerprint: 'fp1' }, T1);
    expect(s.issues['lead_dup:all']).toMatchObject({ status: 'ignored', feedback: 'not_real' });
    expect(feedbackByRule(s)).toEqual({ lead_dup: 1 });
  });
  it('assign records the owner; example-based issues hidden by the switch are dormant, not resolved', () => {
    let s = reconcile(emptyState(), [issue('a:1', { example: true })], T0).state;
    s = transition(s, 'a:1', { to: 'assigned', owner: 'DR' }, T1);
    expect(s.issues['a:1']).toMatchObject({ status: 'assigned', owner: 'DR' });
    expect(reconcile(s, [], T2, { exampleHistory: false }).state.issues['a:1'].status).toBe('assigned');
    expect(reconcile(s, [], T2, { exampleHistory: true }).state.issues['a:1'].status).toBe('resolved');
  });
});
