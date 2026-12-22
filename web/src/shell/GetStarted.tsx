/* "Get started" checklist UI: a card on the Dashboard / My day and a compact
   progress chip in the top bar, both until every step is done (or hidden). */
import React from 'react';
import { session } from './session';
import { Hover } from '../lib/dc';
import { T, Icon } from '../tasks/lib';
import { useRecruit, store as rStore } from '../recruit/store';
import { useEsign, store as esignStore } from '../esign/store';
import { useShell, store as shellStore } from './store';
import { usePhone, isRcMode } from '../phone/store';
import { STEPS, StepKey, detectSteps, mergeDetected, progressOf, setDismissed, useOnboardingState } from './onboarding';
import { appNav } from './nav';
import { requestIntent } from './intents';
import { showSnack, showUndo } from './undo';
import { useEscape } from './useEscape';
import { useViewportWidth } from '../pipes/ui';

/** Live checklist status (detects from the stores, merges into the sticky state). */
export function useOnboarding() {
  useRecruit(); useEsign(); useShell(); usePhone();
  const st = useOnboardingState();
  const detected = detectSteps({ startedAt: st.startedAt, rcConnected: !!session?.calls || isRcMode(), leads: rStore.leads, envelopes: esignStore.envelopes, activities: shellStore.activities, records: shellStore.records });
  const key = JSON.stringify(detected);
  React.useEffect(() => { mergeDetected(detected); }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const done: Partial<Record<StepKey, string>> = { ...st.done };
  (Object.keys(detected) as StepKey[]).forEach((k) => { if (detected[k] && !done[k]) done[k] = new Date().toISOString(); });
  return { dismissed: st.dismissed, done, progress: progressOf(done) };
}

export function runStep(key: StepKey) {
  const n = appNav();
  switch (key) {
    case 'ringcentral': n.openSettings('ringcentral'); break;
    case 'lead': n.go('recruiting'); requestIntent('newLead'); break;
    case 'hiring': n.go('recruiting'); showSnack('Open a qualified lead and choose “Move to Hiring”', 'info', 6500); break;
    case 'envelope': n.go('docusign'); requestIntent('sendEnvelope'); break;
    case 'task': n.go('tasks'); requestIntent('newTask'); break;
    case 'invite': n.openSettings('usersroles'); requestIntent('invite'); break;
  }
}

function hide() { setDismissed(true); showUndo('Checklist hidden — bring it back from Settings → Preferences', () => setDismissed(false), { kind: 'info' }); }

export function ProgressRing({ done, total, size = 40, stroke = 4, label = true }: { done: number; total: number; size?: number; stroke?: number; label?: boolean }) {
  const r = (size - stroke) / 2, c = 2 * Math.PI * r, pct = total ? done / total : 0;
  return <span role="img" aria-label={`${done} of ${total} steps done`} style={{ position: 'relative', width: size, height: size, flex: 'none', display: 'inline-flex' }}>
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} style={{ transform: 'rotate(-90deg)' }}>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#E5E5EA" strokeWidth={stroke} />
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={pct >= 1 ? '#34C759' : '#007AFF'} strokeWidth={stroke} strokeLinecap="round" strokeDasharray={`${c * pct} ${c}`} style={{ transition: 'stroke-dasharray .4s ease' }} />
    </svg>
    {label && <span style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: size >= 40 ? 12 : 9.5, fontWeight: 700, color: T.text }}>{done}/{total}</span>}
  </span>;
}

