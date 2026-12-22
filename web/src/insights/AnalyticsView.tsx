/* Analytics: root-cause breakdown for metric changes (by source, recruiter,
   carrier, position, state — the segment explaining most of the change is
   highlighted), weekly hires (real vs example), source economics and the
   current funnel. */
import { Btn } from '../esign/ui';
import React from 'react';
import { recruiterName } from '../pipes/stages';
import { fmtDuration } from '../pipes/lifecycle';
import { svc as recruitSvc } from '../recruit/store';
import { callNumber } from '../phone/store';
import { goodLeadsWaiting, segmentLabel, rootCause, weeklyHires, sourceTable, stageCounts, METRICS, DIMENSIONS, fmtValue, type MetricKey, type DimKey } from './metrics';
import { PairedBars, Columns, CUR } from './charts';
import { Segmented } from '../esign/ui';
import type { Dataset } from './types';
import { Section, ExampleChip, T, Icon } from './ui';
import { pct } from './util';

const usd = (n: number | null) => (n == null ? '—' : `$${Math.round(n).toLocaleString('en-US')}`);

export function RootCauseCard({ ds, narrow, initialMetric = 'hires' }: { ds: Dataset; narrow: boolean; initialMetric?: MetricKey }) {
  const [metric, setMetric] = React.useState<MetricKey>(initialMetric);
  const best = React.useMemo(() => {
    // open on the dimension that explains most of the change
    let pick: DimKey = 'source'; let mag = -1;
    for (const d of DIMENSIONS) { const rc = rootCause(ds.facts, metric, d.key, ds.now); const c = Math.abs(rc.top?.excess || 0); if (c > mag) { mag = c; pick = d.key; } }
    return pick;
  }, [ds, metric]);
  const [dim, setDim] = React.useState<DimKey | null>(null);
  const active = dim || best;
  const rc = React.useMemo(() => rootCause(ds.facts, metric, active, ds.now), [ds, metric, active]);
  const m = METRICS.find((x) => x.key === metric)!;
  const fmt = rc.kind === 'count' ? 'int' : 'pct';
  const v = (x: number | null) => fmtValue(x, fmt);
  const delta = rc.delta == null ? null : rc.kind === 'count' ? Math.round(rc.delta) : Math.round(rc.delta * 100);
  const ex = rc.cur.ex + rc.prev.ex > 0;
  const dimLabel = DIMENSIONS.find((d) => d.key === active)!.label;
  return <Section title="Root-cause breakdown" desc={m.period} right={ex ? <ExampleChip /> : undefined}>
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', marginBottom: 14 }}>
      <Segmented value={metric} onChange={(x: MetricKey) => { setMetric(x); setDim(null); }} options={METRICS.map((x) => ({ value: x.key, label: x.label }))} size="sm" />
    </div>
    <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }} data-testid="rootcause-headline">
      <span style={{ fontSize: 28, fontWeight: 700, letterSpacing: '-0.02em', fontVariantNumeric: 'tabular-nums' }}>{v(rc.cur.v)}</span>
      <span style={{ fontSize: 13, color: T.muted }}>vs {v(rc.prev.v)} previous</span>
      {delta != null && delta !== 0 && <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 13, fontWeight: 650, color: delta < 0 ? '#b42828' : '#0a7a1c' }}><Icon name={delta < 0 ? 'alert' : 'trendingUp'} size={13} />{delta > 0 ? '+' : ''}{delta}{rc.kind === 'rate' ? ' pts' : ''}</span>}
    </div>
    <div style={{ fontSize: 13, color: T.text, marginTop: 6, lineHeight: 1.5 }}>
      {rc.top ? <>Biggest factor by {dimLabel.toLowerCase()}: <b>{rc.top.label}</b> ({v(rc.top.prev)} → {v(rc.top.cur)}) explains <b>{Math.min(100, Math.round((rc.topShare || 0) * 100))}%</b> of the change.</>
        : rc.delta === 0 ? 'No change between the two periods.' : `No single ${dimLabel.toLowerCase()} explains most of the change.`}
      <span style={{ color: T.faint }}> · {rc.cur.n} vs {rc.prev.n} {metric === 'hires' ? 'hires' : metric === 'qualified' ? 'leads' : 'calls'}</span>
    </div>
    <div role="tablist" aria-label="Breakdown dimension" style={{ display: 'flex', gap: 6, flexWrap: 'wrap', margin: '14px 0 10px' }}>
      {DIMENSIONS.map((d) => { const on = active === d.key; return <button key={d.key} type="button" role="tab" aria-selected={on} onClick={() => setDim(d.key)} style={{ height: 28, padding: '0 11px', borderRadius: 999, border: `1px solid ${on ? 'rgba(37,125,224,0.45)' : 'rgba(0,0,0,0.1)'}`, background: on ? 'rgba(37,125,224,0.08)' : '#fff', color: on ? '#1757ac' : T.muted, fontSize: 12, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}>{d.label}{best === d.key && <span title="Explains the most" style={{ marginLeft: 5, color: CUR }}>●</span>}</button>; })}
    </div>
    {rc.segments.length ? <PairedBars rows={rc.segments.slice(0, 8).map((s) => ({ label: s.label, value: s.cur, prev: s.prev, highlight: s === rc.top, note: rc.kind === 'count' ? `Change ${s.contribution > 0 ? '+' : ''}${Math.round(s.contribution)}` : `Effect on the overall rate ${s.contribution > 0 ? '+' : ''}${Math.round(s.contribution * 100)} pts (${s.curN} vs ${s.prevN})` }))} fmt={fmt} legend={['This period', 'Previous period']} labelWidth={narrow ? 92 : 140} />
      : <div style={{ fontSize: 13, color: T.muted }}>No data in either period yet.</div>}
    <div style={{ fontSize: 11.5, color: T.faint, marginTop: 10, lineHeight: 1.5 }}>{rc.kind === 'count' ? 'Each segment’s change in count adds up to the total change.' : 'Each segment’s effect = its qualifying count ÷ all records, this period minus previous; the effects add up to the total rate change.'}</div>
  </Section>;
}

