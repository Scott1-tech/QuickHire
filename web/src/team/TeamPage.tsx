/* Settings → Team: who works here, and who is using this browser. */
import React from 'react';
import { T } from '../tasks/lib';
import { Card, Field, ghostBtn, Input, Modal, primaryBtn, Select } from '../esign/ui';
import { svc as leads, useRecruit } from '../recruit/store';
import { activeMembers, addMember, editMember, initials, loadTeam, Member, meId, ROLES, setMe, team, useTeam } from './store';

const Err = ({ children }: any) => (children ? <div role="alert" style={{ fontSize: 13, color: '#C62820', marginTop: 10 }}>{children}</div> : null);
const link: React.CSSProperties = { border: 'none', background: 'none', padding: '6px 4px', fontFamily: 'inherit', fontSize: 13, fontWeight: 600, color: '#0062CC', cursor: 'pointer' };

const openLabel = (n: number) => `${n} open ${n === 1 ? 'lead' : 'leads'}`;

export default function TeamPage() {
  useTeam(); useRecruit();
  const [name, setName] = React.useState(''); const [role, setRole] = React.useState(ROLES[0]);
  const [error, setError] = React.useState(''); const [busy, setBusy] = React.useState(false); const [offline, setOffline] = React.useState(false);
  const [modal, setModal] = React.useState<{ kind: 'edit' | 'remove'; m: Member } | null>(null);
  React.useEffect(() => { loadTeam().then((ok) => setOffline(!ok)); }, []);
  const run = async (f: () => Promise<string>) => { setBusy(true); const e = await f(); setBusy(false); setError(e); return !e; };
  const add = async (e: React.FormEvent) => { e.preventDefault(); if (await run(() => addMember(name, role))) setName(''); };
  const people = activeMembers(); const left = team.members.filter((m) => !m.active);

  return <div style={{ maxWidth: 760 }}>
    <h1 style={{ margin: '0 0 4px', fontSize: 24, fontWeight: 700, letterSpacing: '-0.02em' }}>Team</h1>
    <p style={{ margin: '0 0 20px', fontSize: 14, color: T.muted }}>Everyone here can own leads and shows up on the KPIs page. The list is shared with your whole team.</p>
    {offline && <Err>The team couldn't be loaded. Changes won't save until the connection is back.</Err>}
    <Card style={{ padding: 18 }}>
      <form onSubmit={add} style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
        <Input aria-label="Name" value={name} onChange={(e: any) => setName(e.target.value)} placeholder="Full name" maxLength={80} style={{ flex: '1 1 220px' }} />
        <select aria-label="Role" value={role} onChange={(e) => setRole(e.target.value)} style={{ height: 40, padding: '0 10px', borderRadius: 10, border: `1px solid ${T.border}`, background: '#fff', fontFamily: 'inherit', fontSize: 13.5 }}>{ROLES.map((r) => <option key={r}>{r}</option>)}</select>
        <button type="submit" disabled={busy} style={primaryBtn}>Add person</button>
      </form>
      {!modal && <Err>{error}</Err>}
    </Card>
    <Card style={{ padding: '6px 18px', marginTop: 16 }}>
      {!people.length && <div style={{ padding: '16px 0', fontSize: 13.5, color: T.muted }}>Nobody yet. Add yourself first, then your teammates.</div>}
      {people.map((m, i) => <div key={m.id} data-member={m.name} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12, padding: '12px 0', borderTop: i ? `1px solid ${T.hair}` : 'none' }}>
        <span aria-hidden style={{ width: 34, height: 34, borderRadius: 999, background: '#5B7C99', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, fontWeight: 700 }}>{initials(m.name)}</span>
        <div style={{ flex: '1 1 160px', minWidth: 0 }}><div style={{ fontSize: 14, fontWeight: 650, overflowWrap: 'anywhere' }}>{m.name}</div><div style={{ fontSize: 12.5, color: T.muted }}>{m.role} · {openLabel(leads.openLeadsOf(m.id).length)}</div></div>
        {m.id === meId() ? <span style={{ fontSize: 12.5, fontWeight: 650, color: '#1E7B34' }}>You, on this computer</span> : <button style={link} onClick={() => setMe(m.id)}>This is me</button>}
        <button style={link} aria-label={`Edit ${m.name}`} onClick={() => { setError(''); setModal({ kind: 'edit', m }); }}>Edit</button>
        <button style={{ ...link, color: '#C62820' }} aria-label={`Remove ${m.name}`} onClick={() => { setError(''); setModal({ kind: 'remove', m }); }}>Remove</button>
      </div>)}
    </Card>
    {left.length > 0 && <Card style={{ padding: '12px 18px', marginTop: 16 }}>
      <div style={{ fontSize: 13, fontWeight: 650, color: T.muted }}>No longer on the team</div>
      {left.map((m) => <div key={m.id} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '6px 0', fontSize: 13.5 }}><span style={{ flex: 1 }}>{m.name}</span><button style={link} disabled={busy} onClick={() => run(() => editMember(m.id, { active: true }))}>Add back</button></div>)}
    </Card>}
    <p style={{ fontSize: 12.5, color: T.muted, lineHeight: 1.5 }}>Roles are labels only. QuickHire has no separate logins, so everyone with access sees and can change everything.</p>
    {modal && <Dialog key={modal.m.id} {...modal} busy={busy} error={error} run={run} onClose={() => setModal(null)} />}
  </div>;
}

