import { describe, it, expect } from 'vitest';
import { callFacts, smsFacts, hireFacts, offerFacts, outcomeOf, carrierKey, taskOverdueDays } from './facts';
import { morningBrief } from './brief';
import { runRules } from './rules';
import { ds, lead, driver, activeDriver, ago, NOW, MIN, HOUR, DAY } from './testkit';

describe('fact normalisation', () => {
  it('counts a phone call once even though the timeline and Messages mirror it', () => {
    const l = lead({ id: 'L1', activities: [
      { id: 'a1', type: 'comm', channel: 'call', direction: 'outbound', outcome: 'Connected', title: 'Outbound call — Connected', detail: 'Talked pay', at: ago(50 * MIN), duration: 120, user: 'Nina Patel' },
      { id: 'a2', type: 'comm', channel: 'call', direction: 'outbound', outcome: 'dialed', title: 'Outbound call — dialed', at: ago(HOUR), user: 'Nina Patel' },
    ] });
    const phone = [{ id: 'c1', direction: 'outbound', number: '+14695550101', recordKind: 'lead', recordId: 'L1', name: l.name, state: 'ended', wrapped: true, outcome: 'connected', startedAt: ago(HOUR), duration: 120, notes: 'Talked pay' }];
    const calls = callFacts({ phoneHistory: phone, leads: [l], drivers: [], messages: [] });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ origin: 'phone', outcome: 'connected', noted: true, recruiterId: 'NP' });
  });
  it('maps outcomes and keeps inbound calls attributed to the owner', () => {
    expect(outcomeOf('Left voicemail')).toBe('voicemail'); expect(outcomeOf('no answer')).toBe('no_answer'); expect(outcomeOf('Missed')).toBe('missed'); expect(outcomeOf('connected')).toBe('connected');
    const l = lead({ ownerId: 'DR', activities: [{ id: 'a', type: 'comm', channel: 'call', direction: 'inbound', outcome: 'connected', at: ago(HOUR), user: 'Anna' }] });
    expect(callFacts({ phoneHistory: [], leads: [l], drivers: [], messages: [] })[0].recruiterId).toBe('DR');
  });
  it('marks outbound texts that got a reply within 24h', () => {
    const l = lead({ id: 'L2', activities: [
      { id: 's1', type: 'comm', channel: 'sms', direction: 'outbound', outcome: 'sent', at: ago(5 * HOUR), user: 'Nina Patel' },
      { id: 's2', type: 'comm', channel: 'sms', direction: 'inbound', outcome: 'replied', at: ago(4 * HOUR) },
    ] });
    const s = smsFacts({ leads: [l], drivers: [], messages: [] });
    expect(s.find((x) => x.direction === 'outbound')!.replied).toBe(true);
  });
  it('builds hires from current and past tenures, and offers from e-sign + lost-at-offer', () => {
    const d = activeDriver({ id: 'H1', hireDate: ago(10 * DAY), appliedAt: ago(25 * DAY), tenures: [{ hireDate: ago(400 * DAY), endDate: ago(300 * DAY) }] });
    const h = hireFacts([d], []);
    expect(h).toHaveLength(2); expect(h.find((x) => x.daysToHire != null)!.daysToHire).toBe(15);
    const offers = offerFacts([driver({ id: 'O1', stage: 'Withdrawn / Rejected', lostFrom: 'Offer & e-sign', stageSince: ago(DAY) })], [{ id: 'e', title: 'Offer Letter', status: 'completed', completedAt: ago(DAY), driverId: 'H1' }]);
    expect(offers.map((o) => o.accepted).sort()).toEqual([false, true]);
  });
  it('normalises carrier names and overdue task days', () => {
    expect(carrierKey('DT NATIONAL TRANSPORTATION LLC')).toBe('DT NATIONAL');
    const due = new Date(NOW - 3 * DAY); const iso = `${due.getFullYear()}-${String(due.getMonth() + 1).padStart(2, '0')}-${String(due.getDate()).padStart(2, '0')}`;
    expect(taskOverdueDays({ due: iso, status: 'todo' }, NOW)).toBe(3);
    expect(taskOverdueDays({ due: iso, status: 'complete' }, NOW)).toBe(0);
  });
});

describe('morning brief', () => {
  it('summarises yesterday vs the 7 days before, the top 3 issues and wins', () => {
    const d = ds({ phone: { mode: 'demo', status: 'off' }, leads: [lead({ stageName: 'New lead', createdAt: ago(5 * HOUR) }), lead({ stageName: 'Qualified' })] }, { exampleHistory: true });
    const issues = runRules(d);
    const b = morningBrief(d, issues, [{ id: 'h', at: ago(HOUR), issueId: 'x', title: 'Old problem', event: 'resolved', by: 'Auto-verified' }], NOW);
    expect(b.numbers.map((n) => n.key)).toEqual(['leads', 'calls', 'connect', 'texts', 'apps', 'hires', 'signed', 'checkins']);
    expect(b.numbers.find((n) => n.key === 'calls')!.avg).toBeGreaterThan(0);
    expect(b.top).toHaveLength(3);
    expect(b.top[0].severity).toBe('critical');
    expect(b.wins[0]).toMatch(/1 issue resolved since yesterday — latest: Old problem/);
  });
});
