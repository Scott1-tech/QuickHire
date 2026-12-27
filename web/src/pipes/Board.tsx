/* Kanban board: coloured stage headers you can rename, recolour, reorder and
   add between; quick add in every column; activity counters on every card; and
   a drop bar for closing, handing off or deleting that appears while dragging. */
import React from 'react';
import { T, Icon } from '../tasks/lib';
import { pipeCfg } from './config';
import { quickFields, quickValues } from './quick';
import { PipeKey, recruiterName } from './stages';
import {
  PipeDef, StageDef, ColumnMetric, stageOf, daysInStage, recordSla, readyToAdvance, nextStageOf, nextStepOf, ownerOf, titleOf, openStages, finalStages, sortForColumn, fmtDay, dueBucket,
} from './lifecycle';
import { SlaChip, ReadyBadge, PersonAvatar, ExampleTag, IconButton, Popover, MenuRow, MenuLabel, MenuSep, SmallBtn, BLUE } from './ui';
import { cardLines } from './cardfields';
import { PALETTE, funnels } from './config';
import { arrow, inkOn } from './StageBar';

export interface BoardHandlers {
  onOpen: (id: string) => void;
  onMove: (id: string, stage: string) => void;
  onCall: (id: string) => void;
  onText: (id: string) => void;
  onTask: (id: string) => void;
  onPlan: (id: string, title: string, due: Date) => void;
  onDone: (id: string) => void;
  onHandoff: (id: string) => void;
  onDelete: (id: string) => void;
  onFunnel: (id: string, funnel: string | null) => void;
  onQuickAdd: (stage: string, v: any) => boolean;
  onSelect: (id: string) => void;
  editStage: (key: string, patch: { title?: string; color?: string }) => void;
  addStageAfter: (key: string | null, title: string, color: string) => void;
  reorder: (key: string, before: string | null) => void;
  removeStage: (key: string) => void;
}
interface BoardProps extends BoardHandlers {
  def: PipeDef;
  records: any[];
  metrics: Record<string, ColumnMetric>;
  collapsed: string[];
  onToggleCollapse: (stage: string) => void;
  selected: Set<string>;
  canEdit: boolean;
  compact: boolean;
  /** Large companies: the metrics are the server's counts, and more cards come from there. */
  onMore?: (stage: string) => void;
}
const PAGE = 25;
const CARD = 'text/x-qh-card', STAGE = 'text/x-qh-stage';

