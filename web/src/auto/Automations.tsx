/* Automations: the list, the ready-made ones, the editor and what they did. */
import React from 'react';
import { T } from '../tasks/lib';
import { Btn, Confirm, EmptyState, Field, Icon, Input, Modal, Segmented, Select, Textarea, Toggle, IconButton } from '../esign/ui';
import { TEAM, isManager, memberName, session } from '../shell/session';
import * as S from '../pipes/service';
import { PIPE_ORDER } from '../pipes/stages';
import { funnels, stageTitle } from '../pipes/config';
import { openStages, titleOf } from '../pipes/lifecycle';
import { store as esign } from '../esign/store';
import { TimeAgo } from '../shell/TimeAgo';
import { newId, preview, removeRule, retryRun, saveRule, useAutomations } from './api';
import { Action, DO, newAction, onDocument, reaches, Rule, Run, sayAction, sayWait, sayWhen, STARTERS, timed, WHEN, When } from './model';

const pipeDefs = () => [...PIPE_ORDER.map((p) => S.pipeDef(p)), ...funnels().map((f) => S.pipeDef('leads', f.id))];
const names = { pipe: (id: string) => pipeDefs().find((d) => d.id === id)?.label || 'a deleted pipeline', stage: stageTitle };
const person = (code: string) => memberName(code) || 'someone who left';
const box: React.CSSProperties = { background: '#fff', border: `1px solid ${T.border}`, borderRadius: 14 };
const DOCS = ['CDL', 'Medical Card', 'MVR', 'Drug Test'];
const STATUS: Record<Run['status'], { label: string; color: string }> = { done: { label: 'Done', color: '#248A3D' }, waiting: { label: 'Waiting', color: '#A05A00' }, working: { label: 'Working', color: '#0066CC' }, job: { label: 'Waiting', color: '#A05A00' }, skipped: { label: 'Skipped', color: '#6E6E73' }, failed: { label: 'Failed', color: '#C62820' } };

export function Automations({ pipe }: { pipe?: string }) {
  const { rules, runs, counts, state, canText, canEmail } = useAutomations();
  const [tab, setTab] = React.useState<'rules' | 'history'>('rules'); const [edit, setEdit] = React.useState<Rule | null>(null); const [gone, setGone] = React.useState<Rule | null>(null); const [err, setErr] = React.useState('');
  const mine = pipe ? rules.filter((r) => r.when.pipe === pipe) : rules; const ids = new Set(mine.map((r) => r.id)); const log = pipe ? runs.filter((r) => ids.has(r.ruleId)) : runs;
  const starters = STARTERS.filter((s) => (!pipe || s.when.pipe === pipe) && !rules.some((r) => r.name === s.name));
  const act = async (f: () => Promise<void>) => { setErr(''); try { await f(); } catch (e: any) { setErr(e?.message || 'That did not work. Try again.'); } };
  const blank = (): Rule => ({ id: newId(), name: '', enabled: true, when: { type: 'enter', pipe: pipe || 'leads', stage: '' }, wait: 0, actions: [newAction('task')] });
  return <div data-testid="automations">
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 14 }}>
      <Segmented value={tab} onChange={setTab} options={[{ value: 'rules', label: 'Automations' }, { value: 'history', label: 'What they did' }]} />
      <span style={{ flex: 1 }} />{isManager && session && <Btn kind="primary" icon="plus" onClick={() => setEdit(blank())}>New automation</Btn>}
    </div>
    {!session && <Notice>Automations run on your own server. These are examples of what you can switch on once your workspace is set up.</Notice>}
    {err && <Notice bad>{err}</Notice>}
    {session && state === 'error' && <Notice bad>Automations could not be loaded. Check your connection.</Notice>}
    {tab === 'rules' ? <>
      {mine.map((r) => <RuleRow key={r.id} r={r} n={counts[r.id] || {}} onToggle={() => act(() => saveRule({ ...r, enabled: !r.enabled }))} onEdit={() => setEdit(r)} onDelete={() => setGone(r)}
        warn={r.actions.some((a) => a.do === 'text') && !canText ? 'Texting isn’t connected, so texts will fail.' : r.actions.some((a) => a.do === 'email' || a.do === 'sign') && !canEmail ? 'Email isn’t connected, so messages can’t be delivered.' : ''} />)}
      {session && state === 'ready' && !mine.length && <p style={{ margin: '4px 0 18px', color: T.muted, fontSize: 13.5 }}>Nothing runs by itself yet. Start with one below, or make your own.</p>}
      {starters.length > 0 && (isManager || !session) && <><h3 style={{ fontSize: 14, fontWeight: 650, margin: '20px 0 10px' }}>Ready to use</h3>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(min(100%,300px),1fr))', gap: 10 }}>{starters.map((s) => <div key={s.name} style={{ ...box, padding: 14, display: 'flex', flexDirection: 'column', gap: 6 }}>
          <strong style={{ fontSize: 14 }}>{s.name}</strong><span style={{ fontSize: 12.5, color: T.muted, lineHeight: 1.45, flex: 1 }}>{sayWhen(s.when, names)}: {s.actions.map((a) => DO[a.do].label.toLowerCase()).join(', ')}.</span>
          {session && <Btn size="sm" icon="plus" onClick={() => setEdit({ ...structuredClone(s), id: newId(), enabled: true } as Rule)} style={{ alignSelf: 'flex-start' }}>Set up</Btn>}</div>)}</div></>}
    </> : <History runs={log} onRetry={(id) => act(() => retryRun(id))} />}
    {edit && <Editor rule={edit} canText={canText} canEmail={canEmail} onClose={() => setEdit(null)} />}
    {gone && <Confirm title={`Delete “${gone.name}”?`} body="It stops right away. What it already did stays." confirmLabel="Delete" danger onConfirm={() => { const g = gone; setGone(null); void act(() => removeRule(g.id)); }} onClose={() => setGone(null)} />}
  </div>;
}
const Notice = ({ children, bad }: any) => <div role={bad ? 'alert' : 'note'} style={{ padding: '10px 14px', borderRadius: 10, marginBottom: 14, fontSize: 13, background: bad ? '#FDECEB' : '#EEF5FF', color: bad ? '#A3221B' : '#0B4A8F' }}>{children}</div>;

