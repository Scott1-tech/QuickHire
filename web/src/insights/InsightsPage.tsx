/* Insights — AI issues center, analytics, team performance and goals in one
   page. Every number is computed from the live stores (example baseline
   history is labelled wherever it is used); every issue shows its evidence and
   one suggested fix that runs only after the user confirms it. */
import React from 'react';
import { useIntent } from '../shell/intents';
import { Toggle, ToastHost, useEToasts, Segmented } from '../esign/ui';
import { svc as esignSvc } from '../esign/store';
import { requestLeadOpen } from '../phone/nav';
import { useInsightsEngine } from './useEngine';
import { startInsightsMonitor, ensureExampleSeed } from './collect';
import { run, type Nav } from './actions';
import { actions, resolutionStats, state as liveState } from './state';
import { dataQuality, pacing } from './metrics';
import { morningBrief } from './brief';
import { MorningBriefCard } from './MorningBrief';
import AskAnna from './AskAnna';
import IssuesView, { type JoinedIssue } from './IssuesView';
import AnalyticsView from './AnalyticsView';
import TeamView from './TeamView';
import GoalsView, { paceLabel, paceTone } from './GoalsView';
import { StatusBadge } from './charts';
import { SEVERITY_META, type Severity } from './config';
import type { RecordRef, SuggestedFix } from './types';
import { BG, Tile, T, Icon } from './ui';
import { fmtMinutes, pct } from './util';

startInsightsMonitor();

type Tab = 'issues' | 'analytics' | 'team' | 'goals';
export interface InsightsPageProps {
  go?: (page: string) => void;
  openDriver?: (id: string) => void;
  openLead?: (id: string) => void;
  openSettings?: (section: string) => void;
}

function useBoxWidth() {
  const ref = React.useRef<HTMLDivElement>(null);
  const [w, setW] = React.useState(1200);
  React.useLayoutEffect(() => {
    const el = ref.current; if (!el) return;
    const set = () => setW(el.clientWidth || window.innerWidth);
    set();
    if (typeof ResizeObserver === 'undefined') { window.addEventListener('resize', set); return () => window.removeEventListener('resize', set); }
    const ro = new ResizeObserver(set); ro.observe(el); return () => ro.disconnect();
  }, []);
  return { ref, w };
}

