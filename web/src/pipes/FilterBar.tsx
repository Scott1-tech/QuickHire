/* One search box that is also the filter: ready-made and saved filters on the
   left, conditions on the right, active conditions shown as chips inside. */
import React from 'react';
import { T } from '../tasks/lib';
import { SOURCES } from '../recruit/store';
import { QUALITY } from '../recruit/quality';
import { RECRUITERS, recruiterName } from './stages';
import { PipeDef, titleOf } from './lifecycle';
import { IconButton, SmallBtn, MenuLabel, BLUE } from './ui';

export interface Chips { mine: boolean; overdue: boolean; today: boolean; pastSla: boolean; noNext: boolean; ready: boolean; hot: boolean; review: boolean }
export const NO_CHIPS: Chips = { mine: false, overdue: false, today: false, pastSla: false, noNext: false, ready: false, hot: false, review: false };
export interface FilterState { chips: Chips; recruiter: string; stage: string; source: string; added: number; quality: string }
export const NO_FILTER: FilterState = { chips: NO_CHIPS, recruiter: 'all', stage: 'all', source: 'all', added: 0, quality: 'all' };
export interface Preset { id: string; name: string; f: FilterState }
export const CHIP_LABEL: Record<keyof Chips, string> = { mine: 'Mine', overdue: 'Overdue', today: 'Due today', noNext: 'Nothing planned', pastSla: 'Too long in stage', ready: 'Ready to move', hot: 'Hot', review: 'To review' };
const ADDED = [[0, 'Any time'], [1, 'Last 24 hours'], [7, 'Last 7 days'], [30, 'Last 30 days'], [90, 'Last 90 days']] as const;
const READY: { name: string; f: FilterState }[] = [
  { name: 'Everyone in progress', f: NO_FILTER }, { name: 'My people', f: { ...NO_FILTER, chips: { ...NO_CHIPS, mine: true } } },
  { name: 'My day: due today', f: { ...NO_FILTER, chips: { ...NO_CHIPS, mine: true, today: true } } }, { name: 'Needs attention', f: { ...NO_FILTER, chips: { ...NO_CHIPS, pastSla: true } } },
];
const eq = (a: FilterState, b: FilterState) => JSON.stringify(a) === JSON.stringify(b);
export const isFiltered = (f: FilterState) => !eq({ ...NO_FILTER, ...f }, NO_FILTER);

