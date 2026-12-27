/* Settings → Users & Roles with real accounts. */
import React from 'react';
import { T, Avatar } from '../tasks/lib';
import { Modal, Field, Input, Select, Icon, SettingRow } from '../esign/ui';
import { SmallBtn } from '../pipes/ui';
import { api, isManager, Member, MY_ROLE, session, setTeam, useTeam } from './session';
import { PageHeader } from './PageHeader';
import { showSnack } from './undo';
import { useIntent } from './intents';

const ROLE: Record<string, string> = { owner: 'Owner', manager: 'Manager', recruiter: 'Recruiter' };
const roles = () => Object.entries(ROLE).filter(([k]) => k !== 'owner' || MY_ROLE === 'owner').map(([value, label]) => ({ value, label }));
const card: React.CSSProperties = { background: '#fff', border: `1px solid ${T.border}`, borderRadius: 14, overflow: 'hidden', marginBottom: 18 };

export function LinkBox({ link, label = 'Invitation link' }: { link: string; label?: string }) {
  const [ok, setOk] = React.useState(false);
  return <div style={{ display: 'flex', gap: 8 }}><Input readOnly value={link} aria-label={label} data-testid="invite-link" onFocus={(e: any) => e.target.select()} style={{ flex: 1 }} /><SmallBtn icon={ok ? 'check' : 'copy'} label={ok ? 'Copied' : 'Copy'} onClick={() => { void navigator.clipboard?.writeText(link).then(() => setOk(true)); }} style={{ height: 38 }} /></div>;
}