export function Board(p: BoardProps) {
  const { def } = p; const now = Date.now();
  const [over, setOver] = React.useState<string | null>(null);
  const [drag, setDrag] = React.useState<{ kind: 'card' | 'stage'; id: string } | null>(null);
  const [adding, setAdding] = React.useState<string | null>(null); // key the new stage goes after
  const ref = React.useRef<{ kind: 'card' | 'stage'; id: string } | null>(null);
  const open = openStages(def); const known = new Set(def.stages.map((s) => s.name));
  const rows = (name: string, i: number) => sortForColumn(def, p.records.filter((r) => { const s = stageOf(def.key, r); return s === name || (i === 0 && !known.has(s)); }), now);
  // the drop bar is added a tick later: changing the page inside dragstart cancels the drag in Chrome
  const begin = (kind: 'card' | 'stage', id: string) => (e: React.DragEvent) => { e.stopPropagation(); e.dataTransfer.setData('text/plain', id); e.dataTransfer.setData(kind === 'card' ? CARD : STAGE, id); e.dataTransfer.effectAllowed = 'move'; ref.current = { kind, id }; setTimeout(() => setDrag(ref.current), 0); };
  React.useEffect(() => { if (drag) document.body.dataset.qhDragging = '1'; else delete document.body.dataset.qhDragging; return () => { delete document.body.dataset.qhDragging; }; }, [drag]);
  // a card dropped outside the board may be gone before it can report the end of the drag
  React.useEffect(() => { if (!drag) return; const h = () => setTimeout(end, 0); window.addEventListener('drop', h, true); window.addEventListener('dragend', h, true); return () => { window.removeEventListener('drop', h, true); window.removeEventListener('dragend', h, true); }; }, [drag]);
  const end = () => { ref.current = null; setDrag(null); setOver(null); };
  const zone = (key: string, onDrop: (d: { kind: 'card' | 'stage'; id: string }) => void, accepts: 'card' | 'both' = 'card') => ({
    onDragOver: (e: React.DragEvent) => { if (accepts === 'card' && ref.current?.kind === 'stage') return; e.preventDefault(); e.dataTransfer.dropEffect = 'move'; if (over !== key) setOver(key); },
    onDragLeave: (e: React.DragEvent) => { if (!(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node)) setOver((o) => (o === key ? null : o)); },
    onDrop: (e: React.DragEvent) => { e.preventDefault(); const d = ref.current || (e.dataTransfer.getData('text/plain') ? { kind: 'card' as const, id: e.dataTransfer.getData('text/plain') } : null); end(); if (d) onDrop(d); },
  });
  const col = p.compact ? 268 : 250;
  const others = def.key === 'leads' ? [{ id: null as string | null, label: 'Leads' }, ...funnels().map((f) => ({ id: f.id as string | null, label: f.label || 'Pipeline' }))].filter((f) => (f.id || 'leads') !== def.id) : [];

  return <div style={{ flex: 1, minHeight: 0, position: 'relative', display: 'flex' }}>
    <div data-testid="board" style={{ flex: 1, minWidth: 0, overflow: 'auto hidden', paddingBottom: 10 }}>
      <div style={{ display: 'flex', height: '100%', minWidth: '100%', width: 'max-content' }}>
        {open.map((st, i) => <React.Fragment key={st.name}>
          <Column p={p} st={st} first={i === 0} cards={rows(st.name, i)} metric={p.metrics[st.name]} width={col} now={now} over={over === st.name} dragging={drag} begin={begin} end={end}
            zone={zone(st.name, (d) => { if (d.kind === 'card') p.onMove(d.id, st.name); else if (d.id !== st.name) { const from = open.findIndex((s) => s.name === d.id); p.reorder(d.id, from < i ? open[i + 1]?.name || null : st.name); } }, p.canEdit ? 'both' : 'card')}
            onAddAfter={() => setAdding(st.name)} />
          {adding === st.name && <NewStage width={col} onCancel={() => setAdding(null)} onAdd={(t, c) => { p.addStageAfter(st.name, t, c); setAdding(null); }} color={PALETTE[(open.length * 2) % PALETTE.length]} />}
        </React.Fragment>)}
      </div>
    </div>
    {drag?.kind === 'card' && <div data-testid="drop-bar" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, zIndex: 40, display: 'flex', gap: 8, padding: 10, borderRadius: 14, background: 'rgba(29,33,41,0.92)', boxShadow: '0 -8px 30px rgba(0,0,0,0.2)', animation: 'qhSlideUp .15s ease' }}>
      {finalStages(def).slice().reverse().map((s) => <DropTarget key={s.name} name={s.name} label={s.label || titleOf(s)} icon={s.final === 'lost' ? 'ban' : 'arrowRight'} color={s.final === 'lost' ? '#FF6961' : '#30D158'} on={over === s.name} {...zone(s.name, (d) => p.onMove(d.id, s.name))} />)}
      {others.map((f) => <DropTarget key={f.label} label={`Move to ${f.label}`} icon="columns" color="#64D2FF" on={over === 'fn:' + f.id} {...zone('fn:' + f.id, (d) => p.onFunnel(d.id, f.id))} />)}
      <DropTarget name="__delete" label="Delete" icon="trash" color="#FF6961" on={over === '__delete'} {...zone('__delete', (d) => p.onDelete(d.id))} />
    </div>}
  </div>;
}

function DropTarget({ name, label, icon, color, on, ...dnd }: any) {
  return <div data-stage={name} {...dnd} style={{ flex: 1, minWidth: 0, height: 58, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: 10, border: `1.5px dashed ${on ? color : 'rgba(255,255,255,0.28)'}`, background: on ? 'rgba(255,255,255,0.14)' : 'transparent', color: on ? color : '#fff', fontSize: 13, fontWeight: 650, textAlign: 'center' }}><Icon name={icon} size={16} style={{ color, flex: 'none' }} />{label}</div>;
}

