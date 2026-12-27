/* Customize a pipeline: its stages, what cards show, the team's own fields,
   and the list of pipelines. Changes save as they are made. */
import React from 'react';
import { peopleIn } from './large';
import { isLarge } from '../shell/workset';
import { showSnack } from '../shell/undo';
import { T, Icon } from '../tasks/lib';
import { Modal, Input, Select, Segmented, Field } from '../esign/ui';
import { PipeDef, openStages, titleOf } from './lifecycle';
import * as S from './service';
import { addFunnel, addStage, CustomField, editStage, funnels, PALETTE, patchPipe, pipeCfg, removeCustomField, reorderStage, saveCustomField, usePipeConfig } from './config';
import { quickFields } from './quick';
import { fieldCatalog, shownFields } from './cardfields';
import { Swatches } from './Board';
import { IconButton, MenuLabel, SmallBtn } from './ui';

export type CustomizeTab = 'stages' | 'cards' | 'fields' | 'pipelines';
const TYPES = [{ value: 'text', label: 'Text' }, { value: 'number', label: 'Number' }, { value: 'date', label: 'Date' }, { value: 'select', label: 'List of choices' }, { value: 'yesno', label: 'Yes or no' }];
const row: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: 8, padding: '8px 0', borderBottom: `1px solid ${T.hair}` };

