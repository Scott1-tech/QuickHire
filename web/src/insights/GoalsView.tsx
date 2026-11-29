/* Goals & pacing: editable monthly hire goal, month-to-date count, projected
   month-end at the current pace, the gap and the biggest contributing factor;
   optional per-recruiter goals and real source spend for cost-per-hire. */
import React from 'react';
import { Hover } from '../lib/dc';
import { Input, primaryBtn } from '../esign/ui';
import { RECRUITERS } from '../pipes/stages';
import { pacing, DIMENSIONS, SOURCE_LABELS, type Pacing } from './metrics';
import { EXAMPLE_SPEND } from './example';
import { PacingChart, StatusBadge } from './charts';
import { actions, type InsightsState } from './state';
import type { Dataset } from './types';
import { Section, ExampleChip, T } from './ui';
import { monthLabel } from './util';

export const paceTone = (p: Pacing) => (p.status === 'on_track' ? 'good' : p.status === 'at_risk' ? 'warning' : 'critical') as 'good' | 'warning' | 'critical';
export const paceLabel = (p: Pacing) => (p.status === 'on_track' ? 'On track' : p.status === 'at_risk' ? 'Slightly behind' : 'Behind pace');

export default function GoalsView({ ds, state, narrow, onToast }: { ds: Dataset; state: InsightsState; narrow: boolean; onToast: (t: string, k?: string) => void }) {
  const goal = state.goals.monthly;
  const p = React.useMemo(() => pacing(ds.facts, ds.now, goal), [ds, goal]);
  const [draft, setDraft] = React.useState(String(goal));
  React.useEffect(() => setDraft(String(goal)), [goal]);
  const save = () => { const n = Number(draft); if (!isFinite(n) || n < 1) { onToast('Enter a goal of at least 1 hire', 'warning'); return; } actions.setGoal(n); onToast(`Monthly goal set to ${Math.round(n)} hires`, 'success'); };
  const factorDim = p.factor ? DIMENSIONS.find((d) => d.key === p.factor!.dim)?.label.toLowerCase() : '';
  const stat = (label: string, value: React.ReactNode, sub?: React.ReactNode) => <div style={{ minWidth: 0 }}><div style={{ fontSize: 12, color: T.muted, fontWeight: 600 }}>{label}</div><div style={{ fontSize: 24, fontWeight: 700, letterSpacing: '-0.02em', fontVariantNumeric: 'tabular-nums', marginTop: 4 }}>{value}</div>{sub && <div style={{ fontSize: 11.5, color: T.faint, marginTop: 2 }}>{sub}</div>}</div>;
  return <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
    <Section title={`${monthLabel(ds.now)} hiring goal`} desc="Projection = hires so far ÷ days elapsed × days in the month." right={<div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>{p.ex > 0 && <ExampleChip />}<StatusBadge tone={paceTone(p)} label={paceLabel(p)} /></div>}>
      <form onSubmit={(e) => { e.preventDefault(); save(); }} style={{ display: 'flex', alignItems: 'flex-end', gap: 10, flexWrap: 'wrap', marginBottom: 16 }}>
        <label style={{ display: 'block' }}><div style={{ fontSize: 11.5, fontWeight: 700, color: T.faint, letterSpacing: '0.03em', textTransform: 'uppercase', marginBottom: 6 }}>Monthly hire goal</div>
          <Input data-testid="goal-input" type="number" min={1} max={9999} value={draft} onChange={(e: any) => setDraft(e.target.value)} style={{ width: 120 }} /></label>
        <Hover as="button" type="submit" data-testid="goal-save" disabled={String(goal) === draft} style={{ ...primaryBtn, opacity: String(goal) === draft ? 0.5 : 1 }} hover={{ background: '#0066D6' }}>Save goal</Hover>
      </form>
      <div style={{ display: 'grid', gridTemplateColumns: narrow ? '1fr 1fr' : 'repeat(4, minmax(0,1fr))', gap: 16, marginBottom: 16 }} data-testid="pacing-stats">
        {stat('Hires so far', p.count, `${p.prevSameDay} at this point last month`)}
        {stat('Projected month-end', p.projected, `goal ${p.goal}`)}
        {stat(p.gap >= 0 ? 'Gap to goal' : 'Ahead of goal', Math.abs(p.gap), p.gap > 0 && p.perDayNeeded != null ? `${p.perDayNeeded.toFixed(1)} hires/day needed · ${p.remainingDays}d left` : 'at the current pace')}
        {stat('Last month', p.prevTotal, 'total hires')}
      </div>
      <PacingChart daily={p.daily} goal={p.goal} />
      {p.factor && <div style={{ marginTop: 12, fontSize: 13, lineHeight: 1.5, padding: '10px 12px', background: '#F7F7F9', borderRadius: 10 }} data-testid="pacing-factor">
        <b>Biggest contributing factor:</b> {factorDim} <b>{p.factor.label}</b> — {p.factor.cur} hire{p.factor.cur === 1 ? '' : 's'} vs {p.factor.prev} at this point last month ({p.factor.contribution > 0 ? '+' : ''}{p.factor.contribution}).
      </div>}
    </Section>

    <div style={{ display: 'grid', gridTemplateColumns: narrow ? '1fr' : 'minmax(0,1fr) minmax(0,1fr)', gap: 16, alignItems: 'start' }}>
      <Section title="Recruiter goals (optional)" desc="Each recruiter’s month-to-date hires and pace against their own goal.">
        {RECRUITERS.map((r) => <RecruiterGoal key={r.id} id={r.id} name={r.name} ds={ds} goal={state.goals.perRecruiter[r.id]} />)}
      </Section>
      <Section title="Monthly source spend" desc="Used for cost per hire. Until you enter a value, the example amount (grey) is used and labelled.">
        {Object.keys(EXAMPLE_SPEND).map((k) => <SpendRow key={k} source={k} value={state.spend[k]} />)}
      </Section>
    </div>
  </div>;
}

