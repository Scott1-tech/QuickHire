/* Previous employers and their safety history (49 CFR 391.23). Kept on the driver. */
import React from 'react';
import { T } from '../tasks/lib';
import { Btn, Card, EmptyState, Field, Input, Modal, Select } from '../esign/ui';
import { svc } from './store';
import { historyCoverage } from './file';
import { askEmployer } from './send';
import { showUndo } from '../shell/undo';

const STATUS: Record<string, { label: string; color: string }> = { none: { label: 'Not asked', color: '#6E6E73' }, requested: { label: 'Waiting for reply', color: '#0066CC' }, verified: { label: 'Verified', color: '#248A3D' }, unable: { label: 'No reply, effort recorded', color: '#A05A00' } };
const show = (d: string) => (d ? new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { month: 'short', year: 'numeric' }) : 'now');
export function WorkHistory({ d, toast }: { d: any; toast: (t: string, k?: string) => void }) {
  const list: any[] = d.employers || []; const cov = historyCoverage(list);
  const [edit, setEdit] = React.useState<any>(null); const [ask, setAsk] = React.useState<{ e: any; to: string } | null>(null); const [busy, setBusy] = React.useState(false);
  const save = () => {
    if (!edit.name?.trim() || !edit.startDate) return; const e = { status: 'none', ...edit, id: edit.id || 'emp_' + Math.random().toString(36).slice(2, 9), name: edit.name.trim() };
    svc.update(d.id, { employers: (edit.id ? list.map((x) => (x.id === e.id ? e : x)) : [...list, e]).sort((a, b) => String(b.startDate).localeCompare(String(a.startDate))) }); setEdit(null);
  };
  const mark = (e: any, status: string) => { svc.update(d.id, { employers: list.map((x) => (x.id === e.id ? { ...x, status, answeredAt: new Date().toISOString() } : x)) }); svc.log(d.id, 'compliance', `${e.name}: ${STATUS[status].label.toLowerCase()}`); };
  const remove = (e: any) => { svc.update(d.id, { employers: list.filter((x) => x.id !== e.id) }); showUndo(`${e.name} removed`, () => svc.update(d.id, { employers: list })); };
  const f = (k: string) => ({ value: edit?.[k] || '', onChange: (ev: any) => setEdit({ ...edit, [k]: ev.target.value }) });
  return <div data-testid="work-history">
    <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 12, flexWrap: 'wrap' }}>
      <p style={{ margin: 0, flex: '1 1 260px', fontSize: 13, color: T.muted, lineHeight: 1.5 }}>{!list.length ? 'You need the last three years of employers.' : cov.full ? 'The last three years are covered.' : `${cov.months} of the last 36 months covered.`}</p>
      <Btn kind="primary" size="sm" icon="plus" onClick={() => setEdit({})}>Add employer</Btn>
    </div>
    <Card style={{ overflow: 'hidden' }}>{!list.length ? <EmptyState icon="briefcase" title="No employers yet" body="Add each company the driver worked for, then ask it for the driver’s safety history." /> : list.map((e, i) => { const s = STATUS[e.status] || STATUS.none; return <div key={e.id} style={{ padding: '13px 16px', borderTop: i ? `1px solid ${T.hair}` : 'none', display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
      <div style={{ flex: '1 1 220px', minWidth: 0 }}><div style={{ fontSize: 14, fontWeight: 650 }}>{e.name}</div><div style={{ fontSize: 12.5, color: T.muted, marginTop: 2 }}>{[e.position, `${show(e.startDate)} to ${show(e.endDate)}`, e.dot && `DOT ${e.dot}`].filter(Boolean).join(' · ')}</div>{e.reason && <div style={{ fontSize: 12.5, color: T.faint, marginTop: 2 }}>Left: {e.reason}</div>}</div>
      <span style={{ fontSize: 12.5, fontWeight: 600, color: s.color }}>{s.label}</span>
      <div style={{ display: 'flex', gap: 6 }}>
        {e.status !== 'verified' && <Btn size="sm" onClick={() => setAsk({ e, to: e.email || '' })}>{e.status === 'requested' ? 'Ask again' : 'Ask for history'}</Btn>}
        <Select value="" aria-label={`Update ${e.name}`} onChange={(v: string) => (v === 'edit' ? setEdit(e) : v === 'remove' ? remove(e) : mark(e, v))} options={[{ value: '', label: 'Update' }, { value: 'verified', label: 'Mark verified' }, { value: 'unable', label: 'No reply' }, { value: 'edit', label: 'Edit' }, { value: 'remove', label: 'Remove' }]} style={{ width: 104, height: 32, fontSize: 12.5 }} />
      </div>
    </div>; })}</Card>
    {edit && <Modal title={edit.id ? 'Edit employer' : 'Add employer'} onClose={() => setEdit(null)} width={520} footer={<><Btn onClick={() => setEdit(null)}>Cancel</Btn><Btn kind="primary" disabled={!edit.name?.trim() || !edit.startDate} onClick={save}>Save</Btn></>}>
      <Field label="Company"><Input {...f('name')} autoFocus aria-label="Company" /></Field>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0 12px' }}>
        <Field label="Started"><Input type="date" {...f('startDate')} aria-label="Started" /></Field><Field label="Left (empty if still there)"><Input type="date" {...f('endDate')} aria-label="Left" /></Field>
        <Field label="Position"><Input {...f('position')} /></Field><Field label="DOT number"><Input {...f('dot')} /></Field>
        <Field label="Safety department email"><Input type="email" {...f('email')} /></Field><Field label="Phone"><Input type="tel" {...f('phone')} /></Field>
      </div>
      <Field label="Reason for leaving"><Input {...f('reason')} /></Field>
    </Modal>}
    {ask && <Modal title={`Ask ${ask.e.name}`} subtitle="Sends a safety performance history request by email. Get the driver’s signed release before you ask about drug and alcohol tests." onClose={() => setAsk(null)} width={460} footer={<><Btn onClick={() => setAsk(null)}>Cancel</Btn><Btn kind="primary" icon="send" disabled={busy || !ask.to} onClick={async () => { setBusy(true); const r = await askEmployer(d.id, ask.e.id, ask.to.trim()); setBusy(false); toast(r.message, r.ok ? 'success' : 'error'); if (r.ok) setAsk(null); }}>{busy ? 'Sending…' : 'Send request'}</Btn></>}>
      <Field label="Their email"><Input type="email" autoFocus value={ask.to} onChange={(e: any) => setAsk({ ...ask, to: e.target.value })} /></Field>
    </Modal>}
  </div>;
}
