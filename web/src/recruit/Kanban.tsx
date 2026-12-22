/* Kanban view: coloured stage columns edited in place, quick add, multi-select
   drag and drop, and outcome drop zones that appear while dragging. */
import React from 'react';
import { Hover } from '../lib/dc';
import { Icon, Menu, MenuItem, T } from '../tasks/lib';
import { ghostBtn, inputStyle, primaryBtn } from '../esign/ui';
import { svc, agingLevel, daysInStage, fmtDate, sourceMeta, SCORE_META } from './store';
import { OUTCOMES, STAGE_COLORS, outcomeOf, stageColor, textOn } from './boardModel';
import { openPhone } from '../calls/store';
import { ActivityLine, Check, OwnerDot, ViewProps, dragSet } from './parts';

type Drag = { kind: 'leads'; ids: string[] } | { kind: 'stage'; id: string } | null;
const COL = 268;

export function Kanban({ leads, selected, toggle, onOpen, move, toast, plan }: ViewProps & { plan: (ids: string[]) => void }) {
  const [drag, setDrag] = React.useState<Drag>(null);
  const [over, setOver] = React.useState('');
  const stages = svc.stages().filter((s: any) => !outcomeOf(s.name));
  // Chrome cancels a drag if the DOM changes inside dragstart, so start one tick later.
  const start = (d: Drag) => (e: React.DragEvent) => { e.stopPropagation(); e.dataTransfer.setData('text/plain', 'lead'); e.dataTransfer.effectAllowed = 'move'; setTimeout(() => setDrag(d), 0); };
  const end = () => { setDrag(null); setOver(''); };
  const target = (key: string, onDrop: () => void) => ({
    onDragOver: (e: React.DragEvent) => { if (!drag) return; e.preventDefault(); if (over !== key) setOver(key); },
    onDrop: (e: React.DragEvent) => { e.preventDefault(); onDrop(); end(); },
  });

  return <div style={{ position: 'relative', flex: 1, minHeight: 0 }} onDragEnd={end}>
    <div style={{ height: '100%', overflowX: 'auto', overflowY: 'hidden' }}>
      <div style={{ display: 'flex', height: '100%', minWidth: 'max-content' }}>
        {stages.map((st: any, i: number) => {
          const cards = leads.filter((l) => l.stageName === st.name); const hot = over === st.id && !!drag;
          return <section key={st.id} aria-label={st.name} {...target(st.id, () => { if (drag?.kind === 'leads') move(drag.ids, st.name); else if (drag?.kind === 'stage') svc.placeStage(drag.id, st.id); })}
            style={{ width: COL, flex: 'none', height: '100%', display: 'flex', flexDirection: 'column', borderRight: '1px solid #DDE3E7', background: hot ? 'rgba(0,122,255,0.06)' : 'transparent', boxShadow: hot && drag?.kind === 'stage' ? 'inset 3px 0 0 #007AFF' : 'none' }}>
            <StageHeader st={st} count={cards.length} nextId={stages[i + 1]?.id} onDragStart={start({ kind: 'stage', id: st.id })} toast={toast} />
            <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: `0 8px ${drag ? 110 : 16}px`, display: 'flex', flexDirection: 'column', gap: 8 }}>
              <QuickAdd stageName={st.name} onOpen={onOpen} toast={toast} />
              {cards.map((l) => <LeadCard key={l.id} l={l} on={selected.has(l.id)} selecting={selected.size > 0} toggle={() => toggle(l.id)} onOpen={() => onOpen(l.id)} plan={() => plan([l.id])}
                dragging={drag?.kind === 'leads' && drag.ids.includes(l.id)} onDragStart={start({ kind: 'leads', ids: dragSet(l.id, selected) })} />)}
            </div>
          </section>;
        })}
      </div>
    </div>
    {drag?.kind === 'leads' && <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, display: 'flex', gap: 10, padding: 12, background: 'rgba(255,255,255,0.95)', borderTop: '1px solid #DDE3E7', boxShadow: '0 -8px 24px rgba(0,0,0,0.08)' }}>
      {OUTCOMES.map((o) => <div key={o.stage} data-dropzone={o.stage} {...target(o.stage, () => move(drag.ids, o.stage))} style={{ flex: 1, height: 64, borderRadius: 10, border: `2px dashed ${o.color}`, background: over === o.stage ? o.color : '#fff', color: over === o.stage ? '#fff' : o.color, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 14, fontWeight: 700 }}>{o.label}</div>)}
    </div>}
  </div>;
}