function RecruiterGoal({ id, name, ds, goal }: { id: string; name: string; ds: Dataset; goal?: number }) {
  const [v, setV] = React.useState(goal ? String(goal) : '');
  React.useEffect(() => setV(goal ? String(goal) : ''), [goal]);
  const p = React.useMemo(() => pacing(ds.facts, ds.now, goal || 1, (h) => h.recruiterId === id), [ds, goal, id]);
  return <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 0', borderTop: `1px solid ${T.hair}`, flexWrap: 'wrap' }}>
    <span style={{ flex: 1, minWidth: 120, fontSize: 13.5, fontWeight: 600 }}>{name}</span>
    <span style={{ fontSize: 12.5, color: T.muted, minWidth: 120 }}>{p.count} so far · projected {p.projected}</span>
    {goal ? <StatusBadge tone={paceTone(p)} label={paceLabel(p)} /> : null}
    <Input aria-label={`${name} monthly goal`} type="number" min={0} placeholder="Goal" value={v} onChange={(e: any) => setV(e.target.value)} onBlur={() => actions.setRecruiterGoal(id, v === '' ? null : Number(v))} style={{ width: 80, height: 32 }} />
  </div>;
}

function SpendRow({ source, value }: { source: string; value?: number }) {
  const [v, setV] = React.useState(value != null ? String(value) : '');
  React.useEffect(() => setV(value != null ? String(value) : ''), [value]);
  return <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 0', borderTop: `1px solid ${T.hair}` }}>
    <span style={{ flex: 1, fontSize: 13.5, fontWeight: 600 }}>{SOURCE_LABELS[source] || source}</span>
    <span style={{ fontSize: 12.5, color: T.faint }}>$</span>
    <Input aria-label={`${SOURCE_LABELS[source] || source} monthly spend`} type="number" min={0} placeholder={String(EXAMPLE_SPEND[source])} value={v} onChange={(e: any) => setV(e.target.value)} onBlur={() => actions.setSpend(source, v === '' ? null : Number(v))} style={{ width: 110, height: 32 }} />
  </div>;
}