export function Swatches({ value, onPick }: { value: string; onPick: (c: string) => void }) {
  return <div role="radiogroup" aria-label="Colour" style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>{PALETTE.map((c) => <button key={c} type="button" role="radio" aria-checked={c === value} aria-label={c} onClick={() => onPick(c)} style={{ width: 22, height: 22, borderRadius: 6, padding: 0, border: c === value ? '2px solid #1D1D1F' : '1px solid rgba(0,0,0,0.12)', background: c, cursor: 'pointer' }} />)}</div>;
}
const field: React.CSSProperties = { width: '100%', height: 34, border: '1px solid #C6CDD3', borderRadius: 8, padding: '0 10px', fontSize: 13, fontFamily: 'inherit', background: '#fff', color: T.text };

function NewStage({ width, color, onAdd, onCancel }: { width: number; color: string; onAdd: (t: string, c: string) => void; onCancel: () => void }) {
  const [t, setT] = React.useState(''); const [c, setC] = React.useState(color);
  return <form data-testid="new-stage" onSubmit={(e) => { e.preventDefault(); if (t.trim()) onAdd(t, c); }} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onCancel(); } }} style={{ width, flex: 'none', padding: '0 5px' }}>
    <div style={{ background: '#fff', borderRadius: 10, borderTop: `4px solid ${c}`, padding: 12, display: 'flex', flexDirection: 'column', gap: 10, boxShadow: '0 4px 16px rgba(0,0,0,0.1)' }}>
      <input autoFocus value={t} onChange={(e) => setT(e.target.value)} placeholder="Stage name" aria-label="Stage name" style={field} />
      <Swatches value={c} onPick={setC} />
      <div style={{ display: 'flex', gap: 6 }}><SmallBtn label="Add stage" tone="primary" onClick={() => t.trim() && onAdd(t, c)} /><SmallBtn label="Cancel" onClick={onCancel} /></div>
    </div>
  </form>;
}

