/* The record that slides in from the right: stage arrows on top, facts you can
   edit on the left, and one timeline with a composer on the right. */
import React from 'react';
import { Hover } from '../lib/dc';
import { T, Icon } from '../tasks/lib';
import { SOURCES } from '../recruit/store';

import { QualityBadge, QualityReasons, ReviewBanner } from '../recruit/LeadReview';

import { canSendApplication } from '../recruit/intake';
import { rateLead } from '../recruit/quality';

import { PipeKey, RECRUITERS } from './stages';
import {
  PipeDef, CheckAction, stageOf, daysInStage, recordSla, checklistFor, nextStageOf, nextStepOf, readyToAdvance, ownerOf, NO_OWNER, fmtShortAgo, fmtDay, suggestedNextStep, stageDef, titleOf, openStages, finalStages, dueBucket,
} from './lifecycle';
import { nextTaskOf } from './service';
import { useEscape } from '../shell/useEscape';
import { SlaChip, ReadyBadge, PersonAvatar, ExampleTag, IconButton, SmallBtn, SectionLabel, Popover, MenuRow, BLUE } from './ui';
import { CustomField, funnels, pipeCfg, stageTitle } from './config';
import { fieldCatalog, customValue } from './cardfields';
import { StageBar } from './StageBar';

export interface PeekHandlers {
  onClose: () => void; onCall: () => void; onText: () => void; onTask: () => void; onOpenProfile: () => void;
  onMove: (stage: string) => void; onAction: (a: CheckAction) => void; onPlan: (title: string, due: Date) => void;
  onCompleteNext: () => void; onCompleteTask: (taskId: string) => void; onUpdate: (patch: any) => void; onAssign: (owner: string) => void;

  onNote: (t: string) => void; onSms: (t: string) => void; onFunnel: (f: string | null) => void; onDelete: () => void; onCustomize?: () => void; toast: (text: string, kind?: string) => void;

  onNote: (t: string) => void; onSms: (t: string) => void; onFunnel: (f: string | null) => void; onDelete: () => void; onSendApplication: () => void; onCustomize?: () => void;

}
export type Editable = { key: string; label: string; type?: CustomField['type'] | 'tel' | 'email'; options?: { value: string; label: string }[]; get: (r: any) => string; show?: (r: any) => string; set: (v: string) => any };
export const plain = (key: string, label: string, type?: Editable['type']): Editable => ({ key, label, type, get: (r) => String(r[key] ?? ''), set: (v) => ({ [key]: type === 'number' ? (v === '' ? null : +v) : v }) });
function editables(pipe: PipeKey): Editable[] {
  const base = [plain('phone', 'Phone', 'tel'), plain('email', 'Email', 'email')];
  if (pipe === 'leads') return [...base, plain('location', 'Location'), plain('licenseType', 'License'), plain('experienceYears', 'Experience, years', 'number'), plain('lane', 'Lane'), { ...plain('source', 'Source', 'select'), options: SOURCES.map((s) => ({ value: s.key, label: s.label })) }];
  return [...base, plain('carrier', 'Carrier'), plain('position', 'Position'), plain('experienceYears', 'Experience, years', 'number'), plain('lane', 'Lane'), ...(pipe === 'active' || pipe === 'hiring' ? [plain('truckNo', 'Truck')] : [])];
}
export const customEditable = (c: CustomField): Editable => ({ key: c.id, label: c.label, type: c.type, options: c.type === 'select' ? (c.options || []).map((o) => ({ value: o, label: o })) : c.type === 'yesno' ? [{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }] : undefined, get: (r) => String(r.custom?.[c.id] ?? ''), show: (r) => customValue(c, r), set: (v) => (r: any) => ({ custom: { ...(r.custom || {}), [c.id]: v } }) });

