import { describe, it, expect } from 'vitest';
import { classify, answer, compactSummary, SUGGESTED } from './answer';
import { runRules } from './rules';
import { ds, lead, NOW, DAY } from './testkit';

describe('Ask Anna — intent matching', () => {
  it('maps the common questions to intents', () => {
    expect(classify('Why did hires drop this month?')).toMatchObject({ intent: 'drop', metric: 'hires' });
    expect(classify('why is our qualified rate down')).toMatchObject({ intent: 'drop', metric: 'qualified' });
    expect(classify('Connect rate fell — why?')).toMatchObject({ intent: 'drop', metric: 'connect' });
    expect(classify('Which source gives the cheapest hires?').intent).toBe('source');
    expect(classify('Who has overdue follow-ups?').intent).toBe('overdue');
    expect(classify('Are we on track for our hiring goal?').intent).toBe('goal');
    expect(classify('Which drivers are at risk?').intent).toBe('at_risk');
    expect(classify('How does the team compare this week?').intent).toBe('recruiters');
    expect(classify('How is Dana doing?')).toMatchObject({ intent: 'recruiters', recruiter: 'DR' });
    expect(classify('what is our speed to lead').intent).toBe('speed');
    expect(classify('what needs attention today').intent).toBe('issues');
    expect(classify('hello').intent).toBe('help');
  });
});

describe('Ask Anna — answers carry numbers, a chart or records, and evidence', () => {
  const d = ds({ leads: [lead({ ownerId: 'NP', nextAction: { title: 'Call back', due: new Date(NOW - 2 * DAY).toISOString(), status: 'open' } })] }, { exampleHistory: true });
  const ctx = { ds: d, issues: runRules(d), goal: 12, spend: {}, now: NOW };
  it('explains a hires drop with the segment that explains most of it', () => {
    const a = answer('Why did hires drop this month?', ctx);
    expect(a.intent).toBe('drop');
    expect(a.text).toMatch(/Ad campaign/);
    expect(a.chart?.rows.find((r) => r.highlight)?.label).toBe('Ad campaign');
    expect(a.example).toBe(true);
    expect(a.evidence.length).toBeGreaterThan(0);
  });
  it('names the cheapest source by cost per hire and ignores zero-spend sources', () => {
    const a = answer('Which source gives the cheapest hires?', ctx);
    expect(a.chart?.fmt).toBe('usd');
    expect(a.chart?.rows.every((r) => (r.value || 0) > 0)).toBe(true);
    expect(a.text).toMatch(/cheapest hires: \$/);
    const worst = answer('Which source is the most expensive?', ctx);
    expect(worst.title).toBe('Most expensive source');
  });
  it('lists overdue follow-ups by recruiter with the records', () => {
    const a = answer('Who has overdue follow-ups?', ctx);
    expect(a.text).toMatch(/Nina Patel has 1 overdue follow-up/);
    expect(a.records?.length).toBeGreaterThan(0);
  });
  it('reports goal pacing with a projection', () => {
    const a = answer('Are we on track for our hiring goal?', ctx);
    expect(a.text).toMatch(/goal of 12/); expect(a.text).toMatch(/finish around \d+/);
    expect(a.chart?.rows.map((r) => r.label)).toContain('Projected');
  });
  it('compares recruiters with a visible ranking rule', () => {
    const a = answer('How does the team compare this week?', ctx);
    expect(a.text).toMatch(/Ranked by hires, then applications, then connect rate/);
    expect(a.chart?.legend).toEqual(['Last 7 days', 'Previous 7 days']);
  });
  it('falls back to help with suggestions', () => {
    const a = answer('tell me a joke', ctx);
    expect(a.intent).toBe('help'); expect(a.suggestions).toEqual(SUGGESTED);
  });
  it('builds a compact JSON summary for the backend', () => {
    const s = compactSummary(ctx);
    expect(s.goal.monthly).toBe(12);
    expect(s.changes.hires.top?.segment).toBe('Ad campaign');
    expect(s.recruiters).toHaveLength(3);
    expect(JSON.stringify(s).length).toBeLessThan(20_000);
  });
});
