/* Issues center: filters, issue cards with evidence → affected records → impact
   → one suggested fix, the workflow (assign / in progress / ignore with reason /
   "not a real problem"), and the resolved / ignored / history views. */
import React from 'react';
import { Hover } from '../lib/dc';
import { Modal, Dropdown, MenuItem, MenuSep, primaryBtn, ghostBtn, Textarea, Select } from '../esign/ui';
import { RECRUITERS } from '../pipes/stages';
import { CATEGORY_META, SEVERITY_META, type Category, type Severity } from './config';
import { plan, needsConfirm } from './actions';
import { ruleById } from './rules';
import { actions, feedbackByRule, type InsightsState, type IssueState } from './state';
import type { Issue, RecordRef, SuggestedFix } from './types';
import { card, SevPill, CategoryChip, ExampleChip, RecordChip, Person, tintBtn, quietBtn, T, Icon } from './ui';
import { fmtMinutes, recruiterNameOf } from './util';

export type JoinedIssue = Issue & { state?: IssueState };
const STATUS_LABEL: Record<string, { label: string; color: string; bg: string }> = {
  open: { label: 'Open', color: '#0066CC', bg: 'rgba(0,122,255,0.10)' },
  assigned: { label: 'Assigned', color: '#5856D6', bg: 'rgba(88,86,214,0.10)' },
  in_progress: { label: 'In progress', color: '#8a5a00', bg: 'rgba(251,179,21,0.16)' },
  resolved: { label: 'Resolved', color: '#0a7a1c', bg: 'rgba(10,172,35,0.10)' },
  ignored: { label: 'Ignored', color: '#6E6E73', bg: '#F2F2F7' },
};
const ago = (iso?: string | null) => (iso ? fmtMinutes((Date.now() - +new Date(iso)) / 6e4) + ' ago' : '—');

export function StatusPill({ status }: { status: string }) {
  const m = STATUS_LABEL[status] || STATUS_LABEL.open;
  return <span style={{ display: 'inline-flex', alignItems: 'center', height: 22, padding: '0 8px', borderRadius: 999, background: m.bg, color: m.color, fontSize: 11.5, fontWeight: 650, whiteSpace: 'nowrap' }}>{m.label}</span>;
}

type View = 'active' | 'resolved' | 'ignored' | 'history';
export interface IssuesViewProps {
  issues: JoinedIssue[]; state: InsightsState; narrow: boolean;
  onOpenRecord: (r: RecordRef) => void;
  onRunFix: (issue: JoinedIssue, fix: SuggestedFix, edits?: { drafts?: { body: string }[] }) => void;
  initialSeverity?: Severity | 'all';
}