export function EditRow({ f, r, onSave }: { f: Editable; r: any; onSave: (patch: any) => void }) {
  const [on, setOn] = React.useState(false); const [v, setV] = React.useState(''); const value = f.get(r);
  const save = (x: string) => { setOn(false); if (x !== value) { const p = f.set(x); onSave(typeof p === 'function' ? p(r) : p); } };
  const box: React.CSSProperties = { width: '100%', height: 34, border: `1.5px solid ${BLUE}`, borderRadius: 8, padding: '0 9px', fontSize: 13.5, fontFamily: 'inherit', background: '#fff', color: T.text, outline: 'none' };
  const shown = f.show?.(r) || f.options?.find((o) => o.value === value)?.label || value;
  return <div style={{ padding: '6px 0' }}><div style={{ fontSize: 11.5, color: '#8A95A1', marginBottom: 1 }}>{f.label}</div>
    {!on ? <Hover as="button" type="button" data-edit={f.key} aria-label={`Edit ${f.label}`} onClick={() => { setV(value); setOn(true); }} style={{ display: 'block', width: 'calc(100% + 12px)', margin: '0 -6px', padding: '3px 6px', border: 0, borderRadius: 6, background: 'transparent', textAlign: 'left', fontSize: 13.5, fontFamily: 'inherit', color: shown ? T.text : '#B0B7BF', cursor: 'text', overflowWrap: 'anywhere' }} hover={{ background: '#F2F5F8' }}>{shown || 'Add'}</Hover>
      : f.options ? <select autoFocus aria-label={f.label} value={v} onChange={(e) => save(e.target.value)} onBlur={() => setOn(false)} style={box}><option value="">Not set</option>{f.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
        : <input autoFocus aria-label={f.label} type={f.type === 'yesno' || f.type === 'select' ? 'text' : f.type || 'text'} value={v} onChange={(e) => setV(e.target.value)} onBlur={() => save(v.trim())} onKeyDown={(e) => { if (e.key === 'Enter') save(v.trim()); if (e.key === 'Escape') { e.stopPropagation(); setOn(false); } }} style={box} />}
  </div>;
}

const at = (days: number) => { const d = new Date(); d.setDate(d.getDate() + days); d.setHours(9, 0, 0, 0); return d; };
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
function Composer({ def, r, h }: { def: PipeDef; r: any; h: PeekHandlers }) {
  const [tab, setTab] = React.useState<'activity' | 'note' | 'sms'>('activity'); const [text, setText] = React.useState(''); const sug = suggestedNextStep(stageOf(def.key, r));
  const [title, setTitle] = React.useState(sug); const [due, setDue] = React.useState(ymd(at(1))); const [time, setTime] = React.useState('09:00');
  React.useEffect(() => { setTitle(sug); setText(''); }, [r.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const send = () => { if (tab === 'activity') { if (!title.trim() || !due) return; h.onPlan(title.trim(), new Date(`${due}T${time || '09:00'}:00`)); return; } if (!text.trim()) return; if (tab === 'note') h.onNote(text); else h.onSms(text); setText(''); };
  const box: React.CSSProperties = { border: '1px solid #D5DAE0', borderRadius: 9, padding: '9px 11px', fontSize: 13.5, fontFamily: 'inherit', background: '#fff', color: T.text };
  return <div data-testid="composer" style={{ background: '#fff', borderRadius: 12, overflow: 'hidden', boxShadow: '0 1px 2px rgba(0,0,0,0.06)' }}>
    <div role="tablist" style={{ display: 'flex', gap: 4, padding: '4px 10px 0', borderBottom: `1px solid ${T.hair}`, overflowX: 'auto' }}>
      {([['activity', 'Activity'], ['note', 'Note'], ['sms', 'Text message']] as const).map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)} style={{ border: 0, background: 'transparent', padding: '10px 9px', fontSize: 13, fontWeight: tab === k ? 650 : 500, color: tab === k ? T.text : T.muted, boxShadow: tab === k ? `inset 0 -2px 0 ${BLUE}` : 'none', cursor: 'pointer', whiteSpace: 'nowrap', fontFamily: 'inherit' }}>{l}</button>)}
      <button type="button" onClick={h.onTask} style={{ border: 0, background: 'transparent', padding: '10px 9px', fontSize: 13, color: T.muted, cursor: 'pointer', fontFamily: 'inherit' }}>Task</button>
    </div>
    <div style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 9 }}>
      {tab === 'activity' ? <><input aria-label="What to do" value={title} onChange={(e) => setTitle(e.target.value)} style={box} /><div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}><input type="date" aria-label="Date" value={due} onChange={(e) => setDue(e.target.value)} style={{ ...box, padding: '6px 9px' }} /><input type="time" aria-label="Time" value={time} onChange={(e) => setTime(e.target.value)} style={{ ...box, padding: '6px 9px' }} />{[['Tomorrow', 1], ['3 days', 3], ['1 week', 7]].map(([l, n]) => <SmallBtn key={l} label={String(l)} onClick={() => setDue(ymd(at(+n)))} style={{ height: 34 }} />)}</div></>
        : <textarea rows={3} aria-label={tab === 'note' ? 'Note' : 'Text message'} value={text} onChange={(e) => setText(e.target.value)} placeholder={tab === 'note' ? 'Write a note for the team' : `Text ${String(r.name).split(' ')[0]}`} style={{ ...box, resize: 'vertical' }} />}
      <div><SmallBtn tone="primary" label={{ activity: 'Plan', note: 'Save note', sms: 'Send' }[tab]} onClick={send} /></div>
    </div>
  </div>;
}

