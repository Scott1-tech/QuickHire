/* The parts of a task that ClickUp users miss first: repeat, waiting on,
   estimate, time tracking, the team's own fields, and picking a real person. */
import React from 'react';
import { useRemoteSearch } from '../shell/workset';
import { T, Icon, Menu, MenuItem, Avatar, fmtDate, iso } from './lib';
import { CARRIERS, PEOPLE, nameOf } from './data';
import { MY_ID, session } from '../shell/session';
import { loadTasks } from './persist';
import { blockers, circular, fmtTime, Load, parseTime, Repeat, sayRepeat, TimeEntry, trackedMin, workload } from './extras';
import { CustomField, pipeCfg, usePipeConfig } from '../pipes/config';
import { store as hire } from '../hire/store';
import { store as recruit } from '../recruit/store';

const pill: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: 6, height: 28, padding: '0 9px', borderRadius: 8, border: `1px solid ${T.border}`, background: '#fff', fontSize: 12.5, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', color: T.text };
const input: React.CSSProperties = { height: 30, borderRadius: 8, border: `1px solid ${T.border}`, padding: '0 9px', fontSize: 13, fontFamily: 'inherit', outline: 'none', background: '#fff', color: T.text, minWidth: 0 };
/** The team's own carriers; the example names only in the demo. */
export const carrierNames = (): string[] => (session ? (hire.carriers || []).map((c: any) => c.name).filter(Boolean) : CARRIERS);
export const taskFields = (): CustomField[] => pipeCfg('tasks').custom || [];

export function RepeatField({ value, onChange }: { value?: Repeat | null; onChange: (r: Repeat | null) => void }) {
  const r = value || null;
  return <span style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
    <select aria-label="Repeat" value={r?.unit || ''} onChange={(e) => onChange(e.target.value ? { every: r?.every || 1, unit: e.target.value as Repeat['unit'], from: r?.from || 'due' } : null)} style={input}>
      <option value="">Does not repeat</option><option value="day">Daily</option><option value="week">Weekly</option><option value="month">Monthly</option></select>
    {r && <><label style={{ fontSize: 12.5, color: T.muted, display: 'inline-flex', alignItems: 'center', gap: 5 }}>every<input type="number" min={1} max={99} aria-label="Repeat every" value={r.every} onChange={(e) => onChange({ ...r, every: Math.min(99, Math.max(1, +e.target.value || 1)) })} style={{ ...input, width: 52 }} />{r.unit}{r.every === 1 ? '' : 's'}</label>
      <select aria-label="Repeat from" value={r.from} onChange={(e) => onChange({ ...r, from: e.target.value as Repeat['from'] })} style={input}><option value="due">from the due date</option><option value="done">after it’s done</option></select></>}
  </span>;
}

