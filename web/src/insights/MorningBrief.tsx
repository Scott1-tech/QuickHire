/* Morning brief card: yesterday's numbers vs the 7-day average, today's top 3
   issues and wins. `MorningBriefCard` is presentational; `MorningBrief` is a
   self-contained version the Dashboard can drop in (it runs the engine). */
import React from 'react';
import { Hover } from '../lib/dc';
import { morningBrief, type Brief } from './brief';
import { SEVERITY_META } from './config';
import { useInsightsEngine } from './useEngine';
import { card, ExampleChip, T, Icon } from './ui';

const fmt = (v: number | null, f: 'int' | 'pct') => (v == null ? '—' : f === 'pct' ? `${Math.round(v * 100)}%` : String(Math.round(v)));

export function MorningBriefCard({ brief, narrow, onOpenIssue, onOpenInsights }: { brief: Brief; narrow?: boolean; onOpenIssue?: (id: string) => void; onOpenInsights?: () => void }) {
  const [collapsed, setCollapsed] = React.useState(false);
  const day = new Date(brief.date).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' });
  const anyEx = brief.numbers.some((n) => n.ex);
  return <section data-testid="morning-brief" style={{ ...card, padding: narrow ? 14 : 18 }} aria-label="Morning brief">
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
      <span style={{ width: 30, height: 30, borderRadius: 9, background: 'rgba(242,166,0,0.14)', color: '#a36f00', display: 'flex', alignItems: 'center', justifyContent: 'center', flex: 'none' }}><Icon name="smile" size={16} /></span>
      <div style={{ flex: 1, minWidth: 160 }}>
        <div style={{ fontSize: 15, fontWeight: 700 }}>Morning brief</div>
        <div style={{ fontSize: 12, color: T.muted }}>Yesterday ({day}) vs the 7 days before{brief.criticalCount ? ` · ${brief.criticalCount} critical issue${brief.criticalCount === 1 ? '' : 's'} open` : ''}</div>
      </div>
      {anyEx && <ExampleChip />}
      {onOpenInsights && <Hover as="button" type="button" onClick={onOpenInsights} style={{ border: 'none', background: 'transparent', color: '#0066CC', fontSize: 12.5, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }} hover={{ textDecoration: 'underline' }}>Open Insights</Hover>}
      <button type="button" aria-expanded={!collapsed} onClick={() => setCollapsed((c) => !c)} style={{ border: 'none', background: 'transparent', color: T.muted, fontSize: 12.5, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}>{collapsed ? 'Show' : 'Hide'}</button>
    </div>
    {!collapsed && <>
      <div style={{ display: 'grid', gridTemplateColumns: narrow ? 'repeat(2, minmax(0,1fr))' : 'repeat(auto-fit, minmax(118px, 1fr))', gap: 8, marginTop: 14 }}>
        {brief.numbers.map((n) => {
          const d = n.value != null && n.avg != null ? n.value - n.avg : null;
          const good = d == null ? null : n.better === 'up' ? d >= 0 : d <= 0;
          return <div key={n.key} title={`7-day average: ${fmt(n.avg, n.fmt === 'pct' ? 'pct' : 'int')}${n.ex ? ' · includes example data' : ''}`} style={{ padding: '9px 11px', borderRadius: 10, background: '#F7F7F9', minWidth: 0 }}>
            <div style={{ fontSize: 11.5, color: T.muted, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{n.label}</div>
            <div style={{ fontSize: 19, fontWeight: 700, fontVariantNumeric: 'tabular-nums', marginTop: 2 }}>{fmt(n.value, n.fmt)}</div>
            <div style={{ fontSize: 11, color: d == null || Math.abs(d) < (n.fmt === 'pct' ? 0.01 : 0.5) ? T.faint : good ? '#0a7a1c' : '#b42828', whiteSpace: 'nowrap' }}>{n.avg == null ? 'no history' : `avg ${n.fmt === 'pct' ? fmt(n.avg, 'pct') : n.avg.toFixed(1).replace(/\.0$/, '')}`}</div>
          </div>;
        })}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: narrow ? '1fr' : 'minmax(0,1.3fr) minmax(0,1fr)', gap: 16, marginTop: 16 }}>
        <div>
          <div style={{ fontSize: 10.5, fontWeight: 700, color: T.faint, letterSpacing: '0.06em', textTransform: 'uppercase', marginBottom: 8 }}>Top 3 today</div>
          {brief.top.length === 0 && <div style={{ fontSize: 13, color: T.muted }}>Nothing urgent — nice.</div>}
          <ol style={{ margin: 0, padding: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 6 }}>
            {brief.top.map((i, k) => { const m = SEVERITY_META[i.severity]; return <li key={i.id}>
              <Hover as="button" type="button" onClick={() => onOpenIssue?.(i.id)} style={{ display: 'flex', alignItems: 'flex-start', gap: 8, width: '100%', textAlign: 'left', border: 'none', background: 'transparent', padding: '6px 8px', borderRadius: 8, cursor: onOpenIssue ? 'pointer' : 'default', fontFamily: 'inherit' }} hover={onOpenIssue ? { background: 'rgba(0,0,0,0.035)' } : {}}>
                <span style={{ fontSize: 12, fontWeight: 700, color: T.faint, width: 14, marginTop: 1 }}>{k + 1}</span>
                <Icon name={m.icon} size={14} style={{ color: m.color, marginTop: 2 }} />
                <span style={{ minWidth: 0 }}><span style={{ fontSize: 13, fontWeight: 650, color: T.text }}>{i.title}</span><span style={{ display: 'block', fontSize: 12, color: T.muted, marginTop: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: narrow ? 'normal' : 'nowrap' }}>{m.label} · {i.evidence[0]}</span></span>
              </Hover>
            </li>; })}
          </ol>
        </div>
        <div>
          <div style={{ fontSize: 10.5, fontWeight: 700, color: T.faint, letterSpacing: '0.06em', textTransform: 'uppercase', marginBottom: 8 }}>Wins</div>
          {brief.wins.length === 0 && <div style={{ fontSize: 13, color: T.muted }}>No wins logged yet today.</div>}
          <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 6 }}>
            {brief.wins.map((w, k) => <li key={k} style={{ display: 'flex', gap: 8, fontSize: 12.5, lineHeight: 1.45, padding: '6px 0' }}><Icon name="checkCircle" size={14} style={{ color: '#0aac23', marginTop: 2 }} /><span>{w}</span></li>)}
          </ul>
        </div>
      </div>
    </>}
  </section>;
}

/** Drop-in brief for other pages (e.g. the Dashboard). */
export function MorningBrief({ onOpenInsights, narrow }: { onOpenInsights?: () => void; narrow?: boolean }) {
  const { res, state, watcher } = useInsightsEngine();
  const brief = React.useMemo(() => morningBrief(res.ds, res.issues, state.history, res.ds.now), [res, state.history]);
  return <>{watcher}<MorningBriefCard brief={brief} narrow={narrow} onOpenInsights={onOpenInsights} /></>;
}
export default MorningBrief;
