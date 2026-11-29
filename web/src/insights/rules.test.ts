import { describe, it, expect } from 'vitest';
import { runRules, RULES } from './rules';
import { THRESHOLDS } from './config';
import { LEAD_STAGE, HIRING_STAGE, ACTIVE_STAGE, INACTIVE_STAGE } from '../pipes/stages';
import { ds, lead, driver, activeDriver, ago, NOW, MIN, HOUR, DAY, callF, leadF, smsF, spread } from './testkit';
import type { Dataset } from './types';

const of = (d: Dataset, ruleId: string) => runRules(d).filter((i) => i.ruleId === ruleId);
const one = (d: Dataset, ruleId: string) => { const xs = of(d, ruleId); expect(xs.length).toBeGreaterThan(0); return xs[0]; };
const call = (at: number, out: string, extra: any = {}) => ({ id: 'a' + at + out, type: 'comm', channel: 'call', direction: 'outbound', outcome: out, title: 'Outbound call', at: new Date(at).toISOString(), user: 'Nina Patel', ...extra });
const env = (over: any = {}) => ({ id: 'e1', title: 'Offer Letter — Test', status: 'sent', driverId: 'dX', driverName: 'Driver X', createdAt: ago(4 * DAY), sentAt: ago(4 * DAY), expiresAt: ago(-20 * DAY), warnDays: 3, signingOrder: true, reminders: { enabled: true, everyDays: 3 }, remindersSent: 0, recipients: [{ id: 'r1', name: 'Driver X', email: 'x@example.com', action: 'sign', order: 1, status: 'sent', sentAt: ago(4 * DAY), driverId: 'dX' }], ...over });

describe('issues engine basics', () => {
  it('has a unique id for every rule and runs cleanly on an empty workspace', () => {
    expect(new Set(RULES.map((r) => r.id)).size).toBe(RULES.length);
    expect(runRules(ds())).toEqual([]);
  });
  it('produces stable ids and fingerprints for the same data', () => {
    const l = lead({ stageName: LEAD_STAGE.NEW, createdAt: ago(40 * MIN), nextAction: { title: 'Call', status: 'open', due: ago(-HOUR) } });
    const a = runRules(ds({ leads: [l] })), b = runRules(ds({ leads: [l] }));
    expect(a.map((i) => i.id)).toEqual(b.map((i) => i.id));
    expect(a.map((i) => i.fingerprint)).toEqual(b.map((i) => i.fingerprint));
  });
  it('isolates a failing rule instead of breaking the run', () => {
    const errs: string[] = [];
    const r = RULES.find((x) => x.id === 'data_phone')!; const orig = r.run;
    r.run = () => { throw new Error('boom'); };
    try {
      const xs = runRules(ds({ leads: [lead({ stageName: LEAD_STAGE.NEW, createdAt: ago(HOUR) })] }), THRESHOLDS, (id) => errs.push(id));
      expect(errs).toEqual(['data_phone']);
      expect(xs.some((i) => i.ruleId === 'lead_uncontacted')).toBe(true);
    } finally { r.run = orig; }
    const bad: any = ds(); bad.leads = [null];
    expect(() => runRules(bad)).not.toThrow();
  });
  it('sorts critical before warning before opportunity, and every issue has evidence + a fix', () => {
    const d = ds({ phone: { mode: 'demo', status: 'off' }, leads: [lead({ stageName: LEAD_STAGE.NEW, createdAt: ago(5 * HOUR) }), lead({ stageName: LEAD_STAGE.QUALIFIED, email: '' })] });
    const xs = runRules(d);
    const rank = { critical: 0, warning: 1, opportunity: 2 } as const;
    expect(xs.map((i) => rank[i.severity])).toEqual(xs.map((i) => rank[i.severity]).slice().sort());
    xs.forEach((i) => { expect(i.evidence.length).toBeGreaterThan(0); expect(i.suggestedFix.label).toBeTruthy(); expect(i.impact).toBeTruthy(); });
  });
});