/** Keep typing local; save when leaving the box or pressing Enter. */
function SaveInput({ value, onSave, ...rest }: any) {
  const [v, setV] = React.useState(value); React.useEffect(() => setV(value), [value]);
  return <Input {...rest} value={v} onChange={(e: any) => setV(e.target.value)} onBlur={() => { if (String(v).trim() && v !== value) onSave(v); else setV(value); }} onKeyDown={(e: any) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />;
}
/** Rows that can be dragged or moved with the arrow buttons. */
function useRowDrag(onDrop: (id: string, before: string) => void) {
  const [over, setOver] = React.useState(''); const id = React.useRef('');
  return (key: string) => ({ draggable: true, onDragStart: (e: React.DragEvent) => { id.current = key; e.dataTransfer.setData('text/plain', key); }, onDragOver: (e: React.DragEvent) => { e.preventDefault(); setOver(key); }, onDragEnd: () => setOver(''), onDrop: (e: React.DragEvent) => { e.preventDefault(); setOver(''); if (id.current !== key) onDrop(id.current, key); }, style: { ...row, boxShadow: over === key ? 'inset 0 2px 0 #007AFF' : 'none' } });
}

export function Customize({ def, tab: initial, commit, onRemoveStage, onClose, onOpenPipe }: { def: PipeDef; tab: CustomizeTab; commit: (r: S.ActionResult) => void; onRemoveStage: (key: string) => void; onClose: () => void; onOpenPipe: (funnel: string | null) => void }) {
  usePipeConfig();
  const [tab, setTab] = React.useState<CustomizeTab>(initial); const id = def.id; const open = openStages(def);
  const editable = def.stages.filter((s) => !s.final && (id !== def.key || !funnels().some((f) => f.stages?.some((x) => x.key === s.name))));
  const hidden = editable.filter((s) => s.hidden);
  return <div data-modal-open><Modal title={`Customize ${def.label}`} subtitle="Changes save right away and apply to your whole team." width={640} onClose={onClose}>
    <div style={{ marginBottom: 14 }}><Segmented value={tab} onChange={setTab} options={[{ value: 'stages', label: 'Stages' }, { value: 'cards', label: 'Card' }, { value: 'fields', label: 'Your fields' }, { value: 'pipelines', label: 'Pipelines' }]} /></div>
    {tab === 'stages' && <Stages {...{ id, def, open, editable, hidden, onRemoveStage }} />}
    {tab === 'cards' && <CardTab def={def} />}
    {tab === 'fields' && <FieldsTab id={id} />}
    {tab === 'pipelines' && <PipesTab {...{ def, commit, onOpenPipe }} />}
  </Modal></div>;
}

function Stages({ id, def, open, editable, hidden, onRemoveStage }: any) {
  const [color, setColor] = React.useState(''); const [more, setMore] = React.useState(''); const leads = def.key === 'leads'; const [name, setName] = React.useState('');
  const move = (i: number, d: number) => reorderStage(id, editable, open[i].name, d < 0 ? open[i - 1].name : open[i + 2]?.name || null);
  const drag = useRowDrag((from, before) => { const a = open.findIndex((s: any) => s.name === from), b = open.findIndex((s: any) => s.name === before); reorderStage(id, editable, from, a < b ? open[b + 1]?.name || null : before); });
  const add = () => { if (!name.trim()) return; addStage(id, editable, open[open.length - 1]?.name || null, name, PALETTE[(open.length * 2) % PALETTE.length]); setName(''); };
  return <>
    <div style={{ display: 'flex', gap: 8, fontSize: 11.5, color: T.faint }}><span style={{ flex: 1, paddingLeft: 58 }}>Stage</span><span style={{ width: 90 }}>Days allowed</span><span style={{ width: 124 }} /></div>
    {open.map((s: any, i: number) => <React.Fragment key={s.name}><div data-stage-row={s.name} {...drag(s.name)}>
      <Icon name="grip" size={14} style={{ color: '#B0B7BF', cursor: 'grab', flex: 'none' }} />
      <button type="button" aria-label={`Colour of ${titleOf(s)}`} onClick={() => setColor(color === s.name ? '' : s.name)} style={{ width: 28, height: 28, borderRadius: 8, border: '1px solid rgba(0,0,0,0.1)', background: s.color, cursor: 'pointer', flex: 'none' }} />
      <SaveInput aria-label="Stage name" value={titleOf(s)} onSave={(v: string) => editStage(id, editable, s.name, { title: v.trim() })} style={{ flex: 1, height: 34 }} />
      <SaveInput aria-label={`Days allowed in ${titleOf(s)}`} type="number" min={0} value={String(s.maxDays)} onSave={(v: string) => editStage(id, editable, s.name, { maxDays: Math.max(0, Math.min(999, Math.round(+v) || 0)) })} style={{ width: 74, height: 34 }} />
      <span style={{ width: 124, display: 'flex' }}><IconButton icon="settings" label={`Rules for ${titleOf(s)}`} tone={s.strict || s.goesTo ? 'primary' : undefined} onClick={() => setMore(more === s.name ? '' : s.name)} size={30} /><IconButton icon="chevronDown" label={`Move ${titleOf(s)} up`} disabled={i === 0} onClick={() => move(i, -1)} size={30} /><IconButton icon="chevronDown" label={`Move ${titleOf(s)} down`} disabled={i === open.length - 1} onClick={() => move(i, 1)} size={30} /><IconButton icon="trash" tone="danger" label={`Remove ${titleOf(s)}`} disabled={open.length < 2} onClick={() => onRemoveStage(s.name)} size={30} /></span>
    </div>{color === s.name && <div style={{ padding: '10px 0 10px 58px' }}><Swatches value={s.color} onPick={(c) => { editStage(id, editable, s.name, { color: c }); setColor(''); }} /></div>}{more === s.name && <div style={{ padding: '8px 0 12px 58px', display: 'grid', gap: 10, fontSize: 13 }}>
      <label style={{ display: 'flex', gap: 9, alignItems: 'flex-start', lineHeight: 1.45 }}><input type="checkbox" checked={!!s.strict} onChange={(e) => editStage(id, editable, s.name, { strict: e.target.checked })} style={{ marginTop: 3 }} /><span>Nobody can enter {titleOf(s)} until the required steps are finished<span style={{ display: 'block', color: T.muted }}>Otherwise people see what is missing and may move the card anyway.</span></span></label>
      {leads && <label style={{ display: 'flex', gap: 9, alignItems: 'center', flexWrap: 'wrap' }}>When a card arrives here, send it on to<Select aria-label={`Send ${titleOf(s)} on to`} value={s.goesTo || ''} onChange={(v: string) => editStage(id, editable, s.name, { goesTo: v || undefined })} options={[{ value: '', label: 'Nowhere, it stays' }, ...[{ id: 'leads', label: 'Leads' }, ...funnels()].filter((f) => f.id !== id).map((f) => ({ value: f.id, label: f.label || 'Pipeline' }))]} style={{ width: 200 }} /></label>}
    </div>}</React.Fragment>)}
    <style>{'[data-stage-row] [aria-label$=" up"] svg{transform:rotate(180deg)}'}</style>
    <form onSubmit={(e) => { e.preventDefault(); add(); }} style={{ display: 'flex', gap: 8, marginTop: 12 }}><Input value={name} onChange={(e: any) => setName(e.target.value)} placeholder="New stage name" aria-label="New stage name" style={{ flex: 1 }} /><SmallBtn label="Add stage" icon="plus" tone="primary" onClick={add} style={{ height: 38 }} /></form>
    {hidden.length > 0 && <div style={{ marginTop: 14 }}><MenuLabel>Removed stages</MenuLabel><div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', padding: '4px 10px' }}>{hidden.map((s: any) => <SmallBtn key={s.name} icon="plus" label={titleOf(s)} onClick={() => editStage(id, editable, s.name, { hidden: false })} />)}</div></div>}
    <p style={{ fontSize: 12.5, color: T.muted, lineHeight: 1.5, margin: '14px 0 0' }}>A card turns red after the days allowed. Use 0 for no limit. {def.key !== 'leads' || id === 'leads' ? 'Automatic moves, such as a signed offer going to orientation, still work after renaming.' : 'Leads leave this pipeline when they move to Hiring or are closed.'}</p>
  </>;
}

function CardTab({ def }: { def: PipeDef }) {
  const all = fieldCatalog(def.key, def.id); const shown = shownFields(def.key, def.id).filter((k) => all.some((f) => f.key === k));
  const save = (fields: string[]) => patchPipe(def.id, { fields });
  const drag = useRowDrag((from, before) => { const l = shown.filter((k) => k !== from); const a = shown.indexOf(from), b = shown.indexOf(before); l.splice(l.indexOf(before) + (a < b ? 1 : 0), 0, from); save(l); });
  return <>
    <p style={{ fontSize: 13, color: T.muted, margin: '0 0 6px' }}>Lines on each card, top to bottom. Empty ones are left out. Four or five keeps cards easy to scan.</p>
    {shown.map((k) => <div key={k} data-field-row={k} {...drag(k)}><Icon name="grip" size={14} style={{ color: '#B0B7BF', cursor: 'grab' }} /><span style={{ flex: 1, fontSize: 13.5 }}>{all.find((f) => f.key === k)!.label}</span><IconButton icon="x" label={`Hide ${all.find((f) => f.key === k)!.label}`} onClick={() => save(shown.filter((x) => x !== k))} /></div>)}
    <div style={{ marginTop: 14, display: 'flex', flexWrap: 'wrap', gap: 6 }}>{all.filter((f) => !shown.includes(f.key)).map((f) => <SmallBtn key={f.key} icon="plus" label={f.label} onClick={() => save([...shown, f.key])} />)}</div>
    <h3 style={{ fontSize: 14, fontWeight: 650, margin: '22px 0 4px' }}>Quick add</h3><p style={{ fontSize: 13, color: T.muted, margin: '0 0 8px' }}>Name and phone are always there. Add more boxes:</p>
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(170px,1fr))', gap: 8 }}>{quickFields(def.key, def.id).map((f) => { const on = (pipeCfg(def.id).quick || []).includes(f.key); return <label key={f.key} style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13 }}><input type="checkbox" checked={on} onChange={() => patchPipe(def.id, { quick: on ? (pipeCfg(def.id).quick || []).filter((k) => k !== f.key) : [...(pipeCfg(def.id).quick || []), f.key] })} />{f.label}</label>; })}</div>
  </>;
}

export function FieldsTab({ id, intro }: { id: string; intro?: string }) {
  const list = pipeCfg(id).custom || []; const blank = { label: '', type: 'text' as CustomField['type'], options: '' };
  const [v, setV] = React.useState(blank);
  const ok = v.label.trim() && (v.type !== 'select' || v.options.trim());
  const add = () => { if (!ok) return; const fid = saveCustomField(id, { label: v.label.trim(), type: v.type, ...(v.type === 'select' ? { options: v.options.split(',').map((x) => x.trim()).filter(Boolean) } : {}) }); void fid; setV(blank); };
  return <>
    <p style={{ fontSize: 13, color: T.muted, margin: '0 0 6px' }}>{intro ?? 'Fields only your company uses. They appear on each person’s record, and you can show them on cards.'}</p>
    {list.map((f) => <div key={f.id} style={row}><SaveInput aria-label="Field name" value={f.label} onSave={(label: string) => saveCustomField(id, { ...f, label: label.trim() })} style={{ flex: 1, height: 34 }} /><span style={{ fontSize: 12.5, color: T.muted, width: 150 }}>{TYPES.find((t) => t.value === f.type)?.label}{f.options ? ` (${f.options.length})` : ''}</span><IconButton icon="trash" tone="danger" label={`Remove ${f.label}`} onClick={() => removeCustomField(id, f.id)} /></div>)}
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 180px', gap: 10, marginTop: 14 }}>
      <Field label="Name"><Input value={v.label} onChange={(e: any) => setV({ ...v, label: e.target.value })} placeholder="e.g. Hazmat endorsement" /></Field>
      <Field label="Type"><Select value={v.type} onChange={(t: any) => setV({ ...v, type: t })} options={TYPES} /></Field>
    </div>
    {v.type === 'select' && <Field label="Choices"><Input value={v.options} onChange={(e: any) => setV({ ...v, options: e.target.value })} placeholder="Separate with commas: Reefer, Flatbed, Dry van" /></Field>}
    <SmallBtn label="Add field" icon="plus" tone={ok ? 'primary' : 'default'} onClick={add} />
  </>;
}

const STARTERS = [{ label: 'Same as Leads', stages: ['New', 'Contacting', 'Screening', 'Qualified'] }, { label: 'Owner-operators', stages: ['New', 'Equipment check', 'Lease terms', 'Insurance', 'Ready'] }, { label: 'Just three', stages: ['To do', 'In progress', 'Ready'] }];
function PipesTab({ def, commit, onOpenPipe }: { def: PipeDef; commit: (r: S.ActionResult) => void; onOpenPipe: (f: string | null) => void }) {
  const [name, setName] = React.useState(''); const [kind, setKind] = React.useState(0); const [ask, setAsk] = React.useState('');
  const P = S.pipes();
  const add = () => { if (!name.trim()) return; const id = addFunnel(name, STARTERS[kind].stages.map((title, i) => ({ title, color: PALETTE[(i * 2) % PALETTE.length] }))); setName(''); onOpenPipe(id); };
  return <>
    <MenuLabel>Lifecycle</MenuLabel>
    {(['leads', 'hiring', 'active', 'inactive'] as const).map((k) => <div key={k} style={row}><span style={{ width: 10, height: 10, borderRadius: 3, background: P[k].color, margin: '0 6px 0 10px' }} /><SaveInput aria-label="Pipeline name" value={P[k].label} onSave={(label: string) => patchPipe(k, { label: label.trim() })} style={{ flex: 1, height: 34 }} /></div>)}
    <div style={{ height: 12 }} /><MenuLabel>Extra lead pipelines</MenuLabel>
    {funnels().length === 0 && <p style={{ fontSize: 13, color: T.muted, margin: '2px 10px 10px' }}>Work a separate group of leads with its own stages, such as owner-operators or a new terminal.</p>}
    {funnels().map((f) => <div key={f.id} style={row}><span style={{ width: 10, height: 10, borderRadius: 3, background: f.color, margin: '0 6px 0 10px' }} /><SaveInput aria-label="Pipeline name" value={f.label || ''} onSave={(label: string) => patchPipe(f.id, { label: label.trim() })} style={{ flex: 1, height: 34 }} />
      {ask === f.id ? <SmallBtn tone="danger" label="Delete, move leads to Leads" onClick={async () => { if (isLarge() && await peopleIn(f.id).catch(() => 1)) { showSnack('Move the people out of this pipeline first', 'warning'); setAsk(''); return; } commit(S.deleteFunnel(f.id)); setAsk(''); if (def.id === f.id) onOpenPipe(null); }} /> : <IconButton icon="trash" tone="danger" label={`Delete ${f.label}`} onClick={() => setAsk(f.id)} />}</div>)}
    <form onSubmit={(e) => { e.preventDefault(); add(); }} style={{ display: 'grid', gridTemplateColumns: '1fr 180px auto', gap: 8, marginTop: 14 }}>
      <Input value={name} onChange={(e: any) => setName(e.target.value)} placeholder="New pipeline name" aria-label="New pipeline name" /><Select aria-label="Starting stages" value={String(kind)} onChange={(v: string) => setKind(+v)} options={STARTERS.map((s, i) => ({ value: String(i), label: s.label }))} /><SmallBtn label="Create" tone="primary" onClick={add} style={{ height: 38 }} />
    </form>
  </>;
}