export function FilterBar({ def, f, q, onQ, onChange, presets, onPresets, compact }: { def: PipeDef; f: FilterState; q: string; onQ: (v: string) => void; onChange: (f: FilterState) => void; presets: Preset[]; onPresets: (p: Preset[]) => void; compact: boolean }) {
  const [open, setOpen] = React.useState(false); const [name, setName] = React.useState<string | null>(null); const ref = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', h); return () => document.removeEventListener('mousedown', h);
  }, [open]);
  const set = (p: Partial<FilterState>) => onChange({ ...f, ...p }); const chip = (k: keyof Chips) => set({ chips: { ...f.chips, [k]: !f.chips[k] } });
  const tags: { label: string; off: () => void }[] = [
    ...(Object.keys(CHIP_LABEL) as (keyof Chips)[]).filter((k) => f.chips[k]).map((k) => ({ label: CHIP_LABEL[k], off: () => chip(k) })),
    ...(f.recruiter !== 'all' ? [{ label: recruiterName(f.recruiter), off: () => set({ recruiter: 'all' }) }] : []),
    ...(f.stage !== 'all' ? [{ label: titleOf(def.stages.find((s) => s.name === f.stage)) || f.stage, off: () => set({ stage: 'all' }) }] : []),
    ...(f.source !== 'all' ? [{ label: SOURCES.find((s) => s.key === f.source)?.label || f.source, off: () => set({ source: 'all' }) }] : []),
    ...(f.quality && f.quality !== 'all' ? [{ label: f.quality, off: () => set({ quality: 'all' }) }] : []),
    ...(f.added ? [{ label: ADDED.find((a) => a[0] === f.added)![1], off: () => set({ added: 0 }) }] : []),
  ];
  const sel: React.CSSProperties = { width: '100%', height: 36, borderRadius: 8, border: '1px solid #C6CDD3', background: '#fff', padding: '0 8px', fontSize: 13, fontFamily: 'inherit', color: T.text };
  const saved = (p: { name: string; f: FilterState }, extra?: React.ReactNode) => <div key={p.name} style={{ display: 'flex', alignItems: 'center' }}><button type="button" aria-pressed={eq(p.f, f)} onClick={() => { onChange(p.f); setOpen(false); }} style={{ flex: 1, textAlign: 'left', border: 0, borderRadius: 7, padding: '8px 10px', fontSize: 13, cursor: 'pointer', fontFamily: 'inherit', background: eq(p.f, f) ? '#DDF0FF' : 'transparent', color: T.text, fontWeight: eq(p.f, f) ? 650 : 450 }}>{p.name}</button>{extra}</div>;
  return <div ref={ref} style={{ position: 'relative', flex: compact ? '1 1 100%' : '1 1 260px', maxWidth: compact ? 'none' : 620, minWidth: 0 }} onKeyDown={(e) => { if (e.key === 'Escape' && open) { e.stopPropagation(); setOpen(false); } }}>
    <div style={{ display: 'flex', alignItems: 'center', gap: 5, minHeight: 38, background: '#fff', borderRadius: 10, border: `1px solid ${open ? BLUE : T.border}`, padding: '3px 4px 3px 9px', overflowX: 'auto', scrollbarWidth: 'none' }}>
      {tags.map((t) => <span key={t.label} style={{ flex: 'none', display: 'inline-flex', alignItems: 'center', gap: 2, height: 26, padding: '0 3px 0 9px', borderRadius: 6, background: '#DDF0FF', color: '#0B4F91', fontSize: 12.5, fontWeight: 600 }}>{t.label}<IconButton icon="x" label={`Remove filter ${t.label}`} size={20} onClick={t.off} /></span>)}
      <input data-qh-search value={q} onChange={(e) => onQ(e.target.value)} onFocus={() => setOpen(true)} aria-label="Filter and search" placeholder={tags.length ? '+ search' : 'Filter and search'} style={{ flex: 1, minWidth: 90, height: 28, border: 0, outline: 'none', background: 'transparent', fontSize: 13.5, fontFamily: 'inherit', color: T.text }} />
      {(q || tags.length > 0) && <IconButton icon="x" label="Clear filters" size={28} onClick={() => { onQ(''); onChange(NO_FILTER); }} />}
      <IconButton icon="filter" label="Filters" size={28} onClick={() => setOpen((o) => !o)} />
    </div>
    {open && <div data-testid="filter-panel" style={{ position: 'absolute', top: 'calc(100% + 6px)', left: 0, zIndex: 60, width: compact ? '100%' : 'max(100%, 560px)', background: '#fff', borderRadius: 14, boxShadow: '0 18px 50px rgba(0,0,0,0.2)', display: 'flex', flexDirection: compact ? 'column' : 'row', overflow: 'hidden' }}>
      <div style={{ flex: compact ? 'none' : '0 0 210px', background: '#F5F8FA', padding: 8 }}><MenuLabel>Filters</MenuLabel>{READY.map((p) => saved(p))}{presets.map((p) => saved(p, <IconButton icon="x" label={`Delete filter ${p.name}`} size={24} onClick={() => onPresets(presets.filter((x) => x.id !== p.id))} />))}</div>
      <div style={{ flex: 1, padding: 14, minWidth: 0 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 12 }}>{(Object.keys(CHIP_LABEL) as (keyof Chips)[]).filter((k) => k !== 'review' || def.key === 'leads').map((k) => <button key={k} type="button" aria-pressed={f.chips[k]} onClick={() => chip(k)} style={{ height: 30, padding: '0 11px', borderRadius: 99, border: `1px solid ${f.chips[k] ? BLUE : '#D5DAE0'}`, background: f.chips[k] ? '#DDF0FF' : '#fff', color: f.chips[k] ? '#0B4F91' : T.text, fontSize: 12.5, fontWeight: 550, cursor: 'pointer', fontFamily: 'inherit' }}>{CHIP_LABEL[k]}</button>)}</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2,minmax(0,1fr))', gap: 10 }}>
          <label style={lab}>Responsible<select aria-label="Recruiter" value={f.recruiter} onChange={(e) => set({ recruiter: e.target.value })} style={sel}><option value="all">Anyone</option>{RECRUITERS.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></label>
          <label style={lab}>Stage<select value={f.stage} onChange={(e) => set({ stage: e.target.value })} style={sel}><option value="all">Any stage</option>{def.stages.filter((s) => !s.hidden && s.final !== 'handoff').map((s) => <option key={s.name} value={s.name}>{titleOf(s)}</option>)}</select></label>
          {def.key === 'leads' && <label style={lab}>Source<select value={f.source} onChange={(e) => set({ source: e.target.value })} style={sel}><option value="all">Any source</option>{SOURCES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}</select></label>}
          {def.key === 'leads' && <label style={lab}>Quality<select value={f.quality || 'all'} onChange={(e) => set({ quality: e.target.value })} style={sel}><option value="all">Any quality</option>{QUALITY.map((x) => <option key={x} value={x}>{x}</option>)}</select></label>}
          <label style={lab}>Added<select value={f.added} onChange={(e) => set({ added: +e.target.value })} style={sel}>{ADDED.map(([n, l]) => <option key={n} value={n}>{l}</option>)}</select></label>
        </div>
        <div style={{ display: 'flex', gap: 8, marginTop: 14, alignItems: 'center' }}>
          {name == null ? <SmallBtn icon="plus" label="Save this filter" onClick={() => setName('')} /> : <form style={{ display: 'flex', gap: 6, flex: 1 }} onSubmit={(e) => { e.preventDefault(); if (name.trim()) { onPresets([...presets, { id: Math.random().toString(36).slice(2), name: name.trim(), f }]); setName(null); } }}><input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Filter name" aria-label="Filter name" style={sel} /><button type="submit" style={{ height: 36, padding: '0 14px', border: 0, borderRadius: 8, background: BLUE, color: '#fff', fontWeight: 600, cursor: 'pointer' }}>Save</button></form>}
          <span style={{ flex: 1 }} /><SmallBtn label="Reset" onClick={() => { onChange(NO_FILTER); onQ(''); }} />
        </div>
      </div>
    </div>}
  </div>;
}
const lab: React.CSSProperties = { fontSize: 12, color: T.muted, display: 'flex', flexDirection: 'column', gap: 4 };