describe('lead rules', () => {
  it('lead_uncontacted: fires past the SLA, critical when very late, quiet when contacted or fresh', () => {
    const late = lead({ name: 'Late', stageName: LEAD_STAGE.NEW, createdAt: ago(40 * MIN) });
    const i = one(ds({ leads: [late] }), 'lead_uncontacted');
    expect(i.severity).toBe('warning'); expect(i.affected[0].name).toBe('Late');
    expect(i.suggestedFix.actionKind).toBe('call');
    expect(one(ds({ leads: [lead({ stageName: LEAD_STAGE.NEW, createdAt: ago(5 * HOUR) })] }), 'lead_uncontacted').severity).toBe('critical');
    expect(of(ds({ leads: [lead({ stageName: LEAD_STAGE.NEW, createdAt: ago(5 * MIN) })] }), 'lead_uncontacted')).toHaveLength(0);
    expect(of(ds({ leads: [lead({ stageName: LEAD_STAGE.NEW, createdAt: ago(HOUR), activities: [call(NOW - 50 * MIN, 'no answer')] })] }), 'lead_uncontacted')).toHaveLength(0);
    const two = one(ds({ leads: [late, lead({ stageName: LEAD_STAGE.NEW, createdAt: ago(30 * MIN) })] }), 'lead_uncontacted');
    expect(two.suggestedFix.actionKind).toBe('createTasks'); expect(two.suggestedFix.params.tasks).toHaveLength(2);
  });
  it('lead_slow_speed: flags a recruiter far slower than the team median', () => {
    const d = ds();
    d.facts.leads = [...spread(6, 10 * DAY, DAY, (at) => leadF({ createdAt: at, ownerId: 'NP', firstContactMin: 3 })), ...spread(4, 10 * DAY, DAY, (at) => leadF({ createdAt: at, ownerId: 'SP', firstContactMin: 70 }))];
    const xs = of(d, 'lead_slow_speed');
    expect(xs.map((i) => i.ownerId)).toEqual(['SP']);
    expect(xs[0].evidence[0]).toMatch(/1\.2h for Sam Pike/);
  });
  it('lead_duplicates: same phone in different formats, owned by two recruiters', () => {
    const a = lead({ name: 'Luis O', phone: '+1 214-555-0162', ownerId: 'NP', stageName: LEAD_STAGE.ATTEMPTING });
    const b = lead({ name: 'Luis O', phone: '(214) 555-0162', ownerId: 'DR', source: 'ad', stageName: LEAD_STAGE.NEW });
    const i = one(ds({ leads: [a, b] }), 'lead_duplicates');
    expect(i.severity).toBe('warning'); expect(i.affected).toHaveLength(2);
    expect(of(ds({ leads: [a, lead()] }), 'lead_duplicates')).toHaveLength(0);
  });
  it('lead_invalid_phone: incomplete numbers and invalid exchanges', () => {
    const i = one(ds({ leads: [lead({ name: 'Short', phone: '+1 214-555-01' }), lead({ name: 'Ex', phone: '(555) 010-0101' }), lead()] }), 'lead_invalid_phone');
    expect(i.affected.map((a) => a.name)).toEqual(['Short', 'Ex']);
    expect(i.affected[1].detail).toMatch(/Exchange 010/);
  });
  it('lead_source_stopped: silence far longer than the normal interval', () => {
    const d = ds();
    d.facts.leads = spread(56, 31 * DAY, 3 * DAY, (at) => leadF({ createdAt: at, source: 'website' }));
    const i = one(d, 'lead_source_stopped');
    expect(i.id).toBe('lead_source_stopped:website'); expect(i.title).toMatch(/Website form/);
    d.facts.leads.push(leadF({ createdAt: NOW - HOUR, source: 'website' }));
    expect(of(d, 'lead_source_stopped')).toHaveLength(0);
  });
  it('lead_source_quality: significant drops fire, noise does not', () => {
    const d = ds();
    d.facts.leads = [...spread(40, 28 * DAY, 14 * DAY, (at, k) => leadF({ createdAt: at, source: 'ad', qualified: k % 2 === 0 })), ...spread(40, 14 * DAY, 0, (at, k) => leadF({ createdAt: at, source: 'ad', qualified: k % 7 === 0 }))];
    expect(one(d, 'lead_source_quality').id).toBe('lead_source_quality:ad:drop');
    d.facts.leads = [...spread(16, 28 * DAY, 14 * DAY, (at, k) => leadF({ createdAt: at, source: 'ad', qualified: k % 2 === 0 })), ...spread(16, 14 * DAY, 0, (at, k) => leadF({ createdAt: at, source: 'ad', qualified: k % 3 === 0 }))];
    expect(of(d, 'lead_source_quality')).toHaveLength(0); // 50% → 38%, not significant at n=16
  });
});