export function RecordCard({ def, r, h, compact }: { def: PipeDef; r: any; h: PeekHandlers; compact: boolean }) {
  const now = Date.now(); const pipe = def.key; const stage = stageOf(pipe, r); const st = stageDef(def, stage); const isFinal = !!st?.final;
  const items = checklistFor(pipe, stage, r, now); const left = items.filter((x) => !x.done).length; const next = nextStepOf(pipe, r); const task = nextTaskOf(r);
  const nextKey = nextStageOf(def, stage); const nextDef = nextKey ? stageDef(def, nextKey) : null; const ready = readyToAdvance(def, r, now); const [limit, setLimit] = React.useState(20); const [close, setClose] = React.useState(false);
  const ref = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => { ref.current?.focus(); setLimit(20); }, [r.id]);
  useEscape(() => { if (!document.querySelector('[data-modal-open]')) h.onClose(); }, true, { blocking: false });
  const own = editables(pipe); const extra = (pipeCfg(def.id).custom || []).map(customEditable); const facts = fieldCatalog(pipe, def.id).filter((f) => !own.some((o) => o.key === f.key || (o.key === 'licenseType' && f.key === 'license') || (o.key === 'experienceYears' && f.key === 'experience') || (o.key === 'truckNo' && f.key === 'truck')) && f.key !== 'owner' && !f.key.startsWith('cf_')).flatMap((f) => { const x = f.get(r, now); return x ? [{ ...f, ...x }] : []; });
  const panel: React.CSSProperties = { background: '#fff', borderRadius: 12, padding: '14px 16px', boxShadow: '0 1px 2px rgba(0,0,0,0.06)' };
  const others = pipe === 'leads' ? [{ id: null as string | null, label: 'Leads' }, ...funnels().map((f) => ({ id: f.id as string | null, label: f.label || '' }))].filter((f) => (f.id || 'leads') !== def.id) : [];
  return <><div onClick={h.onClose} style={{ position: 'fixed', inset: 0, zIndex: 74, background: 'rgba(29,33,41,0.35)', animation: 'qhFade .15s ease' }} />
    <aside ref={ref} tabIndex={-1} role="dialog" aria-label={`${r.name} record`} data-peek={r.id} style={{ position: 'fixed', top: 0, right: 0, bottom: 0, width: compact ? '100vw' : 'min(1120px, calc(100vw - 72px))', zIndex: 75, background: '#EEF2F4', boxShadow: '-16px 0 50px rgba(0,0,0,0.2)', display: 'flex', flexDirection: 'column', outline: 'none', animation: 'qhSheetIn .2s ease' }}>
      <header style={{ flex: 'none', padding: compact ? '12px 12px 10px' : '16px 20px 12px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 12 }}>
          <PersonAvatar name={r.name} size={38} />
          <div style={{ flex: '1 1 200px', minWidth: 0 }}><div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}><h2 style={{ margin: 0, fontSize: 20, letterSpacing: '-0.02em' }}>{r.name}</h2>{r.example && <ExampleTag />}{!isFinal && <SlaChip days={daysInStage(pipe, r, now)} level={recordSla(def, r, now)} title={st?.maxDays ? `Limit ${st.maxDays} days` : 'No limit'} />}{ready && <ReadyBadge to={titleOf(nextDef)} />}</div><div style={{ fontSize: 12.5, color: T.muted, marginTop: 2 }}>{def.label} · {titleOf(st) || stageTitle(stage)}</div></div>
          {pipe === 'leads' && canSendApplication(r) && <SmallBtn icon="send" label="Send application" onClick={h.onSendApplication} />}<SmallBtn icon="phone" label="Call" tone="success" onClick={h.onCall} /><SmallBtn icon="externalLink" label="Full profile" onClick={h.onOpenProfile} />
          <span style={{ position: 'relative' }}><SmallBtn label={isFinal ? 'Reopen' : 'Close or move'} icon="chevronDown" onClick={() => setClose((o) => !o)} /><Popover open={close} onClose={() => setClose(false)} width={240}>
            {isFinal ? openStages(def).map((s) => <MenuRow key={s.name} dot={s.color} label={titleOf(s)} onClick={() => { setClose(false); h.onMove(s.name); }} />) : finalStages(def).map((s) => <MenuRow key={s.name} dot={s.color} label={s.label || titleOf(s)} onClick={() => { setClose(false); h.onMove(s.name); }} />)}
            {others.map((f) => <MenuRow key={f.label} icon="columns" label={`Move to ${f.label}`} onClick={() => { setClose(false); h.onFunnel(f.id); }} />)}
            <MenuRow icon="trash" danger label="Delete" onClick={() => { setClose(false); h.onDelete(); }} />
          </Popover></span>
          <IconButton icon="x" label="Close" onClick={h.onClose} size={34} />
        </div>
        <StageBar def={def} stage={stage} onMove={h.onMove} />
      </header>
      <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: compact ? '4px 12px 24px' : '4px 20px 28px', display: 'grid', gridTemplateColumns: compact ? 'minmax(0,1fr)' : 'minmax(280px,360px) minmax(0,1fr)', gap: 14, alignItems: 'start' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, order: compact ? 2 : 0 }}>
          <section style={panel}><SectionLabel right={h.onCustomize && <button type="button" onClick={h.onCustomize} style={linkBtn}>Add your own field</button>}>About</SectionLabel>
            <EditRow f={{ ...plain('name', 'Name'), set: (v) => (v ? { name: v } : {}) }} r={r} onSave={h.onUpdate} />
            {own.map((f) => <EditRow key={f.key} f={f} r={r} onSave={h.onUpdate} />)}{extra.map((f) => <EditRow key={f.key} f={f} r={r} onSave={h.onUpdate} />)}
            <EditRow f={{ key: 'owner', label: 'Responsible', type: 'select', options: [...(pipe === 'leads' && !r.ownerId ? [{ value: '', label: NO_OWNER }] : []), ...RECRUITERS.map((u) => ({ value: u.id, label: u.name }))], get: (x) => (pipe === 'leads' && !x.ownerId ? '' : ownerOf(pipe, x)), set: (v) => ({ owner: v }) }} r={r} onSave={(p) => p.owner && h.onAssign(p.owner)} />
          </section>
          {pipe === 'leads' && <section style={panel}><SectionLabel right={<QualityBadge lead={r} />}>Lead quality</SectionLabel><QualityReasons lead={r} /></section>}
          {facts.length > 0 && <section style={panel}><SectionLabel>At a glance</SectionLabel><dl style={{ margin: 0, display: 'grid', gridTemplateColumns: '110px minmax(0,1fr)', gap: '7px 10px', fontSize: 13 }}>{facts.map((f) => <React.Fragment key={f.key}><dt style={{ color: '#8A95A1' }}>{f.label}</dt><dd style={{ margin: 0, color: f.color || T.text }}>{f.text}</dd></React.Fragment>)}</dl></section>}
          {pipe === 'leads' && (() => { const q = rateLead(r); return <section style={panel} data-testid="lead-quality"><SectionLabel right={<span style={{ fontSize: 12.5, fontWeight: 650, color: q.label === 'High quality' ? '#248A3D' : q.label === 'Low quality' ? '#C62820' : '#525C69' }}>{q.label}</span>}>Lead quality</SectionLabel>{q.reasons.slice(0, 5).map((x) => <div key={x.text} style={{ display: 'flex', gap: 8, padding: '3px 0', fontSize: 13 }}><span style={{ width: 12, fontWeight: 700, color: x.points > 0 ? '#248A3D' : '#C62820' }}>{x.points > 0 ? '+' : '−'}</span>{x.text}</div>)}{q.missing.length > 0 && <div style={{ fontSize: 12.5, color: T.muted, marginTop: 5 }}>Ask about: {q.missing.join(', ')}</div>}</section>; })()}
          {items.length > 0 && <section style={panel}><SectionLabel right={<span style={{ fontSize: 12, color: T.faint }}>{items.length - left} of {items.length}</span>}>Before moving on</SectionLabel>
            {items.map((it) => <div key={it.key} style={{ display: 'flex', alignItems: 'center', gap: 9, padding: '7px 0' }}><span aria-hidden style={{ width: 18, height: 18, flex: 'none', borderRadius: 99, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', background: it.done ? '#34C759' : '#fff', border: it.done ? 0 : '1.5px solid #C6CDD3', color: '#fff' }}>{it.done && <Icon name="check" size={12} />}</span><span style={{ flex: 1, fontSize: 13, color: it.done ? T.faint : T.text }}>{it.label}</span>{!it.done && it.action && <SmallBtn label={it.action.label} onClick={() => (it.action!.kind === 'openProfile' ? h.onOpenProfile() : h.onAction(it.action!))} style={{ height: 26, fontSize: 11.5 }} />}</div>)}
            {!isFinal && nextDef && <SmallBtn tone={ready ? 'primary' : 'default'} icon="arrowRight" label={nextDef.label || `Move to ${titleOf(nextDef)}`} onClick={() => h.onMove(nextKey!)} style={{ width: '100%', height: 34, marginTop: 8 }} />}</section>}
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, minWidth: 0 }}>
          {pipe === 'leads' && r.review && <ReviewBanner lead={r} toast={h.toast} />}
          <Composer def={def} r={r} h={h} />
          {next ? <TimeRow color={dueBucket(next.due, now) === 'overdue' ? '#FF5752' : '#7BD500'} icon="clock"><div style={{ flex: 1, minWidth: 0 }}><b style={{ fontSize: 13.5 }}>{next.title}</b><div style={{ fontSize: 12, color: dueBucket(next.due, now) === 'overdue' ? '#C62820' : T.muted }}>{next.due ? `${new Date(next.due).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}${dueBucket(next.due, now) === 'overdue' ? ' · overdue' : ''}` : 'No date'}</div></div><SmallBtn icon="check" label="Done" onClick={h.onCompleteNext} /></TimeRow>
            : !isFinal && <TimeRow color="#FFA900" icon="alert"><span style={{ flex: 1, fontSize: 13 }}>Nothing is planned. Add an activity so {String(r.name).split(' ')[0]} isn’t forgotten.</span></TimeRow>}
          {task && <TimeRow color="#2FC6F6" icon="listChecks"><div style={{ flex: 1, minWidth: 0 }}><b style={{ fontSize: 13.5 }}>{task.title}</b>{task.due && <div style={{ fontSize: 12, color: T.muted }}>Task due {fmtDay(task.due)}</div>}</div><SmallBtn icon="check" label="Done" onClick={() => h.onCompleteTask(task.id)} /></TimeRow>}
          <div style={{ textAlign: 'center', fontSize: 11.5, color: '#8A95A1', margin: '4px 0 0' }}>History</div>
          {(r.activities || []).length === 0 && <div style={{ textAlign: 'center', fontSize: 13, color: T.faint, padding: 16 }}>Calls, texts, notes and stage changes will show here.</div>}
          {(r.activities || []).slice(0, limit).map((a: any, i: number) => <TimeRow key={a.id || i} color="#C6CDD3" icon={ACT_ICON[a.type] || 'circle'}><div style={{ flex: 1, minWidth: 0 }}><div style={{ fontSize: 13.5, fontWeight: a.type === 'note' ? 500 : 600, overflowWrap: 'anywhere' }}>{a.type === 'note' ? a.detail || a.title : a.title}</div>{a.detail && a.type !== 'note' && <div style={{ fontSize: 12.5, color: T.muted, marginTop: 2, overflowWrap: 'anywhere' }}>{a.detail}</div>}<div style={{ fontSize: 11.5, color: T.faint, marginTop: 3 }}>{a.user} · {fmtShortAgo(a.at, now)}</div></div></TimeRow>)}
          {(r.activities || []).length > limit && <SmallBtn label="Show older" onClick={() => setLimit((l) => l + 30)} />}
        </div>
      </div>
    </aside></>;
}
function TimeRow({ color, icon, children }: any) {
  return <div style={{ display: 'flex', gap: 10, alignItems: 'stretch' }}><span style={{ width: 30, height: 30, marginTop: 6, flex: 'none', borderRadius: 99, background: color, color: color === '#C6CDD3' ? '#525C69' : '#1D1D1F', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}><Icon name={icon} size={14} /></span><div style={{ flex: 1, minWidth: 0, background: '#fff', borderRadius: 10, padding: '10px 13px', display: 'flex', alignItems: 'center', gap: 10, boxShadow: '0 1px 2px rgba(0,0,0,0.05)' }}>{children}</div></div>;
}
const linkBtn: React.CSSProperties = { border: 0, background: 'transparent', color: BLUE, fontSize: 12, fontWeight: 600, cursor: 'pointer', padding: 0, fontFamily: 'inherit' };
const ACT_ICON: Record<string, string> = { lead: 'plus', anna: 'sparkles', comm: 'phone', note: 'fileText', stage: 'arrowRight', assignment: 'users', document: 'fileText', task: 'listChecks', decision: 'checkCircle', archive: 'ban', consent: 'shield', system: 'alert', lifecycle: 'repeat', call: 'phone', text: 'message', email: 'mail', request: 'mail', offer: 'briefcase', compliance: 'shield', step: 'checkCircle', docusign: 'sign' };