function Column({ p, st, first, cards, metric, width, now, over, dragging, begin, end, zone, onAddAfter }: any) {
  const [limit, setLimit] = React.useState(PAGE); const [edit, setEdit] = React.useState(false); const [title, setTitle] = React.useState(''); const [hover, setHover] = React.useState(false); const [quick, setQuick] = React.useState(false);
  const ink = inkOn(st.color); const name = titleOf(st); const total = p.onMore ? Math.max(metric?.count || 0, cards.length) : cards.length; const shown = p.onMore ? cards.length : limit;
  if (p.collapsed.includes(st.name)) return <div {...zone} data-stage={st.name} onClick={() => p.onToggleCollapse(st.name)} title={`Show ${name}`} style={{ width: 44, flex: 'none', margin: '0 3px', borderRadius: 8, background: over ? 'rgba(0,122,255,0.12)' : st.color, color: ink, cursor: 'pointer', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10, padding: '10px 0' }}>
    <b style={{ fontSize: 13 }}>{total}</b><span style={{ writingMode: 'vertical-rl', fontSize: 12.5, fontWeight: 650, whiteSpace: 'nowrap' }}>{name}</span></div>;
  const save = () => { setEdit(false); if (title.trim() && title.trim() !== name) p.editStage(st.name, { title: title.trim() }); };
  const headBtn = (icon: string, label: string, fn: () => void) => <button type="button" aria-label={label} title={label} onClick={(e) => { e.stopPropagation(); fn(); }} style={{ width: 22, height: 22, border: 0, borderRadius: 5, background: 'rgba(255,255,255,0.28)', color: ink, padding: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', flex: 'none' }}><Icon name={icon} size={12} /></button>;
  return <section {...zone} data-stage={st.name} aria-label={`${name} column`} style={{ flex: `1 0 ${width}px`, maxWidth: 360, display: 'flex', flexDirection: 'column', minHeight: 0, borderRight: '1px solid rgba(0,0,0,0.05)', background: over ? (dragging?.kind === 'stage' ? 'rgba(175,82,222,0.10)' : 'rgba(0,122,255,0.08)') : 'transparent' }}>
    <header draggable={p.canEdit && !edit} onDragStart={begin('stage', st.name)} onDragEnd={end} onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)} style={{ flex: 'none', position: 'relative' }}>
      <div style={{ height: 34, marginLeft: first ? 0 : -9, marginRight: 1, clipPath: arrow(first), background: st.color, color: ink, display: 'flex', alignItems: 'center', gap: 6, padding: `0 16px 0 ${first ? 12 : 22}px`, cursor: p.canEdit ? 'grab' : 'default' }}>
        <span onDoubleClick={() => { if (p.canEdit) { setTitle(name); setEdit(true); } }} title={p.canEdit ? 'Double-click to rename' : name} style={{ fontSize: 13, fontWeight: 650, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{name}</span>
        <span style={{ fontSize: 12.5, opacity: 0.85 }}>({total.toLocaleString()})</span><span style={{ flex: 1 }} />
        {hover && !edit && <>{p.canEdit && headBtn('pencil', `Edit ${name}`, () => { setTitle(name); setEdit(true); })}{headBtn('chevronLeft', `Fold ${name}`, () => p.onToggleCollapse(st.name))}{p.canEdit && headBtn('plus', `Add a stage after ${name}`, onAddAfter)}</>}
      </div>
      {edit && <div data-testid="edit-stage" onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setEdit(false); } }} style={{ position: 'absolute', top: 38, left: 6, right: 6, zIndex: 30, background: '#fff', borderRadius: 12, padding: 12, boxShadow: '0 12px 36px rgba(0,0,0,0.2)', display: 'flex', flexDirection: 'column', gap: 10 }}>
        <input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') save(); }} aria-label="Stage name" style={field} />
        <Swatches value={st.color} onPick={(c) => p.editStage(st.name, { color: c })} />
        <div style={{ display: 'flex', gap: 6 }}><SmallBtn label="Save" tone="primary" onClick={save} /><SmallBtn label="Cancel" onClick={() => setEdit(false)} /><span style={{ flex: 1 }} /><IconButton icon="trash" tone="danger" label={`Remove ${name}`} onClick={() => { setEdit(false); p.removeStage(st.name); }} /></div>
      </div>}
      <div style={{ textAlign: 'center', padding: '9px 8px 7px', fontSize: 12, color: T.muted }}>
        {metric?.pastSla > 0 ? <b style={{ color: '#C62820' }}>{metric.pastSla} late</b> : total ? (p.onMore ? '' : 'On time') : 'Empty'}
        {metric?.avgDays != null && cards.length > 0 && <>{p.onMore ? 'A' : ' · a'}vg {metric.avgDays}d{st.maxDays ? ` of ${st.maxDays}d` : ''}</>}
      </div>
      <div style={{ padding: '0 5px 8px' }}>{quick ? <QuickAdd def={p.def} onClose={() => setQuick(false)} onAdd={(v) => p.onQuickAdd(st.name, v)} />
        : <button type="button" data-quick-add={st.name} onClick={() => setQuick(true)} style={{ width: '100%', height: 32, border: 0, borderRadius: 8, background: 'rgba(255,255,255,0.75)', color: '#525C69', fontSize: 12.5, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}>+ Quick add</button>}</div>
    </header>
    <div style={{ flex: 1, minHeight: 60, overflowY: 'auto', padding: '0 5px 96px', display: 'flex', flexDirection: 'column', gap: 8 }}>
      {cards.slice(0, shown).map((r: any) => <Card key={r.id} p={p} st={st} r={r} now={now} dragging={dragging?.id === r.id} begin={begin('card', r.id)} end={end} />)}
      {total > shown && <SmallBtn label={`Show ${Math.min(PAGE, total - shown)} more`} onClick={() => (p.onMore ? p.onMore(st.name) : setLimit((l) => l + PAGE))} />}
    </div>
  </section>;
}