describe('call & SMS rules', () => {
  const l = () => lead({ id: 'L1', name: 'Caller', phone: '+1 469-555-0101' });
  const missed = (at: number) => ({ id: 'pc1', direction: 'inbound', number: '+14695550101', recordKind: 'lead', recordId: 'L1', name: 'Caller', state: 'missed', startedAt: new Date(at).toISOString(), duration: 0, notes: '', outcome: null });
  it('call_missed_unreturned: a missed call with no call back after 15 min', () => {
    const i = one(ds({ leads: [l()], phoneHistory: [missed(NOW - 30 * MIN)] }), 'call_missed_unreturned');
    expect(i.severity).toBe('warning'); expect(i.suggestedFix.actionKind).toBe('call');
    expect(one(ds({ leads: [l()], phoneHistory: [missed(NOW - 3 * HOUR)] }), 'call_missed_unreturned').severity).toBe('critical');
    expect(of(ds({ leads: [l()], phoneHistory: [missed(NOW - 5 * MIN)] }), 'call_missed_unreturned')).toHaveLength(0);
    const back = { ...missed(NOW - 10 * MIN), id: 'pc2', direction: 'outbound', state: 'ended', wrapped: true, outcome: 'connected' };
    expect(of(ds({ leads: [l()], phoneHistory: [back, missed(NOW - 30 * MIN)] }), 'call_missed_unreturned')).toHaveLength(0);
  });
  it('call_voicemail: an inbound voicemail without follow-up (and it supersedes the missed call)', () => {
    const d = driver({ id: 'P3', name: 'Derek', phone: '(469) 555-0103' });
    const msgs = [
      { id: 'm1', contactId: 'P3', channel: 'call', direction: 'inbound', status: 'missed', callOutcome: 'missed', time: ago(3 * HOUR), recruiter: 'Dana Reed', from: '+1 469-555-0103' },
      { id: 'm2', contactId: 'P3', channel: 'voicemail', direction: 'inbound', status: 'received', body: 'Voicemail: call me back', time: ago(3 * HOUR - 2 * MIN), recruiter: 'Dana Reed', from: '+1 469-555-0103' },
    ];
    const set = ds({ drivers: [d], messages: msgs });
    expect(one(set, 'call_voicemail').evidence[0]).toMatch(/call me back/);
    expect(of(set, 'call_missed_unreturned')).toHaveLength(0);
    expect(of(ds({ drivers: [d], messages: [...msgs, { id: 'm3', contactId: 'P3', channel: 'sms', direction: 'outbound', status: 'delivered', time: ago(HOUR), to: '+1 469-555-0103' }] }), 'call_voicemail')).toHaveLength(0);
  });
  it('call_connect_drop: per-recruiter drop vs the previous week', () => {
    const d = ds();
    d.facts.calls = [...spread(60, 14 * DAY, 7 * DAY, (at, k) => callF({ at, recruiterId: 'DR', outcome: k % 5 < 2 ? 'connected' : 'no_answer' })), ...spread(60, 7 * DAY, 0, (at, k) => callF({ at, recruiterId: 'DR', outcome: k % 10 === 0 ? 'connected' : 'no_answer' }))];
    const xs = of(d, 'call_connect_drop');
    expect(xs.map((i) => i.id)).toContain('call_connect_drop:DR');
    expect(xs.find((i) => i.id === 'call_connect_drop:DR')!.evidence[0]).toMatch(/10% of outbound calls connected.*40%/);
  });
  it('call_no_notes: connected calls with no notes — cleared by a note added afterwards', () => {
    const lc = lead({ id: 'L9', activities: [call(NOW - DAY, 'connected', { direction: 'inbound' })] });
    expect(one(ds({ leads: [lc] }), 'call_no_notes').affected[0].id).toBe('L9');
    const withNote = { ...lc, activities: [{ id: 'n1', type: 'note', title: 'Note', detail: 'CDL-A 5 yrs, wants regional', at: ago(DAY - 10 * MIN), user: 'Nina Patel' }, ...lc.activities] };
    expect(of(ds({ leads: [withNote] }), 'call_no_notes')).toHaveLength(0);
  });
  it('sms_reply_drop: reply rate down vs the previous week', () => {
    const d = ds();
    d.facts.sms = [...spread(40, 14 * DAY, 7 * DAY, (at, k) => smsF({ at, replied: k % 2 === 0 })), ...spread(40, 7 * DAY, 0, (at, k) => smsF({ at, replied: k % 6 === 0 }))];
    expect(of(d, 'sms_reply_drop').map((i) => i.id)).toEqual(expect.arrayContaining(['sms_reply_drop:team', 'sms_reply_drop:NP']));
  });
});