export default function IssuesView({ issues, state, narrow, onOpenRecord, onRunFix, onAddExamples, initialSeverity = 'all' }: IssuesViewProps & { onAddExamples?: () => void }) {
  const [view, setView] = React.useState<View>('active');
  const [sev, setSev] = React.useState<Severity | 'all'>(initialSeverity);
  const [cat, setCat] = React.useState<Category | 'all'>('all');
  const [owner, setOwner] = React.useState<string>('all');
  const [confirm, setConfirm] = React.useState<{ issue: JoinedIssue; fix: SuggestedFix } | null>(null);
  const [ignore, setIgnore] = React.useState<{ issue: JoinedIssue; mode: 'ignore' | 'not_real' } | null>(null);
  React.useEffect(() => setSev(initialSeverity), [initialSeverity]);

  const statusOf = (i: JoinedIssue) => i.state?.status || 'open';
  const isActive = (i: JoinedIssue) => ['open', 'assigned', 'in_progress'].includes(statusOf(i));
  const active = issues.filter(isActive);
  const ownerOf = (i: JoinedIssue) => i.state?.owner || i.ownerId || null;
  const filtered = active.filter((i) => (sev === 'all' || i.severity === sev) && (cat === 'all' || i.category === cat) && (owner === 'all' || (owner === 'none' ? !ownerOf(i) : ownerOf(i) === owner)));
  const counts = { critical: active.filter((i) => i.severity === 'critical').length, warning: active.filter((i) => i.severity === 'warning').length, opportunity: active.filter((i) => i.severity === 'opportunity').length };
  const resolved = Object.entries(state.issues).filter(([, s]) => s.status === 'resolved').sort((a, b) => +new Date(b[1].resolvedAt || 0) - +new Date(a[1].resolvedAt || 0));
  const ignored = Object.entries(state.issues).filter(([, s]) => s.status === 'ignored').sort((a, b) => +new Date(b[1].updatedAt) - +new Date(a[1].updatedAt));
  const cats = [...new Set(active.map((i) => i.category))];

  const trigger = (issue: JoinedIssue, fix: SuggestedFix) => { if (needsConfirm(fix)) setConfirm({ issue, fix }); else onRunFix(issue, fix); };

  const seg = (v: View, label: string, n?: number) => <button key={v} type="button" role="tab" aria-selected={view === v} onClick={() => setView(v)} style={{ height: 30, padding: '0 12px', border: 'none', borderRadius: 8, background: view === v ? '#fff' : 'transparent', boxShadow: view === v ? '0 1px 2px rgba(0,0,0,0.1)' : 'none', color: view === v ? T.text : T.muted, fontSize: 12.5, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', whiteSpace: 'nowrap' }}>{label}{n != null && <span style={{ color: T.faint, marginLeft: 5 }}>{n}</span>}</button>;
  const chip = (k: Severity | 'all', label: string, n: number) => {
    const on = sev === k; const m = k === 'all' ? null : SEVERITY_META[k];
    return <button key={k} type="button" aria-pressed={on} onClick={() => setSev(k)} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, height: 30, padding: '0 11px', borderRadius: 999, border: `1px solid ${on ? (m?.color || T.text) + '55' : 'rgba(0,0,0,0.1)'}`, background: on ? (m?.bg || '#F2F2F7') : '#fff', color: on ? (m?.color || T.text) : T.muted, fontSize: 12.5, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', whiteSpace: 'nowrap' }}>{m && <Icon name={m.icon} size={12} />}{label}<span style={{ opacity: 0.75 }}>{n}</span></button>;
  };

  return <div>
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', marginBottom: 14 }}>
      {onAddExamples && <button type="button" onClick={onAddExamples} title="Adds clearly labelled example records to Pipelines so every rule can be tried. Remove them from the Pipelines ⋯ menu." style={{ height: 30, padding: '0 11px', borderRadius: 999, border: `1px dashed ${T.border}`, background: '#fff', color: T.muted, fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>Load example problems</button>}
      <div role="tablist" aria-label="Issue status" style={{ display: 'inline-flex', gap: 2, padding: 3, background: '#EBEBF0', borderRadius: 10, maxWidth: '100%', overflowX: 'auto' }}>
        {seg('active', 'Active', active.length)}{seg('resolved', 'Resolved', resolved.length)}{seg('ignored', 'Ignored', ignored.length)}{seg('history', 'History')}
      </div>
    </div>

    {view === 'active' && <>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', marginBottom: 14 }} data-testid="issue-filters">
        {chip('all', 'All', active.length)}{chip('critical', 'Critical', counts.critical)}{chip('warning', 'Warning', counts.warning)}{chip('opportunity', 'Opportunity', counts.opportunity)}
        <div style={{ flex: narrow ? '1 1 100%' : 1 }} />
        <Select aria-label="Category" value={cat} onChange={(v: any) => setCat(v)} options={[{ value: 'all', label: 'All categories' }, ...cats.map((c) => ({ value: c, label: CATEGORY_META[c].label }))]} style={{ width: narrow ? '100%' : 190, height: 32, fontSize: 12.5 }} />
        <Select aria-label="Owner" value={owner} onChange={setOwner} options={[{ value: 'all', label: 'All owners' }, ...RECRUITERS.map((r) => ({ value: r.id, label: r.name })), { value: 'none', label: 'Team-wide' }]} style={{ width: narrow ? '100%' : 150, height: 32, fontSize: 12.5 }} />
      </div>
      {filtered.length === 0 ? <div style={{ ...card, padding: '40px 20px', textAlign: 'center', color: T.muted }}>
        <Icon name="checkCircle" size={28} style={{ color: '#0aac23' }} />
        <div style={{ fontSize: 15, fontWeight: 650, color: T.text, marginTop: 10 }}>{active.length ? 'No issues match these filters' : 'Nothing needs attention'}</div>
        <div style={{ fontSize: 13, marginTop: 4 }}>{active.length ? 'Clear a filter to see the rest.' : 'Insights re-checks every minute and whenever your data changes.'}</div>
      </div> : <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }} data-testid="issue-list">
        {filtered.map((i) => <IssueCard key={i.id} issue={i} narrow={narrow} onOpenRecord={onOpenRecord} onFix={(f) => trigger(i, f)} onIgnore={() => setIgnore({ issue: i, mode: 'ignore' })} onNotReal={() => setIgnore({ issue: i, mode: 'not_real' })} feedback={feedbackByRule(state)[i.ruleId] || 0} />)}
      </div>}
    </>}

    {view === 'resolved' && <SimpleList empty="Resolved issues appear here once Insights verifies the condition no longer fires." rows={resolved.map(([id, s]) => {
      const h = state.history.find((x) => x.issueId === id && x.event === 'resolved');
      return { id, s, right: <span style={{ fontSize: 12, color: T.muted }}>Auto-verified {ago(s.resolvedAt)}{h?.durationMs ? ` · open ${fmtMinutes(h.durationMs / 6e4)}` : ''}</span> };
    })} />}
    {view === 'ignored' && <SimpleList empty="Ignored issues stay hidden until their underlying data changes." rows={ignored.map(([id, s]) => ({ id, s, sub: `${s.feedback === 'not_real' ? 'Marked not a real problem' : 'Ignored'}${s.ignoredReason ? ` — “${s.ignoredReason}”` : ''} · ${ago(s.updatedAt)}`, right: <button type="button" style={quietBtn} onClick={() => actions.reopen(id)}>Reopen</button> }))} />}
    {view === 'history' && <div style={{ ...card, padding: 0 }} data-testid="issue-history">
      {state.history.length === 0 && <div style={{ padding: 24, color: T.muted, fontSize: 13 }}>No history yet.</div>}
      {state.history.slice(0, 80).map((h) => <div key={h.id} style={{ display: 'flex', gap: 10, alignItems: 'flex-start', padding: '10px 16px', borderTop: `1px solid ${T.hair}`, fontSize: 12.5 }}>
        <span style={{ width: 92, flex: 'none', color: T.faint }}>{ago(h.at)}</span>
        <span style={{ width: 96, flex: 'none', fontWeight: 650, color: h.event === 'resolved' ? '#0a7a1c' : h.event === 'opened' || h.event === 'reopened' ? '#0066CC' : T.muted }}>{h.event.replace('_', ' ')}</span>
        <span style={{ flex: 1, minWidth: 0 }}><span style={{ color: T.text }}>{h.title}</span>{h.detail && <span style={{ color: T.faint }}> — {h.detail}</span>}<span style={{ color: T.faint }}> · {h.by}</span></span>
      </div>)}
    </div>}

    {confirm && <FixDialog issue={confirm.issue} fix={confirm.fix} onClose={() => setConfirm(null)} onConfirm={(edits) => { onRunFix(confirm.issue, confirm.fix, edits); setConfirm(null); }} />}
    {ignore && <IgnoreDialog issue={ignore.issue} mode={ignore.mode} onClose={() => setIgnore(null)} />}
  </div>;
}

function SimpleList({ rows, empty }: { rows: { id: string; s: IssueState; sub?: string; right?: React.ReactNode }[]; empty: string }) {
  if (!rows.length) return <div style={{ ...card, padding: 24, color: T.muted, fontSize: 13 }}>{empty}</div>;
  return <div style={{ ...card, padding: 0 }}>
    {rows.map(({ id, s, sub, right }, k) => <div key={id} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px', borderTop: k ? `1px solid ${T.hair}` : 'none', flexWrap: 'wrap' }}>
      <SevPill severity={s.severity} size="sm" />
      <div style={{ flex: 1, minWidth: 200 }}><div style={{ fontSize: 13.5, fontWeight: 600 }}>{s.title}</div>{sub && <div style={{ fontSize: 12, color: T.muted, marginTop: 2 }}>{sub}</div>}</div>
      {right}
    </div>)}
  </div>;
}

export function IssueCard({ issue: i, narrow, onOpenRecord, onFix, onIgnore, onNotReal, feedback }: { issue: JoinedIssue; narrow: boolean; onOpenRecord: (r: RecordRef) => void; onFix: (f: SuggestedFix) => void; onIgnore: () => void; onNotReal: () => void; feedback: number }) {
  const [open, setOpen] = React.useState(false);
  const [allRecs, setAllRecs] = React.useState(false);
  const status = i.state?.status || 'open';
  const owner = i.state?.owner || i.ownerId || null;
  const m = SEVERITY_META[i.severity];
  const recs = allRecs ? i.affected : i.affected.slice(0, narrow ? 3 : 5);
  const rule = ruleById(i.ruleId);
  return <article data-testid="issue-card" data-issue={i.id} data-severity={i.severity} style={{ ...card, display: 'flex', overflow: 'hidden' }}>
    <div style={{ width: 4, flex: 'none', background: m.color, opacity: 0.85 }} />
    <div style={{ flex: 1, minWidth: 0, padding: narrow ? '14px 14px 12px' : '14px 18px 14px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
        <SevPill severity={i.severity} size="sm" />
        <CategoryChip category={i.category} />
        {i.example && <ExampleChip />}
        {status !== 'open' && <StatusPill status={status} />}
        <div style={{ flex: 1 }} />
        {owner && <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, color: T.muted }}><Person id={owner} name={recruiterNameOf(owner)} size={20} />{!narrow && recruiterNameOf(owner)}</span>}
        <Dropdown align="right" width={230} trigger={<Hover as="button" type="button" aria-label="Issue actions" title="Assign, ignore or give feedback" style={{ width: 30, height: 30, borderRadius: 8, border: 'none', background: 'transparent', color: T.muted, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }} hover={{ background: 'rgba(0,0,0,0.05)' }}><Icon name="more" size={16} /></Hover>}>
          {(close: () => void) => <>
            <div style={{ fontSize: 10.5, fontWeight: 700, color: T.faint, letterSpacing: '0.05em', textTransform: 'uppercase', padding: '6px 10px 2px' }}>Assign to</div>
            {RECRUITERS.map((r) => <MenuItem key={r.id} icon="user" label={r.name} checked={owner === r.id && status === 'assigned'} onClick={() => { actions.assign(i.id, r.id); close(); }} />)}
            <MenuSep />
            <MenuItem icon="clock" label="Mark in progress" disabled={status === 'in_progress'} onClick={() => { actions.start(i.id); close(); }} />
            <MenuItem icon="ban" label="Ignore…" hint="Hidden until the data changes" onClick={() => { close(); onIgnore(); }} />
            <MenuItem icon="thumbsUp" label="Not a real problem…" hint="Feedback tunes this rule" onClick={() => { close(); onNotReal(); }} />
          </>}
        </Dropdown>
      </div>
      <h3 style={{ margin: '10px 0 6px', fontSize: 15.5, fontWeight: 700, letterSpacing: '-0.01em', lineHeight: 1.3 }}>{i.title}</h3>
      <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 4 }}>
        {(open ? i.evidence : i.evidence.slice(0, 1)).map((e, k) => <li key={k} style={{ display: 'flex', gap: 8, fontSize: 13, color: T.text, lineHeight: 1.5 }}><span style={{ width: 4, height: 4, borderRadius: 9, background: '#C7C7CC', marginTop: 9, flex: 'none' }} /><span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{e}</span></li>)}
      </ul>
      {open && <div style={{ display: 'flex', gap: 8, marginTop: 10, padding: '9px 11px', borderRadius: 9, background: '#F7F7F9', fontSize: 12.5, color: T.muted, lineHeight: 1.5 }}><Icon name="target" size={14} style={{ marginTop: 2, color: T.faint }} /><span><b style={{ color: T.text, fontWeight: 650 }}>Impact · </b>{i.impact}</span></div>}
      {open && <div style={{ fontSize: 11.5, color: T.faint, marginTop: 8 }}>Rule: {rule?.label || i.ruleId} · first seen {ago(i.firstSeenAt)}{i.state?.lastFix ? ` · last fix “${i.state.lastFix.label}” ${ago(i.state.lastFix.at)}` : ''}{feedback ? ` · marked not real ${feedback}× before` : ''}</div>}
      {i.affected.length > 0 && <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 10 }}>
        {recs.map((r) => <RecordChip key={r.kind + r.id} r={r} onOpen={onOpenRecord} />)}
        {i.affected.length > recs.length && <button type="button" onClick={() => setAllRecs(true)} style={{ ...quietBtn, height: 26, fontSize: 12, borderRadius: 8 }}>+{i.affected.length - recs.length} more</button>}
      </div>}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
        <Hover as="button" type="button" data-testid="fix-btn" onClick={() => onFix(i.suggestedFix)} style={tintBtn} hover={{ background: 'rgba(0,122,255,0.16)' }}><Icon name="sparkles" size={14} />{i.suggestedFix.label}</Hover>
        {!!i.moreFixes?.filter((f) => !(f.params?.records && !f.params.records.length) && !(f.params?.requests && !f.params.requests.length)).length && <Dropdown width={260} trigger={<Hover as="button" type="button" style={quietBtn} hover={{ background: 'rgba(0,0,0,0.04)' }}>Other fixes<Icon name="chevronDown" size={13} /></Hover>}>
          {(close: () => void) => <>{i.moreFixes!.filter((f) => !(f.params?.records && !f.params.records.length) && !(f.params?.requests && !f.params.requests.length)).map((f, k) => <MenuItem key={k} icon="sparkles" label={f.label} hint={f.hint} onClick={() => { close(); onFix(f); }} />)}</>}
        </Dropdown>}
        <div style={{ flex: 1 }} />
        <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} style={{ border: 'none', background: 'transparent', color: '#0066CC', fontSize: 12.5, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', padding: '4px 2px' }}>{open ? 'Hide details' : 'Evidence & impact'}</button>
      </div>
    </div>
  </article>;
}

function FixDialog({ issue, fix, onClose, onConfirm }: { issue: JoinedIssue; fix: SuggestedFix; onClose: () => void; onConfirm: (edits: { drafts?: { body: string }[] }) => void }) {
  const lines = plan(fix);
  const [drafts, setDrafts] = React.useState<{ body: string }[]>(() => (fix.params?.drafts || []).map((d: any) => ({ body: d.body })));
  const isSms = fix.actionKind === 'smsDrafts';
  const valid = !isSms || drafts.some((d) => d.body.trim());
  return <Modal title={fix.label} subtitle={`Suggested by Insights for “${issue.title}”. Review before anything changes.`} onClose={onClose} width={560} footer={<>
    <Hover as="button" type="button" onClick={onClose} style={ghostBtn} hover={{ background: 'rgba(0,0,0,0.04)' }}>Cancel</Hover>
    <Hover as="button" type="button" data-testid="fix-confirm" disabled={!valid} onClick={() => valid && onConfirm({ drafts })} style={{ ...primaryBtn, opacity: valid ? 1 : 0.5 }} hover={{ background: '#0066D6' }}>{isSms ? `Send ${drafts.filter((d) => d.body.trim()).length} text${drafts.length === 1 ? '' : 's'}` : 'Confirm'}</Hover>
  </>}>
    {isSms ? <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {(fix.params.drafts || []).map((d: any, k: number) => <label key={d.id} style={{ display: 'block' }}>
        <div style={{ fontSize: 12, fontWeight: 650, marginBottom: 6 }}>To {d.name}</div>
        <Textarea rows={3} value={drafts[k]?.body || ''} onChange={(e: any) => setDrafts((xs) => xs.map((x, j) => (j === k ? { body: e.target.value } : x)))} />
      </label>)}
      <div style={{ fontSize: 12, color: T.muted, lineHeight: 1.5 }}>Each text is logged on the record timeline. Drivers with a Messages thread are texted from their assigned RingCentral line; Do-Not-Contact leads are skipped automatically.</div>
    </div> : <>
      <div style={{ fontSize: 12, fontWeight: 650, color: T.faint, letterSpacing: '0.04em', textTransform: 'uppercase', marginBottom: 8 }}>This will</div>
      <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 6 }} data-testid="fix-plan">
        {lines.map((l, k) => <li key={k} style={{ display: 'flex', gap: 8, fontSize: 13, lineHeight: 1.45 }}><Icon name="check" size={14} style={{ color: '#0aac23', marginTop: 2 }} /><span>{l}</span></li>)}
      </ul>
      {fix.hint && <div style={{ fontSize: 12, color: T.muted, marginTop: 12 }}>{fix.hint}</div>}
      <div style={{ fontSize: 12, color: T.muted, marginTop: 12, lineHeight: 1.5 }}>The issue moves to <b>In progress</b> and is marked <b>Resolved</b> automatically once Insights no longer detects the problem.</div>
    </>}
  </Modal>;
}

