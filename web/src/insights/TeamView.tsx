/* Team performance: a five-layer scorecard per recruiter (activity, speed,
   quality, outcomes, pipeline hygiene) compared with their own previous
   period, a transparent leaderboard, trend sparklines, constructive coaching
   flags and CSV export. Recruiters and managers see the same numbers. */
import React from 'react';
import { Segmented, Btn } from '../esign/ui';
import { scorecards, leaderboard, scorecardsCsv, fmtValue, type Scorecard } from './metrics';
import { Sparkline, CUR } from './charts';
import type { Dataset } from './types';
import { card, Section, ExampleChip, Delta, Person, T, Icon } from './ui';
import { toCsv } from './util';

export function downloadCsv(name: string, rows: string[][]) {
  const blob = new Blob([toCsv(rows)], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function TeamView({ ds, narrow, onToast }: { ds: Dataset; narrow: boolean; onToast: (t: string, kind?: string) => void }) {
  const [days, setDays] = React.useState<7 | 30>(7);
  const cards = React.useMemo(() => scorecards(ds, ds.now, days), [ds, days]);
  const ranked = leaderboard(cards);
  const anyEx = cards.some((c) => c.layers.some((l) => l.metrics.some((m) => m.ex)));
  const exportCsv = () => { downloadCsv(`quickhire-team-scorecards-${days}d.csv`, scorecardsCsv(cards, days)); onToast('Scorecards exported · CSV downloaded', 'success'); };
  return <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
      <Segmented value={days} onChange={(v: 7 | 30) => setDays(v)} options={[{ value: 7, label: 'Last 7 days' }, { value: 30, label: 'Last 30 days' }]} size="sm" />
      {anyEx && <ExampleChip />}
      <div style={{ flex: 1 }} />
      <Btn icon="download" size="sm" onClick={exportCsv} data-testid="export-csv">Export CSV</Btn>
    </div>
    <Section title="Leaderboard" desc="Ranked by hires, then applications, then connect rate. Everyone sees the same numbers — nothing is hidden or weighted." pad={0}>
      <div>{ranked.map((c, i) => {
        const g = (k: string) => c.layers.flatMap((l) => l.metrics).find((m) => m.key === k)!;
        return <div key={c.id} data-testid="leader-row" style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 18px', borderTop: i ? `1px solid ${T.hair}` : 'none', flexWrap: narrow ? 'wrap' : 'nowrap' }}>
          <span style={{ width: 22, fontSize: 13, fontWeight: 700, color: T.faint }}>{i + 1}</span>
          <Person id={c.id} name={c.name} size={28} />
          <span style={{ flex: 1, minWidth: 110, fontSize: 13.5, fontWeight: 650 }}>{c.name}</span>
          {(['hires', 'apps', 'connect'] as const).map((k) => { const m = g(k); const unit = k === 'hires' ? (m.value === 1 ? 'hire' : 'hires') : k === 'apps' ? (m.value === 1 ? 'application' : 'applications') : 'connect rate'; return <span key={k} style={{ width: narrow ? 'auto' : 120, fontSize: 12, color: T.muted }}><b style={{ color: T.text, fontSize: 14, fontVariantNumeric: 'tabular-nums' }}>{fmtValue(m.value, m.fmt)}</b> {unit}</span>; })}
          {!narrow && <Sparkline values={c.spark.calls} label={`${c.name}: outbound calls per day`} fmt="int" />}
        </div>;
      })}</div>
    </Section>
    <div style={{ display: 'grid', gridTemplateColumns: narrow ? '1fr' : 'repeat(auto-fit, minmax(360px, 1fr))', gap: 16 }}>
      {ranked.map((c) => <ScorecardCard key={c.id} c={c} days={days} narrow={narrow} />)}
    </div>
  </div>;
}

function ScorecardCard({ c, days, narrow }: { c: Scorecard; days: number; narrow: boolean }) {
  return <article data-testid="scorecard" style={{ ...card, padding: narrow ? 14 : 18, minWidth: 0 }}>
    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
      <Person id={c.id} name={c.name} size={34} />
      <div style={{ flex: 1, minWidth: 0 }}><div style={{ fontSize: 15, fontWeight: 700 }}>{c.name}</div><div style={{ fontSize: 12, color: T.muted }}>vs their own previous {days} days</div></div>
    </div>
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 12, marginTop: 12 }}>
      {[['Calls / day, 14 days', c.spark.calls, 'int'], ['Connect %, 14 days', c.spark.connect, 'pct']].map(([label, vals, f]) => <div key={label as string} style={{ minWidth: 0 }}>
        <div style={{ fontSize: 11, color: T.muted, marginBottom: 2 }}>{label as string}</div>
        <Sparkline values={vals as (number | null)[]} label={`${c.name}: ${label}`} fmt={f as any} color={CUR} width={120} />
      </div>)}
    </div>
    {c.layers.map((l) => <div key={l.key} style={{ marginTop: 14 }}>
      <div style={{ fontSize: 10.5, fontWeight: 700, color: T.faint, letterSpacing: '0.06em', textTransform: 'uppercase', marginBottom: 6 }}>{l.label}</div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))', gap: 8 }}>
        {l.metrics.map((m) => <div key={m.key} title={m.hint || m.label} style={{ padding: '8px 10px', borderRadius: 9, background: '#F7F7F9', minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 11.5, color: T.muted, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{m.label}{m.ex && <span title="Includes example data" style={{ fontSize: 9, fontWeight: 700, color: '#8a5a00' }}>EX</span>}</div>
          <div style={{ fontSize: 17, fontWeight: 700, fontVariantNumeric: 'tabular-nums', marginTop: 2 }}>{fmtValue(m.value, m.fmt)}</div>
          <Delta value={m.value} prev={m.prev} better={m.better} fmt={(n) => fmtValue(n, m.fmt)} />
        </div>)}
      </div>
    </div>)}
    {c.flags.length > 0 && <div style={{ marginTop: 14, display: 'flex', flexDirection: 'column', gap: 6 }} data-testid="coaching">
      {c.flags.map((f, k) => <div key={k} style={{ display: 'flex', gap: 8, padding: '8px 10px', borderRadius: 9, background: f.tone === 'win' ? 'rgba(10,172,35,0.07)' : 'rgba(37,125,224,0.06)', fontSize: 12.5, lineHeight: 1.45 }}>
        <Icon name={f.tone === 'win' ? 'trendingUp' : 'message'} size={14} style={{ color: f.tone === 'win' ? '#0a7a1c' : '#1757ac', marginTop: 2 }} />
        <span><b style={{ fontWeight: 650 }}>{f.tone === 'win' ? 'Win · ' : 'Coaching · '}</b>{f.text}</span>
      </div>)}
    </div>}
  </article>;
}