describe('pipeline rules', () => {
  it('pipe_past_sla: over the stage limit, critical past 2× the SLA', () => {
    const i = one(ds({ leads: [lead({ stageName: LEAD_STAGE.ATTEMPTING, stageSince: ago(5 * DAY) })] }), 'pipe_past_sla');
    expect(i.id).toBe('pipe_past_sla:leads'); expect(i.severity).toBe('critical');
    expect(one(ds({ leads: [lead({ stageName: LEAD_STAGE.ATTEMPTING, stageSince: ago(3 * DAY) })] }), 'pipe_past_sla').severity).toBe('warning');
  });
  it('pipe_no_next_step: open records without an open next step; fix sets suggested steps', () => {
    const i = one(ds({ leads: [lead({ nextAction: { title: 'Call', status: 'done' } })] }), 'pipe_no_next_step');
    expect(i.suggestedFix.actionKind).toBe('setNextSteps');
    expect(i.suggestedFix.params.records[0].title).toBe('Finish screening questions');
  });
  it('pipe_conversion_drop: Contacted → Qualified drop between cohorts', () => {
    const d = ds();
    d.facts.leads = [...spread(30, 28 * DAY, 14 * DAY, (at, k) => leadF({ createdAt: at, reached: true, qualified: k % 3 !== 0 })), ...spread(30, 14 * DAY, 0, (at, k) => leadF({ createdAt: at, reached: true, qualified: k % 3 === 0 }))];
    expect(of(d, 'pipe_conversion_drop').map((i) => i.id)).toContain('pipe_conversion_drop:qualify');
  });
  it('pipe_bunching: one stage holding far more than the others', () => {
    const leads = [...Array.from({ length: 5 }, () => lead({ stageName: LEAD_STAGE.ATTEMPTING })), lead({ stageName: LEAD_STAGE.NEW, createdAt: ago(5 * MIN) })];
    expect(one(ds({ leads }), 'pipe_bunching').id).toBe(`pipe_bunching:leads:${LEAD_STAGE.ATTEMPTING}`);
    expect(of(ds({ leads: leads.slice(2) }), 'pipe_bunching')).toHaveLength(0);
  });
  it('pipe_backward: a stage move against the pipeline order', () => {
    const l = lead({ stageName: LEAD_STAGE.ATTEMPTING, activities: [{ id: 'x', type: 'stage', title: `Moved: ${LEAD_STAGE.CONTACTED} → ${LEAD_STAGE.ATTEMPTING}`, at: ago(DAY), user: 'Nina Patel' }] });
    expect(one(ds({ leads: [l] }), 'pipe_backward').evidence[0]).toMatch(/Contacted → Attempting contact/);
    const fwd = lead({ activities: [{ id: 'y', type: 'stage', title: `Moved: ${LEAD_STAGE.NEW} → ${LEAD_STAGE.ATTEMPTING}`, at: ago(DAY) }] });
    expect(of(ds({ leads: [fwd] }), 'pipe_backward')).toHaveLength(0);
  });
  it('opp_ready: every exit requirement done but not moved', () => {
    const i = one(ds({ leads: [lead({ stageName: LEAD_STAGE.QUALIFIED })] }), 'opp_ready');
    expect(i.severity).toBe('opportunity'); expect(i.suggestedFix.actionKind).toBe('advance');
    expect(i.suggestedFix.params.records[0].to).toBe(LEAD_STAGE.TO_HIRING);
  });
});