function StepRow({ s, isDone, next, compact, onRun }: { s: typeof STEPS[number]; isDone: boolean; next: boolean; compact?: boolean; onRun: () => void }) {
  return <div data-step={s.key} data-done={isDone ? '1' : '0'} style={{ display: 'flex', alignItems: 'center', gap: 11, padding: compact ? '9px 8px' : '12px 14px', borderRadius: 12, border: compact ? 'none' : `1px solid ${next ? 'rgba(0,122,255,0.35)' : T.border}`, background: next && !compact ? 'rgba(0,122,255,0.035)' : compact ? 'transparent' : '#fff' }}>
    <span style={{ width: 22, height: 22, flex: 'none', borderRadius: 999, border: isDone ? 'none' : '1.5px solid rgba(0,0,0,0.2)', background: isDone ? '#34C759' : '#fff', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{isDone && <Icon name="check" size={13} />}</span>
    <div style={{ flex: 1, minWidth: 0 }}>
      <div style={{ fontSize: 13.5, fontWeight: 600, color: isDone ? T.faint : T.text, textDecoration: isDone ? 'line-through' : 'none' }}>{s.title}</div>
      {!compact && <div style={{ fontSize: 12, color: T.faint, marginTop: 1 }}>{s.desc}</div>}
    </div>
    {isDone ? <span style={{ fontSize: 12, fontWeight: 600, color: '#248A3D', flex: 'none' }}>Done</span>
      : <Hover as="button" onClick={onRun} style={{ flex: 'none', height: 30, padding: '0 11px', borderRadius: 8, border: next ? 'none' : '1px solid rgba(0,0,0,0.12)', background: next ? '#007AFF' : '#fff', color: next ? '#fff' : T.text, fontSize: 12.5, fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap', fontFamily: 'inherit' }} hover={{ background: next ? '#0066D6' : 'rgba(0,0,0,0.04)' }}>{s.cta}</Hover>}
  </div>;
}

const plainBtn: React.CSSProperties = { border: 0, background: 'none', color: T.muted, fontSize: 13, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', padding: '6px 4px' };
/** Dashboard / My day card. */
export function GetStartedCard() {
  const { dismissed, done, progress } = useOnboarding();
  const narrow = useViewportWidth() < 760;
  const [open, setOpen] = React.useState(false);
  if (dismissed) return null;
  const nextKey = STEPS.find((s) => !done[s.key])?.key; const nextStep = STEPS.find((s) => s.key === nextKey);
  if (!open && nextStep) return <section data-get-started style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', background: '#fff', border: `1px solid ${T.border}`, borderRadius: 14, padding: '10px 14px', marginBottom: 18 }}>
    <ProgressRing done={progress.done} total={progress.total} size={34} label={false} /><div style={{ flex: '1 1 200px', minWidth: 0, fontSize: 13.5 }}><b style={{ fontWeight: 650 }}>Setup, {progress.done} of {progress.total}.</b> Next: {nextStep.title}</div>
    <button type="button" onClick={() => runStep(nextStep.key)} style={{ height: 32, padding: '0 13px', borderRadius: 9, border: 0, background: '#007AFF', color: '#fff', fontSize: 13, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}>{nextStep.cta}</button>
    <button type="button" onClick={() => setOpen(true)} style={plainBtn}>All steps</button><button type="button" onClick={hide} style={plainBtn}>Hide</button>
  </section>;
  return <section data-get-started style={{ background: '#fff', border: `1px solid ${T.border}`, borderRadius: 14, padding: 18, marginBottom: 20, boxShadow: '0 1px 2px rgba(0,0,0,0.03)' }}>
    <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginBottom: progress.complete ? 0 : 14 }}>
      <ProgressRing done={progress.done} total={progress.total} size={44} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <h2 style={{ margin: 0, fontSize: 16, fontWeight: 650, letterSpacing: '-0.01em' }}>{progress.complete ? 'You’re all set' : 'Get started with QuickHire'}</h2>
        <div style={{ fontSize: 12.5, color: T.muted, marginTop: 2 }}>{progress.complete ? 'Every setup step is done. Nice work.' : `${progress.total - progress.done} quick step${progress.total - progress.done === 1 ? '' : 's'} left — each one checks itself off when you finish it.`}</div>
      </div>
      <Hover as="button" onClick={hide} style={{ flex: 'none', height: 30, padding: '0 10px', borderRadius: 8, border: 'none', background: 'transparent', color: T.muted, fontSize: 12.5, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }} hover={{ background: 'rgba(0,0,0,0.05)' }}>{progress.complete ? 'Dismiss' : 'Hide'}</Hover>
    </div>
    {!progress.complete && (narrow
      ? <div style={{ margin: '0 -8px' }}>{STEPS.map((s) => <StepRow key={s.key} s={s} compact isDone={!!done[s.key]} next={s.key === nextKey} onRun={() => runStep(s.key)} />)}</div>
      : <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 300px), 1fr))', gap: 10 }}>
        {STEPS.map((s) => <StepRow key={s.key} s={s} isDone={!!done[s.key]} next={s.key === nextKey} onRun={() => runStep(s.key)} />)}
      </div>)}
  </section>;
}

/** Top-bar progress chip with a popover checklist. */
export function GetStartedChip({ compact }: { compact?: boolean }) {
  const { dismissed, done, progress } = useOnboarding();
  const [open, setOpen] = React.useState(false);
  useEscape(() => setOpen(false), open);
  if (dismissed || progress.complete) return null;
  const nextKey = STEPS.find((s) => !done[s.key])?.key;
  return <div style={{ position: 'relative', flex: 'none' }}>
    <Hover as="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} title="Get started checklist" data-get-started-chip
      style={{ display: 'flex', alignItems: 'center', gap: 8, height: 36, padding: compact ? '0 6px' : '0 12px 0 6px', borderRadius: 10, border: `1px solid ${T.border}`, background: '#fff', cursor: 'pointer', fontSize: 12.5, fontWeight: 600, color: T.text, fontFamily: 'inherit' }} hover={{ background: 'rgba(0,0,0,0.03)' }}>
      <ProgressRing done={progress.done} total={progress.total} size={26} stroke={3} label={false} />
      {!compact && <span style={{ whiteSpace: 'nowrap' }}>Get started <span style={{ color: T.faint, fontWeight: 600 }}>{progress.done}/{progress.total}</span></span>}
    </Hover>
    {open && <>
      <div onClick={() => setOpen(false)} style={{ position: 'fixed', inset: 0, zIndex: 40 }} />
      <div role="dialog" aria-label="Get started checklist" style={{ position: 'absolute', top: 46, right: 0, zIndex: 41, width: 340, maxWidth: 'calc(100vw - 24px)', background: '#fff', border: `1px solid ${T.border}`, borderRadius: 14, boxShadow: '0 16px 40px rgba(0,0,0,0.16)', padding: 8 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '6px 8px 10px', borderBottom: `1px solid ${T.hair}`, marginBottom: 4 }}>
          <ProgressRing done={progress.done} total={progress.total} size={34} stroke={3.5} />
          <div style={{ flex: 1 }}><div style={{ fontSize: 14, fontWeight: 700 }}>Get started</div><div style={{ fontSize: 11.5, color: T.faint }}>{progress.done} of {progress.total} done</div></div>
          <button onClick={() => { setOpen(false); hide(); }} style={{ border: 'none', background: 'transparent', color: T.muted, fontSize: 12, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}>Hide</button>
        </div>
        {STEPS.map((s) => <StepRow key={s.key} s={s} compact isDone={!!done[s.key]} next={s.key === nextKey} onRun={() => { setOpen(false); runStep(s.key); }} />)}
      </div>
    </>}
  </div>;
}