function IgnoreDialog({ issue, mode, onClose }: { issue: JoinedIssue; mode: 'ignore' | 'not_real'; onClose: () => void }) {
  const [reason, setReason] = React.useState('');
  const req = mode === 'ignore';
  const ok = !req || reason.trim().length >= 3;
  const submit = () => { if (!ok) return; if (mode === 'ignore') actions.ignore(issue.id, reason.trim(), issue.fingerprint); else actions.notReal(issue.id, issue.fingerprint, reason.trim()); onClose(); };
  return <Modal title={mode === 'ignore' ? 'Ignore this issue' : 'Not a real problem?'} subtitle={issue.title} onClose={onClose} width={480} footer={<>
    <Hover as="button" type="button" onClick={onClose} style={ghostBtn} hover={{ background: 'rgba(0,0,0,0.04)' }}>Cancel</Hover>
    <Hover as="button" type="button" data-testid="ignore-confirm" disabled={!ok} onClick={submit} style={{ ...primaryBtn, opacity: ok ? 1 : 0.5, cursor: ok ? 'pointer' : 'not-allowed' }} hover={ok ? { background: '#0066D6' } : {}}>{mode === 'ignore' ? 'Ignore' : 'Send feedback'}</Hover>
  </>}>
    <label style={{ display: 'block' }}>
      <div style={{ fontSize: 12, fontWeight: 650, marginBottom: 6 }}>{mode === 'ignore' ? 'Reason (required)' : 'What’s wrong with it? (optional)'}</div>
      <Textarea data-testid="ignore-reason" rows={3} autoFocus value={reason} onChange={(e: any) => setReason(e.target.value)} placeholder={mode === 'ignore' ? 'e.g. Driver asked us to call next week' : 'e.g. These numbers belong to the office line'} />
    </label>
    <div style={{ fontSize: 12, color: T.muted, marginTop: 10, lineHeight: 1.5 }}>{mode === 'ignore' ? 'The issue is hidden until its underlying data changes (new records, different numbers) — then it comes back so nothing slips.' : 'The issue is hidden like an ignore, and the feedback is counted against this rule so its thresholds can be tuned.'}</div>
  </Modal>;
}