export default function AnalyticsView({ ds, spend, narrow }: { ds: Dataset; spend: Record<string, number>; narrow: boolean }) {
  const weeks = React.useMemo(() => weeklyHires(ds.facts, ds.now, 8), [ds]);
  const sources = React.useMemo(() => sourceTable(ds.facts, ds.now, spend), [ds, spend]);
  const waiting = React.useMemo(() => goodLeadsWaiting(ds.facts), [ds]);
  const funnel = React.useMemo(() => stageCounts(ds), [ds]);
  const anyEx = weeks.some((w) => w.ex > 0);
  const th: React.CSSProperties = { textAlign: 'right', fontSize: 11, fontWeight: 650, color: T.faint, letterSpacing: '0.03em', textTransform: 'uppercase', padding: '8px 10px', whiteSpace: 'nowrap', borderBottom: `1px solid ${T.hair}` };
  const td: React.CSSProperties = { textAlign: 'right', fontSize: 13, padding: '10px', borderBottom: `1px solid ${T.hair}`, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' };
  const cheapest = sources.filter((s) => s.costPerHire != null && s.spend > 0).sort((a, b) => (a.costPerHire as number) - (b.costPerHire as number))[0];
  return <div style={{ display: 'grid', gridTemplateColumns: narrow ? '1fr' : 'minmax(0,1.15fr) minmax(0,1fr)', gap: 16, alignItems: 'start' }}>
    <RootCauseCard ds={ds} narrow={narrow} />
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16, minWidth: 0 }}>
      <Section title="Hires per week" desc="Last 8 weeks, by hire date" right={anyEx ? <ExampleChip /> : undefined}>
        <Columns data={weeks.map((w) => ({ label: new Date(w.from).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }), parts: [w.count - w.ex, w.ex], tip: `Week of ${new Date(w.from).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}` }))} stackLabels={anyEx ? ['Real hires', 'Example data'] : undefined} />
      </Section>
      <Section title="Open records by stage" desc="Where every open lead and driver sits right now">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {funnel.map((p) => { const max = Math.max(1, ...p.stages.map((s) => s.count)); return <div key={p.pipe}>
            <div style={{ fontSize: 12, fontWeight: 650, marginBottom: 4 }}>{p.label}</div>
            {p.stages.map((s) => <div key={s.name} title={`${s.name}: ${s.count}`} style={{ display: 'flex', alignItems: 'center', gap: 8, height: 20, fontSize: 12 }}>
              <span style={{ width: narrow ? 104 : 132, flex: 'none', color: T.muted, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{s.name}</span>
              <span style={{ flex: 1, minWidth: 0, borderLeft: `1px solid ${T.hair}` }}><span style={{ display: 'block', height: 8, width: `${(s.count / max) * 100}%`, minWidth: s.count ? 2 : 0, background: CUR, borderRadius: '0 4px 4px 0' }} /></span>
              <span style={{ width: 22, textAlign: 'right', fontVariantNumeric: 'tabular-nums', fontWeight: 600 }}>{s.count}</span>
            </div>)}
          </div>; })}
        </div>
      </Section>
    </div>
    <Section title="Good leads nobody has contacted" desc="High-quality leads still waiting for a first call, text or email. Longest wait first." style={{ gridColumn: narrow ? undefined : '1 / -1' }} pad={0}>
      <div data-testid="good-waiting">{!waiting.length && <div style={{ padding: '16px 18px', fontSize: 13, color: T.muted }}>None right now.</div>}
        {waiting.slice(0, 10).map((l) => { const lead = recruitSvc.lead(l.id); return <div key={l.id} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 18px', borderTop: `1px solid ${T.hair}` }}>
          <span style={{ flex: 1, minWidth: 0 }}><b style={{ fontSize: 13.5, fontWeight: 650 }}>{l.name}</b><span style={{ display: 'block', fontSize: 12, color: T.muted }}>{segmentLabel('source', l.source)} · {recruiterName(l.ownerId)} · waiting {fmtDuration((ds.now - l.createdAt) / 6e4)}</span></span>
          {lead?.phone && <Btn size="sm" icon="phone" onClick={() => callNumber(lead.phone, { recordId: l.id, kind: 'lead', name: l.name })}>Call</Btn>}
        </div>; })}</div>
    </Section>
    <Section title="Source performance" desc={<>Last 30 days. Cost per hire = spend ÷ hires.{cheapest ? <> Cheapest right now: <b>{cheapest.label}</b> at {usd(cheapest.costPerHire)}.</> : null} Edit spend on the Goals tab.</>} style={{ gridColumn: narrow ? undefined : '1 / -1' }} pad={0}>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 620 }} data-testid="source-table">
          <thead><tr><th style={{ ...th, textAlign: 'left', paddingLeft: 18 }}>Source</th><th style={th}>Leads</th><th style={th} title="Share of leads we know enough about that are rated High quality">High quality</th><th style={th}>Qualified</th><th style={th}>Applications</th><th style={th}>Hires</th><th style={th}>Spend</th><th style={{ ...th, paddingRight: 18 }}>Cost / hire</th></tr></thead>
          <tbody>{sources.map((s) => <tr key={s.key}>
            <td style={{ ...td, textAlign: 'left', paddingLeft: 18, fontWeight: 600 }}>{s.label}{s.ex && <span style={{ marginLeft: 8 }}><ExampleChip title={s.spendExample ? 'Spend is an example amount until you enter real spend on the Goals tab; counts may include example history.' : undefined} /></span>}</td>
            <td style={td}>{s.leads}</td><td style={td}>{pct(s.highQuality.v)}</td><td style={td}>{pct(s.qualified.v)}</td><td style={td}>{s.applications}</td><td style={td}>{s.hires}</td>
            <td style={{ ...td, color: s.spendExample ? T.muted : T.text }}>{usd(s.spend)}</td><td style={{ ...td, paddingRight: 18, fontWeight: 650 }}>{usd(s.costPerHire)}</td>
          </tr>)}</tbody>
        </table>
      </div>
    </Section>
  </div>;
}