function RuleRow({ r, n, warn, onToggle, onEdit, onDelete }: { r: Rule; n: Record<string, number>; warn: string; onToggle: () => void; onEdit: () => void; onDelete: () => void }) {
  return <div data-rule={r.name} style={{ ...box, padding: '14px 16px', marginBottom: 10, display: 'flex', gap: 14, alignItems: 'flex-start', opacity: r.enabled ? 1 : 0.7 }}>
    <span style={{ width: 34, height: 34, borderRadius: 10, flex: 'none', display: 'grid', placeItems: 'center', background: r.enabled ? '#E8F1FF' : '#F2F2F7', color: r.enabled ? '#0066CC' : T.faint }}><Icon name={WHEN.find((w) => w.value === r.when.type)?.icon || 'zap'} size={17} /></span>
    <div style={{ flex: 1, minWidth: 0 }}><div style={{ fontWeight: 650, fontSize: 14.5 }}>{r.name}</div><div style={{ fontSize: 13, color: T.muted, marginTop: 2 }}>{sayWhen(r.when, names)}</div>
      {r.actions.map((a, i) => <div key={i} style={{ display: 'flex', gap: 7, fontSize: 13, marginTop: 6, minWidth: 0 }}><Icon name={DO[a.do].icon} size={14} style={{ color: T.muted, marginTop: 2, flex: 'none' }} /><span style={{ overflow: 'hidden', textOverflow: 'ellipsis', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' }}>{i === 0 && r.wait ? sayWait(r.wait) + ' ' : ''}{sayAction(a, person)}</span></div>)}
      <div style={{ fontSize: 12.5, color: T.muted, marginTop: 8 }}>Last 30 days: {n.done || 0} done{n.skipped ? `, ${n.skipped} skipped` : ''}{n.failed ? <span style={{ color: '#C62820' }}>, {n.failed} failed</span> : ''}{n.waiting || n.job ? `, ${(n.waiting || 0) + (n.job || 0)} waiting` : ''}</div>
      {r.enabled && warn && <div style={{ fontSize: 12.5, color: '#A05A00', marginTop: 4 }}>{warn}</div>}</div>
    {isManager && <><IconButton icon="pencil" title={`Edit ${r.name}`} onClick={onEdit} /><IconButton icon="trash" title={`Delete ${r.name}`} onClick={onDelete} /><Toggle on={r.enabled} onChange={onToggle} label={`${r.name} on`} /></>}
  </div>;
}

function History({ runs, onRetry }: { runs: Run[]; onRetry: (id: string) => void }) {
  if (!runs.length) return <EmptyState icon="clock" title="Nothing yet" body="Every task, text, email and document an automation handles is listed here, including the ones it skipped and why." />;
  return <div style={{ ...box, overflow: 'hidden' }}>{runs.map((r, i) => <div key={r.id} data-run={r.status} style={{ display: 'flex', gap: 12, alignItems: 'center', padding: '11px 16px', borderTop: i ? `1px solid ${T.hair}` : 0 }}>
    <Icon name={DO[r.do].icon} size={16} style={{ color: T.muted, flex: 'none' }} />
    <div style={{ flex: 1, minWidth: 0 }}><div style={{ fontSize: 13.5, fontWeight: 600 }}>{r.name || 'Deleted record'}</div><div style={{ fontSize: 12.5, color: T.muted }}>{r.detail || (r.status === 'failed' ? 'It was interrupted. Check before trying again.' : DO[r.do].label)} · {r.rule}</div></div>
    <span style={{ fontSize: 12, color: T.faint }}><TimeAgo iso={new Date(r.updated * 1000).toISOString()} /></span><span style={{ fontSize: 12.5, fontWeight: 650, color: STATUS[r.status].color, width: 58 }}>{STATUS[r.status].label}</span>
    {r.status === 'failed' && isManager && <Btn size="sm" onClick={() => onRetry(r.id)}>Try again</Btn>}</div>)}</div>;
}

function Editor({ rule, canText, canEmail, onClose }: { rule: Rule; canText: boolean; canEmail: boolean; onClose: () => void }) {
  const [r, setR] = React.useState(rule); const [err, setErr] = React.useState(''); const [busy, setBusy] = React.useState(false); const [found, setFound] = React.useState<{ count: number; names: string[] } | null>(null);
  const w = r.when; const set = (p: Partial<Rule>) => setR((x) => ({ ...x, ...p })); const when = (p: Partial<When>) => set({ when: { ...w, ...p } });
  const defs = pipeDefs(); const def = defs.find((d) => d.id === (w.pipe || 'leads')) || defs[0];
  const stages = [...openStages(def), ...(w.type === 'enter' ? def.stages.filter((s) => s.final === 'lost') : [])].map((s) => ({ value: s.name, label: titleOf(s) }));
  const templates = esign.templates.map((t) => ({ value: t.id, label: t.name })); const doc = onDocument(w.type);
  const setAction = (i: number, p: any) => set({ actions: r.actions.map((a, j) => (j === i ? { ...a, ...p } : a)) as Action[] });
  const unit = r.wait && r.wait % 1440 === 0 ? 1440 : r.wait && r.wait % 60 === 0 ? 60 : 1; const [u, setU] = React.useState(unit);
  React.useEffect(() => { // how many people a time-based rule would reach today
    setFound(null); if (!timed(w.type) || !(Number(w.days) > 0)) return; let on = true;
    const t = setTimeout(() => { preview({ ...r, actions: [{ do: 'task', title: 'x', assignee: 'owner', days: 0, priority: 'normal' }] }).then((x) => { if (on) setFound(x); }).catch(() => {}); }, 400);
    return () => { on = false; clearTimeout(t); };
  }, [w.type, w.pipe, w.stage, w.days, w.doc]);
  const save = async () => { setBusy(true); setErr(''); try { await saveRule({ ...r, name: r.name.trim() || sayWhen(w, names) }); onClose(); } catch (e: any) { setErr(e?.message || 'It could not be saved'); setBusy(false); } };
  const kinds = (Object.keys(DO) as Action['do'][]).filter((k) => !doc || (k !== 'assign' && k !== 'sign'));
  return <Modal title={rule.name ? rule.name : 'New automation'} width={640} onClose={onClose} footer={<><Btn onClick={onClose}>Cancel</Btn><Btn kind="primary" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save'}</Btn></>}>
    <Field label="Name"><Input id="auto-name" aria-label="Name" value={r.name} placeholder={sayWhen(w, names)} onChange={(e: any) => set({ name: e.target.value })} /></Field>
    <h3 style={{ fontSize: 14.5, fontWeight: 700, margin: '18px 0 8px' }}>When</h3>
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(180px,1fr))', gap: 10 }}>
      <Select aria-label="What happens" value={w.type} onChange={(v: When['type']) => set({ when: { type: v, ...(onDocument(v) ? {} : { pipe: w.pipe || 'leads', stage: v === 'enter' || v === 'stuck' ? w.stage || '' : undefined }), ...(timed(v) ? { days: w.days || (v === 'expiring' ? 30 : 2) } : {}) }, actions: onDocument(v) ? r.actions.filter((a) => a.do !== 'assign' && a.do !== 'sign') : r.actions })} options={WHEN} />
      {!doc && <Select aria-label="Pipeline" value={w.pipe} onChange={(v: string) => when({ pipe: v, stage: '' })} options={defs.map((d) => ({ value: d.id, label: d.label }))} />}
      {(w.type === 'enter' || w.type === 'stuck') && <Select aria-label="Stage" value={w.stage || ''} onChange={(v: string) => when({ stage: v })} options={[{ value: '', label: w.type === 'stuck' ? 'Any stage' : 'Choose a stage' }, ...stages]} />}
      {w.type === 'expiring' && <Select aria-label="Paper" value={w.doc || ''} onChange={(v: string) => when({ doc: v })} options={[{ value: '', label: 'Any paper' }, ...DOCS.map((d) => ({ value: d, label: d }))]} />}
      {timed(w.type) && <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13.5 }}><Input type="number" min={1} max={365} aria-label="Days" value={w.days ?? ''} onChange={(e: any) => when({ days: e.target.value === '' ? undefined : +e.target.value })} style={{ width: 76 }} />{w.type === 'expiring' ? 'days before' : 'days'}</label>}
    </div>
    {timed(w.type) && <label style={{ display: 'flex', gap: 10, alignItems: 'flex-start', marginTop: 12, fontSize: 13, lineHeight: 1.45 }}><input type="checkbox" checked={!!r.existing} onChange={(e) => set({ existing: e.target.checked })} style={{ marginTop: 3 }} />
      <span>Also for people who already match{found ? <strong> ({found.count}{found.count ? `: ${found.names.join(', ')}${found.count > found.names.length ? '…' : ''}` : ''})</strong> : ''}{r.existing && reaches(r) && !!found?.count && <span style={{ display: 'block', color: '#A05A00' }}>All of them will be contacted after you save.</span>}</span></label>}
    <h3 style={{ fontSize: 14.5, fontWeight: 700, margin: '20px 0 8px' }}>Then</h3>
    <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13.5, marginBottom: 10 }}>Wait<Input type="number" min={0} aria-label="Wait" value={r.wait / u || 0} onChange={(e: any) => set({ wait: Math.max(0, Math.round((+e.target.value || 0) * u)) })} style={{ width: 76 }} />
      <Select aria-label="Wait unit" value={u} onChange={(v: any) => { set({ wait: Math.round((r.wait / u) * +v) }); setU(+v); }} options={[{ value: 1, label: 'minutes' }, { value: 60, label: 'hours' }, { value: 1440, label: 'days' }]} style={{ width: 120 }} />{w.type === 'enter' && !r.wait && <span style={{ color: T.muted, fontSize: 12.5 }}>It starts after 1 minute, so a move can be undone.</span>}</label>
    {r.actions.map((a, i) => <div key={i} data-action={a.do} style={{ ...box, borderRadius: 12, padding: 12, marginBottom: 10 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}><Icon name={DO[a.do].icon} size={16} /><strong style={{ fontSize: 13.5, flex: 1 }}>{DO[a.do].label}</strong><IconButton icon="trash" title="Remove this step" onClick={() => set({ actions: r.actions.filter((_, j) => j !== i) })} /></div>
      {a.do === 'task' && <><Input aria-label="Task title" value={a.title} onChange={(e: any) => setAction(i, { title: e.target.value })} /><div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(150px,1fr))', gap: 8, marginTop: 8 }}>
        <Select aria-label="Who does it" value={a.assignee} onChange={(v: string) => setAction(i, { assignee: v })} options={[{ value: 'owner', label: 'Their recruiter' }, ...TEAM.map((m) => ({ value: m.id, label: m.name }))]} />
        <Select aria-label="Due" value={a.days} onChange={(v: any) => setAction(i, { days: +v })} options={[...new Set([0, 1, 2, 3, 7, 14, 30, a.days])].sort((x, y) => x - y).map((d) => ({ value: d, label: d === 0 ? 'Due the same day' : d === 1 ? 'Due the next day' : `Due in ${d} days` }))} />
        <Select aria-label="Priority" value={a.priority} onChange={(v: string) => setAction(i, { priority: v })} options={['urgent', 'high', 'normal', 'low'].map((p) => ({ value: p, label: p[0].toUpperCase() + p.slice(1) }))} /></div></>}
      {a.do === 'text' && <><Textarea aria-label="Text" rows={3} maxLength={600} value={a.body} onChange={(e: any) => setAction(i, { body: e.target.value })} /><Words onPick={(x) => setAction(i, { body: a.body + x })} /><Hint>{canText ? '' : 'Texting isn’t connected yet. '}Sent between 8 AM and 9 PM your time. Never to anyone marked Do-Not-Contact, and only to leads who agreed to texts.</Hint></>}
      {a.do === 'email' && <><Input aria-label="Subject" value={a.subject} onChange={(e: any) => setAction(i, { subject: e.target.value })} style={{ marginBottom: 8 }} /><Textarea aria-label="Email" rows={6} value={a.body} onChange={(e: any) => setAction(i, { body: e.target.value })} /><Words onPick={(x) => setAction(i, { body: a.body + x })} />{!canEmail && <Hint>Email isn’t connected yet.</Hint>}</>}
      {a.do === 'sign' && <><Select aria-label="Documents" value={a.template} onChange={(v: string) => setAction(i, { template: v, templateName: templates.find((t) => t.value === v)?.label || '' })} options={[{ value: '', label: 'Choose a template' }, ...templates]} /><Hint>Goes out while someone on your team has QuickHire open. If something is missing, such as the pay rate, nothing is sent and you get a task instead.</Hint></>}
      {a.do === 'assign' && <><Select aria-label="Who gets them" value={a.to} onChange={(v: string) => setAction(i, { to: v })} options={[{ value: 'turn', label: 'Whoever has the fewest open leads' }, ...TEAM.map((m) => ({ value: m.id, label: m.name }))]} /><Hint>People who already have a recruiter keep them.</Hint></>}
    </div>)}
    {r.actions.length < 5 && <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>{kinds.map((k) => <Btn key={k} size="sm" icon="plus" onClick={() => set({ actions: [...r.actions, newAction(k)] })}>{DO[k].label}</Btn>)}</div>}
    {err && <div role="alert" style={{ marginTop: 14, color: '#C62820', fontSize: 13.5, fontWeight: 600 }}>{err}</div>}
  </Modal>;
}
const Hint = ({ children }: any) => <p style={{ fontSize: 12.5, color: T.muted, margin: '8px 0 0', lineHeight: 1.45 }}>{children}</p>;
const Words = ({ onPick }: { onPick: (x: string) => void }) => <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>{([['first', 'First name'], ['recruiter', 'Recruiter'], ['company', 'Company'], ['stage', 'Stage']] as const).map(([k, l]) => <button key={k} type="button" onClick={() => onPick(`{${k}}`)} style={{ height: 28, padding: '0 10px', borderRadius: 14, border: `1px solid ${T.border}`, background: '#fff', fontSize: 12.5, cursor: 'pointer', fontFamily: 'inherit' }}>+ {l}</button>)}</div>;