export function WaitsFor({ task, onChange }: { task: any; onChange: (ids: string[]) => void }) {
  const [q, setQ] = React.useState(''); const all = loadTasks(); const ids: string[] = task.waitsFor || [];
  const options = all.filter((t) => t.status !== 'complete' && !ids.includes(t.id) && !circular(task, t.id, all) && t.title.toLowerCase().includes(q.toLowerCase())).slice(0, 8);
  return <span style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
    {ids.map((id) => { const t = all.find((x) => x.id === id); return t ? <span key={id} style={{ ...pill, cursor: 'default', maxWidth: 230, color: t.status === 'complete' ? T.faint : T.text }}><span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', textDecoration: t.status === 'complete' ? 'line-through' : 'none' }}>{t.title}</span>
      <button type="button" aria-label={`Stop waiting for ${t.title}`} onClick={() => onChange(ids.filter((x) => x !== id))} style={{ border: 0, background: 'none', padding: 0, cursor: 'pointer', color: T.faint, display: 'flex' }}><Icon name="x" size={12} /></button></span> : null; })}
    <Menu width={280} trigger={<button type="button" aria-label="Add a task to wait for" style={{ ...pill, color: T.muted }}><Icon name="plus" size={12} />{ids.length ? '' : 'Choose a task'}</button>}>
      {(close: any) => <div onClick={(e) => e.stopPropagation()}><input autoFocus aria-label="Find a task" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a task" style={{ ...input, width: '100%', marginBottom: 6 }} />
        {options.map((t) => <MenuItem key={t.id} label={t.title} onClick={() => { onChange([...ids, t.id]); setQ(''); close(); }} />)}{!options.length && <div style={{ padding: 8, fontSize: 12.5, color: T.faint }}>No other open tasks</div>}</div>}
    </Menu></span>;
}
export function WaitingChip({ task }: { task: any }) {
  const b = task.waitsFor?.length ? blockers(task, loadTasks()) : [];
  return b.length ? <span data-waiting title={`Waiting for: ${b.map((x: any) => x.title).join(', ')}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 3, color: '#A05A00' }}><Icon name="clock" size={12} />waiting</span> : null;
}

export function Estimate({ value, onChange }: { value?: number; onChange: (m: number) => void }) {
  const [v, setV] = React.useState(value ? fmtTime(value) : ''); const [bad, setBad] = React.useState(false); React.useEffect(() => setV(value ? fmtTime(value) : ''), [value]);
  const save = () => { const m = parseTime(v); if (m == null) { setBad(true); return; } setBad(false); if (m !== (value || 0)) onChange(m); setV(m ? fmtTime(m) : ''); };
  return <span><input aria-label="Time estimate" value={v} onChange={(e) => { setV(e.target.value); setBad(false); }} onBlur={save} onKeyDown={(e) => { if (e.key === 'Enter') save(); }} placeholder="1h 30m" style={{ ...input, width: 96, borderColor: bad ? '#FF3B30' : T.border }} />{bad && <span role="alert" style={{ marginLeft: 8, fontSize: 12, color: '#C62820' }}>Write it like 1h 30m</span>}</span>;
}
export function TimeTracker({ task, onChange }: { task: any; onChange: (p: any) => void }) {
  const [, tick] = React.useReducer((x) => x + 1, 0); const [add, setAdd] = React.useState(''); const running = task.timer;
  React.useEffect(() => { if (!running) return; const t = setInterval(tick, 1000); return () => clearInterval(t); }, [running]);
  const total = trackedMin(task); const live = running ? (Date.now() - +new Date(running.start)) / 6e4 : 0;
  const entry = (min: number): TimeEntry => ({ id: 'tt' + Date.now(), who: MY_ID, min: Math.max(1, Math.round(min)), at: new Date().toISOString() });
  const put = () => { const m = parseTime(add); if (m) { onChange({ tracked: [...(task.tracked || []), entry(m)] }); setAdd(''); } };
  return <span style={{ display: 'inline-flex', gap: 7, alignItems: 'center', flexWrap: 'wrap' }}>
    <button type="button" data-timer={running ? 'on' : 'off'} onClick={() => onChange(running ? { timer: null, tracked: [...(task.tracked || []), { ...entry(live), who: running.who }] } : { timer: { who: MY_ID, start: new Date().toISOString() } })} style={{ ...pill, color: running ? '#C62820' : '#0066CC' }}><Icon name="clock" size={13} />{running ? `Stop · ${fmtTime(live)}` : 'Start'}</button>
    {total > 0 && <strong style={{ fontSize: 13 }} title={(task.tracked as TimeEntry[]).map((e) => `${nameOf(e.who)}: ${fmtTime(e.min)}, ${fmtDate(iso(e.at))}`).join('\n')}>{fmtTime(total)}{task.estimate ? <span style={{ fontWeight: 400, color: total > task.estimate ? '#C62820' : T.muted }}> of {fmtTime(task.estimate)}</span> : null}</strong>}
    <input aria-label="Add time" value={add} onChange={(e) => setAdd(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') put(); }} onBlur={put} placeholder="+ 20m" style={{ ...input, width: 66 }} /></span>;
}

export function CustomValue({ f, value, onChange }: { f: CustomField; value: any; onChange: (v: any) => void }) {
  const [v, setV] = React.useState(value ?? ''); React.useEffect(() => setV(value ?? ''), [value]); const save = () => { if (v !== (value ?? '')) onChange(v); };
  if (f.type === 'select' || f.type === 'yesno') return <select aria-label={f.label} value={value ?? ''} onChange={(e) => onChange(e.target.value)} style={input}><option value="">Not set</option>{(f.type === 'yesno' ? ['Yes', 'No'] : f.options || []).map((o) => <option key={o}>{o}</option>)}</select>;
  return <input aria-label={f.label} type={f.type === 'number' ? 'number' : f.type === 'date' ? 'date' : 'text'} value={v} onChange={(e) => setV(e.target.value)} onBlur={save} onKeyDown={(e) => { if (e.key === 'Enter') save(); }} placeholder="Add" style={{ ...input, width: 190 }} />;
}
export function useTaskFields() { usePipeConfig(); return taskFields(); }

/** Choose a lead or driver by name, so the task is really linked to them. */
export function PersonPicker({ value, onPick }: { value: string; onPick: (p: { related: string; relatedType: string; recordKind?: string; recordId?: string; carrier?: string }) => void }) {
  const [q, setQ] = React.useState(value); const [open, setOpen] = React.useState(false); const [at, setAt] = React.useState(0); React.useEffect(() => setQ(value), [value]);
  const s = q.trim().toLowerCase(); useRemoteSearch(open ? q : '');
  const found = !s ? [] : [...(hire.drivers || []).filter((d: any) => !d.archived).map((d: any) => ({ kind: 'driver', r: d })), ...(recruit.leads || []).filter((l: any) => !l.archived && !l.convertedTo).map((l: any) => ({ kind: 'lead', r: l }))].filter((x) => x.r.name.toLowerCase().includes(s) || String(x.r.phone || '').includes(s)).slice(0, 7);
  const pick = (x: any) => { onPick({ related: x.r.name, relatedType: x.kind === 'lead' ? 'candidate' : 'driver', recordKind: x.kind, recordId: x.r.id, carrier: x.r.carrier || '' }); setQ(x.r.name); setOpen(false); };
  return <div style={{ position: 'relative' }} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) { setOpen(false); if (!q.trim() && value) onPick({ related: '', relatedType: '' }); else setQ(value); } }}>
    <input role="combobox" aria-expanded={open && found.length > 0} aria-label="Driver or lead" value={q} onChange={(e) => { setQ(e.target.value); setOpen(true); setAt(0); }} onFocus={() => setOpen(true)} placeholder="Driver or lead"
      onKeyDown={(e) => { if (e.key === 'ArrowDown') { e.preventDefault(); setAt((i) => Math.min(found.length - 1, i + 1)); } if (e.key === 'ArrowUp') { e.preventDefault(); setAt((i) => Math.max(0, i - 1)); } if (e.key === 'Enter' && open && found[at]) { e.preventDefault(); pick(found[at]); } }} style={{ ...input, height: 34, width: '100%', borderRadius: 10 }} />
    {open && found.length > 0 && <div role="listbox" style={{ position: 'absolute', zIndex: 5, top: 38, left: 0, right: 0, background: '#fff', border: `1px solid ${T.border}`, borderRadius: 10, boxShadow: '0 12px 30px rgba(0,0,0,0.16)', padding: 4 }}>
      {found.map((x, i) => <button key={x.kind + x.r.id} type="button" role="option" aria-selected={i === at} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(x)} style={{ display: 'flex', alignItems: 'center', gap: 8, width: '100%', border: 0, borderRadius: 7, padding: '7px 8px', background: i === at ? '#F2F2F7' : '#fff', cursor: 'pointer', fontFamily: 'inherit', fontSize: 13, textAlign: 'left' }}><Avatar name={x.r.name} size={22} /><span style={{ flex: 1, minWidth: 0 }}>{x.r.name}</span><span style={{ fontSize: 12, color: T.muted }}>{x.kind === 'lead' ? 'Lead' : 'Driver'}</span></button>)}</div>}
  </div>;
}

const WEEK = 40 * 60;
export function WorkloadView({ tasks, onOpen }: { tasks: any[]; onOpen: (person: string) => void }) {
  const rows: Load[] = workload(tasks, PEOPLE);
  return <div data-testid="workload" style={{ background: '#fff', border: `1px solid ${T.border}`, borderRadius: 14, padding: '6px 18px 14px' }}>
    <p style={{ fontSize: 13, color: T.muted, margin: '12px 0' }}>Work that is late or due in the next 7 days. The bar compares the estimated hours left with a 40-hour week.</p>
    {rows.map((r) => { const share = r.minutes / WEEK; return <button key={r.id} type="button" onClick={() => onOpen(r.id)} style={{ display: 'grid', gridTemplateColumns: 'minmax(130px,200px) minmax(80px,1fr) minmax(150px,auto)', gap: 14, alignItems: 'center', width: '100%', border: 0, borderTop: `1px solid ${T.hair}`, background: 'none', padding: '12px 0', textAlign: 'left', cursor: 'pointer', fontFamily: 'inherit', color: T.text }}>
      <span style={{ display: 'flex', alignItems: 'center', gap: 9, fontWeight: 600, fontSize: 13.5, minWidth: 0 }}><Avatar name={r.name} size={26} /><span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.name}</span></span>
      <span style={{ height: 14, borderRadius: 4, background: '#F0F1F4', overflow: 'hidden' }}><span style={{ display: 'block', height: '100%', width: `${Math.min(100, share * 100)}%`, background: share > 1 ? '#D92D20' : '#2A78D6' }} /></span>
      <span style={{ fontSize: 13 }}><strong>{fmtTime(r.minutes)}</strong>{share > 1 ? <span style={{ color: '#C62820' }}> · too much</span> : ''}<span style={{ display: 'block', color: T.muted, fontSize: 12.5 }}>{r.week} due{r.overdue ? `, ${r.overdue} late` : ''}, {r.open} open{r.unsized ? `, ${r.unsized} without an estimate` : ''}</span></span></button>; })}
  </div>;
}
export { sayRepeat };