function StageHeader({ st, count, nextId, onDragStart, toast }: any) {
  const [mode, setMode] = React.useState<'' | 'edit' | 'add'>('');
  const [hover, setHover] = React.useState(false);
  const color = stageColor(st); const ink = textOn(color);
  const icon: React.CSSProperties = { width: 24, height: 24, padding: 0, border: 'none', borderRadius: 6, background: 'transparent', color: ink, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' };
  if (mode === 'edit') return <StageForm name={st.name} color={color} label="Save" onCancel={() => setMode('')} onSave={(name: string, c: string) => { if (svc.renameStage(st.id, name).taken) return false; svc.setStageColor(st.id, c); setMode(''); return true; }} />;
  return <>
    <div draggable onDragStart={onDragStart} onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)} title="Drag to reorder stages"
      style={{ flex: 'none', height: 34, margin: '0 0 8px', padding: '0 14px 0 14px', display: 'flex', alignItems: 'center', gap: 4, cursor: 'grab', background: color, color: ink, clipPath: hover ? 'none' : 'polygon(0 0, calc(100% - 9px) 0, 100% 50%, calc(100% - 9px) 100%, 0 100%)' }}>
      <span style={{ flex: 1, minWidth: 0, fontSize: 13, fontWeight: 650, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{st.name} <span style={{ fontWeight: 500 }}>({count})</span></span>
      <span style={{ display: 'inline-flex', opacity: hover ? 1 : 0.55 }}>
        <button aria-label={`Edit stage ${st.name}`} title="Rename or change colour" onClick={() => setMode('edit')} style={icon}><Icon name="pencil" size={13} /></button>
        <button aria-label={`Add stage after ${st.name}`} title="Add a stage after this one" onClick={() => setMode('add')} style={icon}><Icon name="plus" size={14} /></button>
      </span>
    </div>
    {mode === 'add' && <StageForm name="" color={STAGE_COLORS[(st.order + 1) % STAGE_COLORS.length]} label="Add stage" onCancel={() => setMode('')} onSave={(name: string, c: string) => { if (!svc.addStage(name, { color: c, beforeId: nextId || firstAfter(st) }).ok) return false; setMode(''); toast('Stage added', 'success'); return true; }} />}
    <StageTools st={st} toast={toast} />
  </>;
}
const firstAfter = (st: any) => svc.stages().find((s: any) => s.order > st.order)?.id;

function StageForm({ name, color, label, onSave, onCancel }: any) {
  const [v, setV] = React.useState(name); const [c, setC] = React.useState(color); const [taken, setTaken] = React.useState(false);
  return <form onSubmit={(e) => { e.preventDefault(); if (v.trim()) setTaken(!onSave(v, c)); }} onKeyDown={(e) => { if (e.key === 'Escape') onCancel(); }} style={{ flex: 'none', margin: '0 8px 8px', padding: 10, background: '#fff', borderRadius: 10, border: `2px solid ${c}` }}>
    <input autoFocus aria-label="Stage name" value={v} onChange={(e) => { setV(e.target.value); setTaken(false); }} placeholder="Stage name" style={{ ...inputStyle, height: 32 }} />
    {taken && <div role="alert" style={{ fontSize: 11.5, color: '#C62820', marginTop: 5 }}>That stage name is already used.</div>}
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, margin: '9px 0' }}>{STAGE_COLORS.map((x) => <button type="button" key={x} aria-label={`Colour ${x}`} aria-pressed={x === c} onClick={() => setC(x)} style={{ width: 22, height: 22, borderRadius: 6, background: x, cursor: 'pointer', border: x === c ? '2px solid #1D1D1F' : '1px solid rgba(0,0,0,0.12)' }} />)}</div>
    <div style={{ display: 'flex', gap: 6 }}><button type="submit" style={{ ...primaryBtn, height: 30, padding: '0 12px', fontSize: 12.5 }}>{label}</button><button type="button" onClick={onCancel} style={{ ...ghostBtn, height: 30, padding: '0 10px', fontSize: 12.5 }}>Cancel</button></div>
  </form>;
}