function Invite({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [v, setV] = React.useState({ email: '', name: '', role: 'recruiter' }); const [err, setErr] = React.useState(''); const [busy, setBusy] = React.useState(false); const [link, setLink] = React.useState('');
  const go = async () => {
    if (busy) return; setBusy(true); setErr('');
    try { const r = await api('POST', '/team/invite', v); onDone(); if (r.link) setLink(r.link); else { showSnack(`Invitation emailed to ${v.email}`); onClose(); } } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };
  if (link) return <Modal title="Send them this link" subtitle="Email isn’t connected on the server yet, so the invitation wasn’t sent." width={480} onClose={onClose} footer={<SmallBtn tone="primary" label="Done" onClick={onClose} style={{ height: 36 }} />}><LinkBox link={link} /><p style={{ fontSize: 12.5, color: T.muted, margin: '10px 0 0' }}>It works once, for 7 days. Only share it with {v.name || v.email}.</p></Modal>;
  return <Modal title="Invite a teammate" subtitle="They choose their own password from the invitation." width={460} onClose={onClose} footer={<><SmallBtn label="Cancel" onClick={onClose} style={{ height: 36 }} /><SmallBtn tone="primary" label={busy ? 'Sending…' : 'Send invitation'} onClick={go} style={{ height: 36 }} /></>}>
    {err && <div role="alert" style={{ marginBottom: 12, color: '#B3261E', fontSize: 13 }}>{err}</div>}
    <Field label="Work email"><Input autoFocus type="email" aria-label="Work email" value={v.email} onChange={(e: any) => setV({ ...v, email: e.target.value })} onKeyDown={(e: any) => { if (e.key === 'Enter') void go(); }} /></Field>
    <Field label="Name"><Input value={v.name} aria-label="Name" onChange={(e: any) => setV({ ...v, name: e.target.value })} /></Field>
    <Field label="Role" hint="Managers can also invite people and customize pipelines."><Select aria-label="Role" value={v.role} onChange={(role: string) => setV({ ...v, role })} options={roles()} /></Field>
  </Modal>;
}

function Password({ onClose }: { onClose: () => void }) {
  const [v, setV] = React.useState({ current: '', password: '' }); const [err, setErr] = React.useState('');
  const go = async () => { setErr(''); try { await api('POST', '/auth/password', v); showSnack('Password changed. Other devices were signed out.'); onClose(); } catch (e: any) { setErr(e.message); } };
  return <Modal title="Change password" width={420} onClose={onClose} footer={<><SmallBtn label="Cancel" onClick={onClose} style={{ height: 36 }} /><SmallBtn tone="primary" label="Change password" onClick={go} style={{ height: 36 }} /></>}>
    {err && <div role="alert" style={{ marginBottom: 12, color: '#B3261E', fontSize: 13 }}>{err}</div>}
    <Field label="Current password"><Input type="password" autoComplete="current-password" autoFocus value={v.current} onChange={(e: any) => setV({ ...v, current: e.target.value })} /></Field>
    <Field label="New password" hint="At least 10 characters."><Input type="password" autoComplete="new-password" value={v.password} onChange={(e: any) => setV({ ...v, password: e.target.value })} /></Field>
  </Modal>;
}

export function TeamPanel() {
  const team = useTeam(); const [modal, setModal] = React.useState<null | 'invite' | 'password'>(null); const [link, setLink] = React.useState<{ who: string; link: string } | null>(null);
  useIntent('invite', () => { if (isManager) setModal('invite'); });
  const refresh = React.useCallback(async () => { try { setTeam(await api('GET', '/team')); } catch { /* shown by the sync status */ } }, []);
  React.useEffect(() => { void refresh(); }, [refresh]);
  const change = async (m: Member, patch: any, done: string) => { try { await api('PATCH', `/team/${m.id}`, patch); showSnack(done); } catch (e: any) { showSnack(e.message, 'warning'); } void refresh(); };
  const again = async (m: Member) => { try { const r = await api('POST', `/team/${m.id}/resend`, {}); if (r.link) setLink({ who: m.name, link: r.link }); else showSnack(`Invitation sent again to ${m.email}`); } catch (e: any) { showSnack(e.message, 'warning'); } };
  const order = { active: 0, invited: 1, disabled: 2 };
  return <div style={{ maxWidth: 760 }}>
    <PageHeader size="md" title="Users & Roles" subtitle={`Who can use ${session!.company}’s workspace.`} action={isManager ? <SmallBtn tone="primary" icon="userPlus" label="Invite teammate" onClick={() => setModal('invite')} style={{ height: 38 }} /> : undefined} />
    <section style={card}>{[...team].sort((a, b) => order[a.status] - order[b.status]).map((m, i) => { const me = m.id === session!.user.id; const locked = !isManager || me || (m.role === 'owner' && MY_ROLE !== 'owner');
      return <div key={m.id} data-member={m.email} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 18px', borderTop: i ? `1px solid ${T.hair}` : 0, flexWrap: 'wrap', opacity: m.status === 'disabled' ? 0.6 : 1 }}>
        <Avatar name={m.name} size={34} /><div style={{ flex: '1 1 180px', minWidth: 0 }}><div style={{ fontSize: 13.5, fontWeight: 600 }}>{m.name}{me && <span style={{ color: T.faint, fontWeight: 500 }}> (you)</span>}</div><div style={{ fontSize: 12, color: T.muted, overflowWrap: 'anywhere' }}>{m.email}{m.status === 'invited' ? ' · invited' : m.status === 'disabled' ? ' · no access' : ''}</div></div>
        {locked ? <span style={{ fontSize: 12.5, color: T.muted }}>{ROLE[m.role]}</span> : <>
          {m.status === 'invited' && <SmallBtn label="Send again" onClick={() => void again(m)} />}
          {m.status !== 'disabled' && <Select aria-label={`Role of ${m.name}`} value={m.role} onChange={(role: string) => void change(m, { role }, `${m.name} is now ${ROLE[role].toLowerCase()}`)} options={roles()} style={{ width: 130, height: 32 }} />}
          {m.status === 'disabled' ? <SmallBtn label="Give access" onClick={() => void change(m, { status: 'active' }, `${m.name} can sign in again`)} /> : <SmallBtn tone="danger" label={m.status === 'invited' ? 'Cancel' : 'Remove access'} onClick={() => void change(m, { status: 'disabled' }, `${m.name} no longer has access`)} />}
        </>}
      </div>; })}</section>
    <section style={{ ...card, padding: '4px 18px' }}>
      <SettingRow label="Your password" desc={`Signed in as ${session!.user.email}`}><SmallBtn label="Change password" onClick={() => setModal('password')} /></SettingRow>
      <SettingRow label="Email and text messages" desc={`Email is ${session!.email ? 'connected' : 'not connected'}. Texting is ${session!.sms ? 'connected' : 'not connected'}. Texting is set up in Connections, email by the person who runs the server.`}><Icon name={session!.email && session!.sms ? 'checkCircle' : 'alert'} size={18} /></SettingRow>
    </section>
    {modal === 'invite' && <Invite onClose={() => setModal(null)} onDone={() => void refresh()} />}{modal === 'password' && <Password onClose={() => setModal(null)} />}
    {link && <Modal title={`Link for ${link.who}`} subtitle="Email isn’t connected on the server yet." width={480} onClose={() => setLink(null)}><LinkBox link={link.link} /></Modal>}
  </div>;
}