describe('documents & compliance rules', () => {
  const withExp = (days: number) => activeDriver({ documents: [{ key: 'm', name: 'Medical Card', required: true, status: 'collected', exp: ago(-days * DAY) }] });
  it('doc_expiring: medical card / CDL within 30 days (critical within 14)', () => {
    expect(one(ds({ drivers: [withExp(10)] }), 'doc_expiring').severity).toBe('critical');
    expect(one(ds({ drivers: [withExp(25)] }), 'doc_expiring').severity).toBe('warning');
    expect(of(ds({ drivers: [withExp(60)] }), 'doc_expiring')).toHaveLength(0);
    expect(one(ds({ drivers: [withExp(10)] }), 'doc_expiring').suggestedFix.actionKind).toBe('requestDocs');
  });
  it('doc_pending_checks: Clearinghouse / drug test pending too long', () => {
    const i = one(ds({ drivers: [driver({ stage: HIRING_STAGE.APPLICATION, clearinghouse: 'pending', drugTest: 'missing', appliedAt: ago(8 * DAY) })] }), 'doc_pending_checks');
    expect(i.evidence[0]).toMatch(/Clearinghouse query and drug test pending 8 days/);
    expect(of(ds({ drivers: [driver({ clearinghouse: 'pending', appliedAt: ago(2 * DAY) })] }), 'doc_pending_checks')).toHaveLength(0);
  });
  it('doc_dq_incomplete: missing DQ documents past Docs & checks (critical when driving)', () => {
    const missing = (o: any) => { const d = o; d.documents = d.documents.map((x: any) => (x.name === 'MVR' ? { ...x, status: 'missing' } : x)); return d; };
    expect(one(ds({ drivers: [missing(activeDriver())] }), 'doc_dq_incomplete').severity).toBe('critical');
    expect(one(ds({ drivers: [missing(driver({ stage: HIRING_STAGE.OFFER }))] }), 'doc_dq_incomplete').severity).toBe('warning');
    expect(of(ds({ drivers: [missing(driver({ stage: HIRING_STAGE.DOCS }))] }), 'doc_dq_incomplete')).toHaveLength(0);
  });
});