function Dialog({ kind, m, busy, error, run, onClose }: { kind: 'edit' | 'remove'; m: Member; busy: boolean; error: string; run: (f: () => Promise<string>) => Promise<boolean>; onClose: () => void }) {
  const [name, setName] = React.useState(m.name); const [role, setRole] = React.useState(m.role); const [heir, setHeir] = React.useState('');
  const open = leads.openLeadsOf(m.id); const remove = kind === 'remove';
  const go = async () => {
    if (!await run(() => editMember(m.id, remove ? { active: false } : { name, role }))) return;
    if (remove) open.forEach((l: any) => leads.assign(l.id, heir));
    onClose();
  };
  return <Modal title={remove ? `Remove ${m.name}?` : 'Edit person'} width={440} onClose={onClose} footer={<>
    <button onClick={onClose} style={ghostBtn}>Cancel</button><button disabled={busy} onClick={go} style={{ ...primaryBtn, ...(remove ? { background: '#C62820' } : {}) }}>{remove ? 'Remove' : 'Save'}</button></>}>
    {remove ? <>
      <p style={{ margin: '0 0 14px', fontSize: 13.5, lineHeight: 1.5 }}>Their past work and hires stay in your records.</p>
      {open.length > 0 && <Field label={`Give their ${open.length} open ${open.length === 1 ? 'lead' : 'leads'} to`}><Select value={heir} onChange={setHeir} options={[{ value: '', label: 'Nobody for now' }, ...activeMembers().filter((x) => x.id !== m.id).map((x) => ({ value: x.id, label: x.name }))]} /></Field>}
    </> : <><Field label="Name"><Input value={name} maxLength={80} onChange={(e: any) => setName(e.target.value)} /></Field><Field label="Role"><Select value={role} onChange={setRole} options={ROLES} /></Field></>}
    <Err>{error}</Err>
  </Modal>;
}

/** Asks who is using this browser, so their work is recorded under their name. */
export function WhoAreYou({ openTeam }: { openTeam: () => void }) {
  const { rev } = useTeam(); const [later, setLater] = React.useState(false);
  if (rev === null || meId() || later) return null;
  const people = activeMembers();
  return <div role="region" aria-label="Who are you" style={{ flex: 'none', display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10, padding: '9px 20px', background: '#E8F2FF', borderBottom: '1px solid #C9E0FB', fontSize: 13 }}>
    {people.length ? <><span>Who's using QuickHire on this computer?</span>
      <select aria-label="Your name" value="" onChange={(e) => setMe(e.target.value)} style={{ height: 32, padding: '0 8px', borderRadius: 8, border: `1px solid ${T.border}`, background: '#fff', fontFamily: 'inherit', fontSize: 13 }}><option value="" disabled>Choose your name</option>{people.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></>
      : <span>Add your team so leads, calls and hires count for the right person.</span>}
    <button style={link} onClick={openTeam}>{people.length ? "I'm not listed" : 'Add team'}</button>
    <button style={{ ...link, color: T.muted, marginLeft: 'auto' }} onClick={() => setLater(true)}>Not now</button>
  </div>;
}