function QuickAdd({ def, onAdd, onClose }: { def: PipeDef; onAdd: (v: any) => boolean; onClose: () => void }) {
  const extra = quickFields(def.key, def.id).filter((f) => (pipeCfg(def.id).quick || []).includes(f.key)); const [more, setMore] = React.useState<Record<string, string>>({});
  const [name, setName] = React.useState(''); const [phone, setPhone] = React.useState('');
  const first = React.useRef<HTMLInputElement>(null);
  const go = () => { if (!name.trim()) { first.current?.focus(); return; } if (onAdd({ name: name.trim(), phone: phone.trim(), ...quickValues(extra, more) })) { setName(''); setPhone(''); setMore({}); first.current?.focus(); } };
  return <form data-testid="quick-add" onSubmit={(e) => { e.preventDefault(); go(); }} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } }} style={{ background: '#fff', borderRadius: 10, padding: 10, display: 'flex', flexDirection: 'column', gap: 7, boxShadow: '0 2px 10px rgba(0,0,0,0.08)' }}>
    <input ref={first} autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Driver name" aria-label="Driver name" style={field} />
    <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Phone" aria-label="Phone" inputMode="tel" style={field} />
    {extra.map((f) => f.options ? <select key={f.key} aria-label={f.label} value={more[f.key] || ''} onChange={(e) => setMore({ ...more, [f.key]: e.target.value })} style={field}><option value="">{f.label}</option>{f.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
      : <input key={f.key} aria-label={f.label} placeholder={f.label} type={f.type === 'number' ? 'number' : f.type === 'date' ? 'date' : 'text'} value={more[f.key] || ''} onChange={(e) => setMore({ ...more, [f.key]: e.target.value })} style={field} />)}
    <div style={{ display: 'flex', gap: 6 }}><button type="submit" style={{ height: 30, padding: '0 14px', border: 0, borderRadius: 8, background: BLUE, color: '#fff', fontWeight: 600, fontSize: 12.5, cursor: 'pointer' }}>Add</button><SmallBtn label="Cancel" onClick={onClose} /></div>
  </form>;
}