describe('e-sign rules', () => {
  const dx = () => driver({ id: 'dX', name: 'Driver X' });
  it('esign_unsigned: unopened for over 48h, quiet after a recent reminder', () => {
    const i = one(ds({ drivers: [dx()], envelopes: [env()] }), 'esign_unsigned');
    expect(i.suggestedFix.actionKind).toBe('esignRemind'); expect(i.suggestedFix.params.envelopeIds).toEqual(['e1']);
    expect(of(ds({ drivers: [dx()], envelopes: [env({ reminders: { enabled: true, everyDays: 3, lastAt: ago(2 * HOUR) } })] }), 'esign_unsigned')).toHaveLength(0);
  });
  it('esign_viewed: opened but not signed, cleared once the signer is contacted', () => {
    const viewed = env({ status: 'viewed', recipients: [{ id: 'r1', name: 'Driver X', email: 'x@example.com', action: 'sign', order: 1, status: 'delivered', deliveredAt: ago(30 * HOUR), sentAt: ago(40 * HOUR), driverId: 'dX' }] });
    expect(one(ds({ drivers: [dx()], envelopes: [viewed] }), 'esign_viewed').suggestedFix.actionKind).toBe('call');
    const called = { ...dx(), activities: [{ id: 'c', type: 'call', title: 'Outbound call — Connected', at: ago(HOUR), user: 'Nina Patel' }] };
    expect(of(ds({ drivers: [called], envelopes: [viewed] }), 'esign_viewed')).toHaveLength(0);
  });
  it('esign_declined: declined with a reason and no follow-up (critical)', () => {
    const declined = env({ status: 'declined', declinedAt: ago(DAY), declineReason: 'Pay rate is not what we discussed.', recipients: [{ id: 'r1', name: 'Driver X', status: 'declined', declinedAt: ago(DAY), action: 'sign', order: 1, driverId: 'dX' }] });
    const i = one(ds({ drivers: [dx()], envelopes: [declined] }), 'esign_declined');
    expect(i.severity).toBe('critical'); expect(i.evidence[0]).toMatch(/Pay rate is not what we discussed/);
    expect(of(ds({ drivers: [dx()], envelopes: [declined, env({ id: 'e2', createdAt: ago(HOUR) })] }), 'esign_declined')).toHaveLength(0);
  });
  it('esign_expiring: expiring within the warning window without a recent reminder', () => {
    const exp = env({ expiresAt: ago(-2 * DAY) });
    const i = one(ds({ drivers: [dx()], envelopes: [exp] }), 'esign_expiring');
    expect(i.severity).toBe('critical');
    expect(of(ds({ drivers: [dx()], envelopes: [exp] }), 'esign_unsigned')).toHaveLength(0); // not double-reported
  });
});

describe('recruiter rules', () => {
  it('team_call_volume: below the recruiter’s own baseline', () => {
    const d = ds();
    d.facts.calls = [...spread(28 * 15, 35 * DAY, 7 * DAY, (at) => callF({ at, recruiterId: 'SP' })), ...spread(7 * 6, 7 * DAY, 0, (at) => callF({ at, recruiterId: 'SP' }))];
    const i = one(d, 'team_call_volume');
    expect(i.ownerId).toBe('SP'); expect(i.evidence[0]).toMatch(/6\.0 calls\/day.*15\.0\/day/);
  });
  it('team_overdue: overdue tasks and next steps per recruiter', () => {
    const t = { id: 't1', title: 'Verify CDL', assignee: 'NP', due: new Date(NOW - 4 * DAY).toISOString().slice(0, 10), status: 'todo', tags: [] };
    const i = one(ds({ tasks: [t], leads: [lead({ ownerId: 'NP', nextAction: { title: 'Call back', due: ago(2 * DAY), status: 'open' } })] }), 'team_overdue');
    expect(i.id).toBe('team_overdue:NP'); expect(i.severity).toBe('critical'); expect(i.title).toMatch(/2 overdue/);
    expect(i.suggestedFix.actionKind).toBe('notifyOwners');
  });
  it('team_notes: notes logged on fewer connected calls', () => {
    const d = ds();
    d.facts.calls = [...spread(30, 14 * DAY, 7 * DAY, (at) => callF({ at, recruiterId: 'DR', noted: true })), ...spread(30, 7 * DAY, 0, (at, k) => callF({ at, recruiterId: 'DR', noted: k % 3 === 0 }))];
    expect(one(d, 'team_notes').ownerId).toBe('DR');
  });
});