export default function InsightsPage({ go, openDriver, openLead, openSettings }: InsightsPageProps) {
  const { res, state, refresh, watcher } = useInsightsEngine();
  const { toasts, toast, dismiss } = useEToasts();
  const { ref, w } = useBoxWidth();
  const narrow = w < 720;
  const [tab, setTab] = React.useState<Tab>('issues');
  const [sevFocus, setSevFocus] = React.useState<Severity | 'all'>('all');
  const ds = res.ds;
  const issues = res.issues as JoinedIssue[];
  const active = issues.filter((i) => !i.state || ['open', 'assigned', 'in_progress'].includes(i.state.status));
  const counts = { critical: active.filter((i) => i.severity === 'critical').length, warning: active.filter((i) => i.severity === 'warning').length, opportunity: active.filter((i) => i.severity === 'opportunity').length };
  const rs = resolutionStats(state, ds.now, 7);
  const dq = React.useMemo(() => dataQuality(ds), [ds]);
  const pace = React.useMemo(() => pacing(ds.facts, ds.now, state.goals.monthly), [ds, state.goals.monthly]);
  const brief = React.useMemo(() => morningBrief(ds, issues, state.history, ds.now), [ds, issues, state.history]);
  const ctx = React.useMemo(() => ({ ds, issues: active, goal: state.goals.monthly, spend: state.spend, now: ds.now }), [ds, active, state.goals.monthly, state.spend]);

  const nav: Nav = {
    openDriver: (id) => (openDriver ? openDriver(id) : go?.('pipelines')),
    openLead: (id) => { if (openLead) openLead(id); else { requestLeadOpen(id); go?.('recruiting'); } },
    openSettings: (s) => (openSettings ? openSettings(s) : go?.('settings')),
    go: (p) => go?.(p),
  };
  const openRecord = (r: RecordRef) => {
    if (r.kind === 'lead') nav.openLead(r.id);
    else if (r.kind === 'driver') nav.openDriver(r.id);
    else if (r.kind === 'envelope') { if (esignSvc.envelope(r.id)) go?.('docusign'); }
  };
  const runFix = (issue: JoinedIssue, fix: SuggestedFix, edits?: { drafts?: { body: string }[] }) => {
    let result;
    try { result = run(fix, nav, edits); } catch (e) { console.warn('[insights] fix failed', e); toast('That fix could not be completed', 'error'); return; }
    if (['openRecord', 'openSettings'].includes(fix.actionKind)) return;
    toast(result.message, result.ok || fix.actionKind === 'call' ? 'success' : 'warning');
    const st = liveState.issues[issue.id];
    if ((result.ok || fix.actionKind === 'call') && st && ['open', 'assigned', 'in_progress'].includes(st.status)) actions.fixed(issue.id, fix.label);
    // re-check right away so a cleared condition is verified as resolved
    setTimeout(() => {
      refresh();
      if (liveState.issues[issue.id]?.status === 'resolved') toast(`Verified: “${issue.title}” is no longer detected`, 'success');
    }, 350);
  };
  const focusIssue = (id: string) => {
    setTab('issues'); setSevFocus('all');
    setTimeout(() => { const el = document.querySelector(`[data-issue="${CSS.escape(id)}"]`) as HTMLElement | null; if (el) { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); el.animate?.([{ boxShadow: '0 0 0 3px rgba(0,122,255,0.35)' }, { boxShadow: '0 0 0 0 rgba(0,122,255,0)' }], { duration: 1400 }); } }, 60);
  };
  useIntent('openIssue', focusIssue);

  const pad = narrow ? 16 : 28;
  return <div ref={ref} style={{ minHeight: '100%', background: BG, padding: `${narrow ? 18 : 24}px ${pad}px 112px`, boxSizing: 'border-box' }} data-testid="insights-page">
    {watcher}
    <div style={{ maxWidth: 1280, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 16 }}>
      <header style={{ display: 'flex', alignItems: 'flex-start', gap: 16, flexWrap: 'wrap' }}>
        <div style={{ flex: 1, minWidth: 220 }}>
          <h1 style={{ margin: 0, fontSize: narrow ? 24 : 28, fontWeight: 700, letterSpacing: '-0.02em' }}>Insights</h1>
          <p style={{ margin: '6px 0 0', fontSize: 14, color: T.muted, lineHeight: 1.5 }}>Problems to fix, progress against goals and team performance — computed from your live data, re-checked every minute.</p>
        </div>
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 10, padding: '8px 12px', borderRadius: 10, background: '#fff', border: `1px solid ${T.border}`, fontSize: 12.5, color: T.muted, cursor: 'pointer' }} title="Blend labelled example baseline history into trends while this workspace has little real history">
          <span><b style={{ color: T.text, fontWeight: 650 }}>Example history</b><span style={{ display: 'block', fontSize: 11.5 }}>{state.settings.exampleHistory ? 'On · labelled where used' : 'Off · real data only'}</span></span>
          <Toggle on={state.settings.exampleHistory} label="Example history" onChange={(v: boolean) => { actions.setExampleHistory(v); toast(v ? 'Example history on — labelled everywhere it is used' : 'Example history off — showing real data only', 'info'); }} />
        </label>
      </header>

      <MorningBriefCard brief={brief} narrow={narrow} onOpenIssue={focusIssue} />

      <div style={{ display: 'grid', gridTemplateColumns: narrow ? 'repeat(2, minmax(0,1fr))' : 'repeat(4, minmax(0,1fr))', gap: 12 }} data-testid="summary-row">
        <button type="button" onClick={() => { setTab('issues'); setSevFocus('all'); }} style={{ all: 'unset', cursor: 'pointer', display: 'block', minWidth: 0 }} aria-label="Open issues">
          <Tile label="Open issues" icon="alert" tone={counts.critical ? SEVERITY_META.critical.color : undefined} value={active.length}
            sub={<span style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>{(['critical', 'warning', 'opportunity'] as Severity[]).map((s) => <span key={s} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><Icon name={SEVERITY_META[s].icon} size={11} style={{ color: SEVERITY_META[s].color }} />{counts[s]} {SEVERITY_META[s].label.toLowerCase()}</span>)}</span>} />
        </button>
        <Tile label="Resolved this week" icon="checkCircle" tone="#0aac23" value={rs.count} sub={rs.avgMs ? `avg ${fmtMinutes(rs.avgMs / 6e4)} to resolve · auto-verified` : 'auto-verified when the rule stops firing'} />
        <Tile label="Data quality" icon="shield" value={pct(dq.pct)} sub={`${dq.filled} of ${dq.total} key fields filled`} />
        <button type="button" onClick={() => setTab('goals')} style={{ all: 'unset', cursor: 'pointer', display: 'block', minWidth: 0 }} aria-label="Monthly goal pacing">
          <Tile label="Monthly goal" icon="target" value={<span>{pace.count}<span style={{ fontSize: 15, color: T.faint, fontWeight: 600 }}> / {pace.goal}</span></span>} sub={<span style={{ display: 'flex', flexDirection: 'column', gap: 6, alignItems: 'flex-start' }}><span>Projected {pace.projected} by month-end</span><StatusBadge tone={paceTone(pace)} label={paceLabel(pace)} /></span>} />
        </button>
      </div>

      <AskAnna ctx={ctx} onOpenRecord={openRecord} narrow={narrow} />

      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginTop: 4 }}>
        <Segmented value={tab} onChange={(t: Tab) => setTab(t)} options={[{ value: 'issues', label: 'Issues', count: active.length }, { value: 'analytics', label: 'Analytics' }, { value: 'team', label: 'Team' }, { value: 'goals', label: 'Goals' }]} />
        {ds.exampleHistory && !narrow && <span style={{ fontSize: 12, color: T.faint }}>Trends include labelled example history while real history is thin.</span>}
      </div>

      <div data-testid={`tab-${tab}`}>
        {tab === 'issues' && <IssuesView issues={issues} state={state} narrow={narrow} onOpenRecord={openRecord} onRunFix={runFix} initialSeverity={sevFocus} onAddExamples={() => { ensureExampleSeed(true); refresh(); toast('Example problems added — remove them from the Pipelines ⋯ menu', 'info'); }} />}
        {tab === 'analytics' && <AnalyticsView ds={ds} spend={state.spend} narrow={narrow} />}
        {tab === 'team' && <TeamView ds={ds} narrow={narrow} onToast={toast} />}
        {tab === 'goals' && <GoalsView ds={ds} state={state} narrow={narrow} onToast={toast} />}
      </div>
    </div>
    <ToastHost toasts={toasts} dismiss={dismiss} />
  </div>;
}