function StageTools({ st, toast }: any) {
  const refuse = (r: any) => { if (r?.hasLeads) toast('Move its leads first', 'error'); };
  return <div style={{ flex: 'none', display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 12px 6px', fontSize: 11.5, color: T.muted }}>
    <span>{st.maxDays ? `Time limit ${st.maxDays}d` : 'No time limit'}</span>
    <Menu align="right" width={190} trigger={<button aria-label={`More for ${st.name}`} style={{ border: 'none', background: 'none', color: T.muted, cursor: 'pointer', padding: 2, display: 'inline-flex' }}><Icon name="more" size={15} /></button>}>
      {(close: () => void) => <>
        <MenuItem icon="clock" label="Set time limit" onClick={() => { close(); const n = prompt('Days a lead may stay in this stage (0 = no limit)', String(st.maxDays || 0)); if (n != null && +n >= 0) svc.setStageMaxDays(st.id, Math.floor(+n)); }} />
        <MenuItem icon="ban" label="Hide stage" onClick={() => { close(); refuse(svc.disableStage(st.id)); }} />
        <MenuItem icon="trash" label="Delete stage" danger onClick={() => { close(); refuse(svc.removeStage(st.id)); }} />
      </>}
    </Menu>
  </div>;
}

function QuickAdd({ stageName, onOpen, toast }: any) {
  const empty = { name: '', phone: '', email: '' };
  const [open, setOpen] = React.useState(false); const [v, setV] = React.useState(empty); const [dupe, setDupe] = React.useState<any>(null);
  const close = () => { setOpen(false); setV(empty); setDupe(null); };
  const save = (force: boolean) => {
    if (!v.name.trim() || !v.phone.trim()) { toast('Name and phone are required', 'error'); return; }
    const r: any = svc.addLead({ ...v, stageName, source: 'manual' }, { force });
    if (r.blocked) toast('Blocked — this driver is Do-Not-Contact', 'error');
    else if (r.dupe) setDupe(r.dupe);
    else { toast('Lead added', 'success'); close(); }
  };
  if (!open) return <Hover as="button" onClick={() => setOpen(true)} style={{ flex: 'none', height: 34, border: '1px dashed #B8C6D0', borderRadius: 8, background: 'transparent', color: '#535C69', fontSize: 12.5, fontWeight: 600, cursor: 'pointer' }} hover={{ background: '#fff' }}>+ Quick add</Hover>;
  return <form onSubmit={(e) => { e.preventDefault(); save(false); }} onKeyDown={(e) => { if (e.key === 'Escape') close(); }} style={{ flex: 'none', background: '#fff', borderRadius: 10, padding: 10, display: 'flex', flexDirection: 'column', gap: 6, boxShadow: '0 1px 3px rgba(0,0,0,0.12)' }}>
    {(['name', 'phone', 'email'] as const).map((k, i) => <input key={k} autoFocus={i === 0} aria-label={`New lead ${k}`} value={v[k]} onChange={(e) => { setV({ ...v, [k]: e.target.value }); setDupe(null); }} placeholder={['Full name', 'Phone', 'Email (optional)'][i]} style={{ ...inputStyle, height: 32 }} />)}
    {dupe && <div role="alert" style={{ fontSize: 12, color: '#8A4B00', background: '#FFF4E0', borderRadius: 8, padding: 8 }}>Already here: <b>{dupe.lead.name}</b> (same {dupe.on}).<div style={{ display: 'flex', gap: 10, marginTop: 5 }}><button type="button" onClick={() => { close(); onOpen(dupe.lead.id); }} style={textBtn}>Open it</button><button type="button" onClick={() => save(true)} style={textBtn}>Add anyway</button></div></div>}
    <div style={{ display: 'flex', gap: 6 }}><button type="submit" style={{ ...primaryBtn, height: 30, padding: '0 12px', fontSize: 12.5 }}>Save</button><button type="button" onClick={close} style={{ ...ghostBtn, height: 30, padding: '0 10px', fontSize: 12.5 }}>Cancel</button></div>
  </form>;
}
const textBtn: React.CSSProperties = { border: 'none', background: 'none', padding: 0, color: '#0066CC', fontSize: 12, fontWeight: 600, cursor: 'pointer' };

const Tag = ({ color, bg, children }: any) => <span style={{ fontSize: 11, fontWeight: 600, color, background: bg, borderRadius: 999, padding: '2px 8px' }}>{children}</span>;

function LeadCard({ l, on, selecting, toggle, onOpen, plan, dragging, onDragStart }: any) {
  const [hover, setHover] = React.useState(false);
  const aging = agingLevel(l); const flags = l.flags || []; const dnc = l.consent?.doNotContact;
  const contact = (icon: string, href: string, label: string, value: string) => (value && !dnc
    ? <a href={href} aria-label={`${label} ${l.name}`} title={`${label} ${value}`} onClick={(e) => e.stopPropagation()} style={{ color: '#2B7DB8', display: 'inline-flex' }}><Icon name={icon} size={15} /></a>
    : <span title={dnc ? 'Do-Not-Contact' : `No ${label.toLowerCase()} details`} style={{ color: '#C5CDD4', display: 'inline-flex' }}><Icon name={icon} size={15} /></span>);
  return <div data-lead={l.id} draggable onDragStart={onDragStart} onClick={selecting ? toggle : onOpen} onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}
    style={{ flex: 'none', position: 'relative', background: on ? '#EAF4FF' : '#fff', borderRadius: 8, boxShadow: on ? '0 0 0 2px #007AFF' : hover ? '0 4px 14px rgba(0,0,0,0.14)' : '0 1px 2px rgba(0,0,0,0.10)', padding: '11px 12px', cursor: 'pointer', opacity: dragging ? 0.45 : 1 }}>
    <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
      <button onClick={(e) => { e.stopPropagation(); onOpen(); }} style={{ flex: 1, minWidth: 0, textAlign: 'left', border: 'none', background: 'none', padding: 0, fontSize: 14, fontWeight: 650, color: '#1F6FA8', cursor: 'pointer' }}>{l.name}</button>
      <span style={{ opacity: hover || on || selecting ? 1 : 0.35 }}><Check on={on} onClick={toggle} label={`Select ${l.name}`} /></span>
    </div>
    <div style={{ fontSize: 12, color: T.muted, marginTop: 3 }}>{[l.licenseType, l.experienceYears != null && `${l.experienceYears} yrs`, l.location].filter(Boolean).join(' · ') || 'No details yet'}</div>
    <div style={{ fontSize: 12, color: T.muted, marginTop: 6 }}>{sourceMeta(l.source).label} · {fmtDate(l.createdAt)}</div>
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginTop: 8 }}>
      <Tag color={SCORE_META[l.scoreLabel].color} bg={SCORE_META[l.scoreLabel].bg}>{l.scoreLabel}</Tag>
      {l.review && <Tag color="#0058B0" bg="#E1F0FF">Needs review</Tag>}
      {aging === 'over' && <Tag color="#B3261E" bg="#FDE7E5">{daysInStage(l)}d in stage</Tag>}
      {flags.includes('escalated') && <Tag color="#B3261E" bg="#FDE7E5">Needs attention</Tag>}
      {flags.includes('possible_duplicate') && <Tag color="#8A4B00" bg="#FFF0D6">Possible duplicate</Tag>}
      {dnc && <Tag color="#fff" bg="#B3261E">Do-Not-Contact</Tag>}
    </div>
    <div style={{ display: 'flex', alignItems: 'center', gap: 9, marginTop: 10 }}>
      {l.phone && !dnc ? <button aria-label={`Call ${l.name}`} title={`Call ${l.phone}`} onClick={(e) => { e.stopPropagation(); openPhone({ number: l.phone, name: l.name, leadId: l.id }); }} style={{ border: 'none', background: 'none', padding: 0, cursor: 'pointer', color: '#2B7DB8', display: 'inline-flex' }}><Icon name="phone" size={15} /></button> : contact('phone', '', 'Call', '')}{contact('mail', `mailto:${l.email}`, 'Email', l.email)}
      <span style={{ flex: 1 }} /><OwnerDot id={l.ownerId} />
    </div>
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 9, paddingTop: 8, borderTop: '1px solid #EDF1F3' }}>
      <ActivityLine l={l} /><button aria-label={`Plan activity for ${l.name}`} onClick={(e) => { e.stopPropagation(); plan(); }} style={{ ...textBtn, flex: 'none' }}>+ Activity</button>
    </div>
  </div>;
}