describe('active driver rules', () => {
  it('drv_checkins: a 7/30/45/90-day check-in past due', () => {
    const d = activeDriver({ activeStage: ACTIVE_STAGE.FIRST90, hireDate: ago(20 * DAY), checkIns: [{ day: 7, due: ago(13 * DAY), doneAt: null }, { day: 30, due: ago(-10 * DAY), doneAt: null }] });
    const i = one(ds({ drivers: [d] }), 'drv_checkins');
    expect(i.severity).toBe('critical'); expect(i.evidence[0]).toMatch(/day 7 check-in/);
  });
  it('drv_at_risk: at risk without a retention call', () => {
    const d = activeDriver({ activeStage: ACTIVE_STAGE.AT_RISK, riskReason: 'Pay', activeSince: ago(2 * DAY) });
    expect(one(ds({ drivers: [d] }), 'drv_at_risk').suggestedFix.actionKind).toBe('call');
    expect(of(ds({ drivers: [{ ...d, retentionCallAt: ago(DAY) }] }), 'drv_at_risk')).toHaveLength(0);
  });
  it('drv_negative_notes: pay / home time / quit / dispatcher in recent notes', () => {
    const d = activeDriver({ activities: [{ id: 'n', type: 'note', title: 'Note', detail: 'Unhappy with home time lately', at: ago(2 * DAY), user: 'Dana Reed' }] });
    const i = one(ds({ drivers: [d] }), 'drv_negative_notes');
    expect(i.evidence[0]).toMatch(/home time/i);
    expect(i.moreFixes?.[0].actionKind).toBe('markAtRisk');
    expect(of(ds({ drivers: [{ ...d, activeStage: ACTIVE_STAGE.AT_RISK, riskReason: 'Home time' }] }), 'drv_negative_notes')).toHaveLength(0);
    expect(of(ds({ drivers: [activeDriver({ activities: [{ id: 'n', type: 'note', detail: 'All good, loves the truck', at: ago(DAY) }] })] }), 'drv_negative_notes')).toHaveLength(0);
  });
  it('opp_winback: rehire-eligible former drivers not contacted in 30+ days', () => {
    const d = driver({ lifecycle: 'inactive', inactiveStage: INACTIVE_STAGE.INACTIVE, rehireEligible: true, quitReason: 'Pay', lastContactAt: ago(40 * DAY), inactiveSince: ago(40 * DAY) });
    const i = one(ds({ drivers: [d] }), 'opp_winback');
    expect(i.severity).toBe('opportunity'); expect(i.suggestedFix.actionKind).toBe('smsDrafts');
    expect(of(ds({ drivers: [{ ...d, lastContactAt: ago(5 * DAY) }] }), 'opp_winback')).toHaveLength(0);
  });
});

describe('data & system rules', () => {
  it('data_missing_fields: open records missing key fields', () => {
    const i = one(ds({ leads: [lead({ name: 'No Email', email: '' })] }), 'data_missing_fields');
    expect(i.evidence[1]).toMatch(/No Email: no email/);
  });
  it('data_phone: demo mode (warning) and a RingCentral load failure (critical)', () => {
    expect(one(ds({ phone: { mode: 'demo', status: 'off' } }), 'data_phone').severity).toBe('warning');
    expect(one(ds({ phone: { mode: 'ringcentral', status: 'error', error: 'Client ID rejected' } }), 'data_phone').severity).toBe('critical');
    expect(of(ds(), 'data_phone')).toHaveLength(0);
  });
  it('data_tasks_overdue: overdue tasks across the team', () => {
    const due = new Date(NOW - 2 * DAY).toISOString().slice(0, 10);
    const tasks = ['NP', 'DR', 'JM'].map((a, k) => ({ id: 'o' + k, title: 'Task ' + k, assignee: a, due, status: 'todo', tags: [] }));
    expect(one(ds({ tasks }), 'data_tasks_overdue').evidence[0]).toMatch(/Nina Patel 1/);
    expect(of(ds({ tasks: tasks.slice(0, 2) }), 'data_tasks_overdue')).toHaveLength(0);
    expect(of(ds({ tasks: tasks.map((t) => ({ ...t, status: 'complete' })) }), 'data_tasks_overdue')).toHaveLength(0);
  });
});