const contactBtn = (icon: string, label: string, on: boolean, fn: () => void) => <button type="button" aria-label={label} title={label} disabled={!on} onClick={(e) => { e.stopPropagation(); fn(); }} style={{ width: 24, height: 24, padding: 0, border: 0, background: 'transparent', color: on ? '#7B8896' : '#D5DAE0', cursor: on ? 'pointer' : 'default', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}><Icon name={icon} size={15} /></button>;

function Card({ p, st, r, now, dragging, begin, end }: { p: BoardProps; st: StageDef; r: any; now: number; dragging: boolean; begin: any; end: any }) {
  const { def } = p; const pipe: PipeKey = def.key;
  const [menu, setMenu] = React.useState<null | 'plan' | 'move'>(null); const [hover, setHover] = React.useState(false);
  const days = daysInStage(pipe, r, now); const sla = recordSla(def, r, now); const ready = readyToAdvance(def, r, now); const next = nextStepOf(pipe, r); const nextKey = nextStageOf(def, st.name);
  const nextDef = def.stages.find((s) => s.name === nextKey); const owner = recruiterName(ownerOf(pipe, r)); const on = p.selected.has(r.id); const due = next ? dueBucket(next.due, now) : 'none';
  const badge = { overdue: ['1', '#FF3B30', `Overdue: ${next?.title}`], today: ['1', '#34C759', `Today: ${next?.title}`], later: ['1', '#A8ADB4', `${fmtDay(next?.due)}: ${next?.title}`], none: ['!', '#FFA900', 'Nothing planned'] }[due];
  const dated = r.createdAt || r.appliedAt || r.hireDate || r.inactiveSince;
  return <article draggable onDragStart={begin} onDragEnd={end} tabIndex={0} data-card={r.id} aria-label={`${r.name}, ${titleOf(st)}, ${days} days in stage`}
    onClick={(e) => { if (e.ctrlKey || e.metaKey || p.selected.size) p.onSelect(r.id); else p.onOpen(r.id); }}
    onKeyDown={(e) => { if (e.target !== e.currentTarget) return; if (e.key === 'Enter') p.onOpen(r.id); if (e.key === ' ') { e.preventDefault(); p.onSelect(r.id); } if (e.key === 'm' || e.key === 'M') { e.preventDefault(); setMenu('move'); } }}
    onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}
    style={{ position: 'relative', background: on ? '#EAF4FF' : '#fff', borderRadius: 8, boxShadow: hover ? '0 4px 14px rgba(0,0,0,0.12)' : '0 1px 2px rgba(0,0,0,0.07)', borderLeft: `3px solid ${st.color}`, padding: '11px 11px 8px 12px', cursor: 'pointer', opacity: dragging ? 0.4 : 1 }}>
    <div style={{ display: 'flex', alignItems: 'flex-start', gap: 6 }}>
      <div style={{ flex: 1, minWidth: 0 }}><span style={{ fontSize: 14, fontWeight: 650, color: '#0B66C3', overflowWrap: 'anywhere' }}>{r.name}</span> {r.example && <ExampleTag />}{r.review && <span data-review style={{ fontSize: 10.5, fontWeight: 700, padding: '2px 7px', borderRadius: 99, background: 'rgba(175,82,222,0.13)', color: '#7D2FB0', whiteSpace: 'nowrap' }}>Needs review</span>}</div>
      {(hover || on) && <input type="checkbox" aria-label={`Select ${r.name}`} checked={on} onClick={(e) => e.stopPropagation()} onChange={() => p.onSelect(r.id)} style={{ width: 16, height: 16, margin: '1px 0 0', flex: 'none' }} />}
    </div>
    <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 5 }}>
      <SlaChip days={days} level={sla} title={st.maxDays ? `${days} days here, limit ${st.maxDays}` : `${days} days here`} />
      {ready && <ReadyBadge to={titleOf(nextDef)} />}<span style={{ flex: 1 }} />
      {dated && <span style={{ fontSize: 11, color: T.faint }}>{fmtDay(dated)}</span>}
    </div>
    <dl style={{ margin: '8px 0 0', display: 'flex', flexDirection: 'column', gap: 5 }}>
      {cardLines(pipe, def.id, r, now).map((l) => <div key={l.key} data-line={l.key} style={{ display: 'flex', gap: 8, fontSize: 12.5, lineHeight: 1.35 }}><dt style={{ flex: '0 0 84px', color: '#8A95A1', fontSize: 12 }}>{l.label}</dt><dd style={{ margin: 0, minWidth: 0, flex: 1, color: l.color || T.text, overflowWrap: 'anywhere' }}>{l.text}{l.bar != null && <span style={{ display: 'block', height: 3, borderRadius: 9, marginTop: 4, background: '#EDEFF2' }}><span style={{ display: 'block', width: `${l.bar * 100}%`, height: 3, borderRadius: 9, background: l.bar === 1 ? '#34C759' : BLUE }} /></span>}</dd></div>)}
    </dl>
    <div style={{ display: 'flex', alignItems: 'center', gap: 2, marginTop: 9, paddingTop: 6, borderTop: '1px solid #EEF0F3' }}>
      <span style={{ position: 'relative' }}>
        <button type="button" data-activity title={badge[2]} aria-label={`Activity. ${badge[2]}`} onClick={(e) => { e.stopPropagation(); setMenu('plan'); }} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, height: 24, padding: 0, border: 0, background: 'transparent', color: '#7B8896', fontSize: 12, cursor: 'pointer', fontFamily: 'inherit' }}>
          <span style={{ minWidth: 17, height: 17, borderRadius: 99, background: badge[1], color: due === 'none' ? '#1D1D1F' : '#fff', fontSize: 11, fontWeight: 700, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>{badge[0]}</span>Activity</button>
        <PlanMenu open={menu === 'plan'} onClose={() => setMenu(null)} next={next} onPlan={(t, d) => { setMenu(null); p.onPlan(r.id, t, d); }} onDone={() => { setMenu(null); p.onDone(r.id); }} onTask={() => { setMenu(null); p.onTask(r.id); }} />
      </span>
      <span style={{ flex: 1 }} />
      {contactBtn('phone', `Call ${r.name}`, !!r.phone, () => p.onCall(r.id))}{contactBtn('message', `Text ${r.name}`, !!r.phone, () => p.onText(r.id))}
      <span style={{ position: 'relative', display: 'inline-flex' }}>{contactBtn('more', `More for ${r.name}`, true, () => setMenu('move'))}<MoveMenu open={menu === 'move'} onClose={() => setMenu(null)} def={def} current={st.name} onPick={(s) => { setMenu(null); p.onMove(r.id, s); }} onFunnel={(f) => { setMenu(null); p.onFunnel(r.id, f); }} onDelete={() => { setMenu(null); p.onDelete(r.id); }} /></span>
      <span title={`Responsible: ${owner}`} style={{ marginLeft: 3, display: 'inline-flex' }}><PersonAvatar name={owner} size={22} /></span>
    </div>
    {ready && nextDef?.final === 'handoff' && <SmallBtn label={nextDef.label || titleOf(nextDef)} icon="arrowRight" tone="primary" onClick={() => p.onHandoff(r.id)} style={{ width: '100%', marginTop: 6, height: 28 }} />}
  </article>;
}

const at = (days: number, h = 9) => { const d = new Date(); d.setDate(d.getDate() + days); d.setHours(h, 0, 0, 0); return d; };
/** Plan the next activity in two clicks. */
function PlanMenu({ open, onClose, next, onPlan, onDone, onTask }: { open: boolean; onClose: () => void; next: { title: string; due: string | null } | null; onPlan: (t: string, d: Date) => void; onDone: () => void; onTask: () => void }) {
  const [t, setT] = React.useState('Call driver');
  return <Popover open={open} onClose={onClose} width={248} align="left">
    {next && <><MenuLabel>Planned</MenuLabel><div style={{ padding: '2px 10px 8px', fontSize: 13 }}>{next.title}<div style={{ fontSize: 11.5, color: T.faint }}>{next.due ? fmtDay(next.due) : 'No date'}</div></div><MenuRow icon="check" label="Mark done" onClick={onDone} /><MenuSep /></>}
    <MenuLabel>{next ? 'Plan something else' : 'What happens next?'}</MenuLabel>
    <div style={{ padding: '0 6px 6px' }}><input value={t} onChange={(e) => setT(e.target.value)} aria-label="Activity" style={field} /></div>
    <MenuRow icon="clock" label="In 1 hour" onClick={() => onPlan(t || 'Call driver', new Date(Date.now() + 36e5))} />
    <MenuRow icon="calendar" label="Tomorrow morning" onClick={() => onPlan(t || 'Call driver', at(1))} />
    <MenuRow icon="calendar" label="In 3 days" onClick={() => onPlan(t || 'Call driver', at(3))} />
    <MenuSep /><MenuRow icon="listChecks" label="Create a task…" onClick={onTask} />
  </Popover>;
}

export function MoveMenu({ open, onClose, def, current, onPick, onFunnel, onDelete }: { open: boolean; onClose: () => void; def: PipeDef; current: string; onPick: (s: string) => void; onFunnel?: (f: string | null) => void; onDelete?: () => void }) {
  const others = def.key === 'leads' && onFunnel ? [{ id: null as string | null, label: 'Leads' }, ...funnels().map((f) => ({ id: f.id as string | null, label: f.label || 'Pipeline' }))].filter((f) => (f.id || 'leads') !== def.id) : [];
  return <Popover open={open} onClose={onClose} width={240}>
    <MenuLabel>Move to</MenuLabel>
    {[...openStages(def), ...finalStages(def)].map((s) => <MenuRow key={s.name} dot={s.color} label={titleOf(s)} hint={s.final === 'lost' ? 'needs a reason' : ''} active={s.name === current} disabled={s.name === current} onClick={() => onPick(s.name)} />)}
    {others.length > 0 && <><MenuSep /><MenuLabel>Other pipelines</MenuLabel>{others.map((f) => <MenuRow key={f.label} icon="columns" label={f.label} onClick={() => onFunnel!(f.id)} />)}</>}
    {onDelete && <><MenuSep /><MenuRow icon="trash" danger label="Delete" onClick={onDelete} /></>}
  </Popover>;
}
