/* Settings → Users & Roles (team + invitations) and Settings → Preferences
   (role-based home, list density, Get started checklist, shortcuts). */
import React from 'react';
import { MY_ID } from './session';
import { Hover } from '../lib/dc';
import { T, Avatar } from '../tasks/lib';
import { Modal, Field, Input, Select, Icon, primaryBtn, ghostBtn, Segmented, SettingRow, EmptyState } from '../esign/ui';
import { useShell, svc as shellSvc, store as shellStore } from './store';
import { RECRUITERS } from '../pipes/stages';
import { useIntent } from './intents';
import { session } from './session';
import { TeamPanel } from './TeamPanel';
import { showUndo, showSnack } from './undo';
import { usePrefs, setPrefs } from './prefs';
import { useOnboardingState, setDismissed, resetOnboarding, restoreOnboarding, progressOf } from './onboarding';
import { appNav } from './nav';
import { TimeAgo } from './TimeAgo';
import { PageHeader } from './PageHeader';

const ROLES = [{ value: 'Recruiter', label: 'Recruiter' }, { value: 'Manager', label: 'Manager' }, { value: 'Admin', label: 'Admin' }];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function PageTitle({ title, desc, right }: { title: string; desc?: string; right?: React.ReactNode }) {
  return <PageHeader size="md" title={title} subtitle={desc} action={right} />;
}

function InviteModal({ onClose }: { onClose: () => void }) {
  const [email, setEmail] = React.useState('');
  const [name, setName] = React.useState('');
  const [role, setRole] = React.useState('Recruiter');
  const [touched, setTouched] = React.useState(false);
  const valid = EMAIL_RE.test(email.trim());
  const dupe = shellStore.records.some((r: any) => r.type === 'invite' && String(r.data?.email || '').toLowerCase() === email.trim().toLowerCase());
  const send = () => {
    setTouched(true);
    if (!valid || dupe) return;
    shellSvc.addRecord('invite', { title: name.trim() || email.trim(), subtitle: `${role} · invitation sent`, email: email.trim(), name: name.trim(), role, status: 'pending' });
    showSnack(`Invitation sent to ${email.trim()}`);
    onClose();
  };
  return <Modal title="Invite a teammate" subtitle="They’ll get an email to join your QuickHire workspace." width={460} onClose={onClose}
    footer={<><Hover as="button" onClick={onClose} style={ghostBtn} hover={{ background: 'rgba(0,0,0,0.04)' }}>Cancel</Hover><Hover as="button" onClick={send} style={{ ...primaryBtn, opacity: valid && !dupe ? 1 : 0.55 }} hover={{ background: '#0066D6' }} data-invite-send>Send invitation</Hover></>}>
    <Field label="Work email" hint={touched && !valid ? 'Enter a valid email address.' : dupe ? 'This person already has a pending invitation.' : undefined}>
      <Input autoFocus type="email" value={email} onChange={(e: any) => setEmail(e.target.value)} onKeyDown={(e: any) => { if (e.key === 'Enter') send(); }} placeholder="name@company.com" aria-label="Work email" style={touched && (!valid || dupe) ? { borderColor: '#FF3B30' } : undefined} />
    </Field>
    <Field label="Name (optional)"><Input value={name} onChange={(e: any) => setName(e.target.value)} placeholder="Full name" /></Field>
    <Field label="Role" hint="Recruiters work leads and candidates. Managers also see the team dashboard and reports."><Select value={role} onChange={setRole} options={ROLES} /></Field>
  </Modal>;
}

export function TeamSettings() { return session ? <TeamPanel /> : <ExampleTeam />; }
function ExampleTeam() {
  useShell();
  const [open, setOpen] = React.useState(false);
  useIntent('invite', () => setOpen(true));
  const invites = shellStore.records.filter((r: any) => r.type === 'invite');
  const members = RECRUITERS.map((r) => ({ ...r, role: r.id === MY_ID ? 'Admin' : 'Recruiter', you: r.id === MY_ID }));
  const revoke = (rec: any) => { const i = shellSvc.removeRecord(rec.id); showUndo(`Invitation to ${rec.data?.email || rec.title} revoked`, () => shellSvc.restoreRecord(rec, i), { kind: 'warning' }); };
  return <div style={{ maxWidth: 760 }}>
    <PageTitle title="Users & Roles" desc="Your team and their access." right={<Hover as="button" onClick={() => setOpen(true)} style={primaryBtn} hover={{ background: '#0066D6' }} data-invite-open><Icon name="userPlus" size={15} />Invite teammate</Hover>} />
    <section style={{ background: '#fff', border: `1px solid ${T.border}`, borderRadius: 14, overflow: 'hidden', marginBottom: 18 }}>
      <div style={{ padding: '12px 18px', fontSize: 11, fontWeight: 700, letterSpacing: '0.05em', textTransform: 'uppercase', color: T.faint, borderBottom: `1px solid ${T.hair}` }}>Members · {members.length}</div>
      {members.map((m) => <div key={m.id} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 18px', borderTop: `1px solid ${T.hair}` }}>
        <Avatar name={m.name} size={32} />
        <div style={{ flex: 1, minWidth: 0 }}><div style={{ fontSize: 13.5, fontWeight: 600 }}>{m.name}{m.you && <span style={{ marginLeft: 6, fontSize: 11.5, color: T.faint, fontWeight: 500 }}>(you)</span>}</div><div style={{ fontSize: 12, color: T.faint }}>{m.name.toLowerCase().replace(' ', '.')}@quickhire.app</div></div>
        <span style={{ fontSize: 12, fontWeight: 600, color: T.muted, background: '#F2F2F7', borderRadius: 999, padding: '3px 10px' }}>{m.role}</span>
      </div>)}
    </section>
    <section style={{ background: '#fff', border: `1px solid ${T.border}`, borderRadius: 14, overflow: 'hidden' }}>
      <div style={{ padding: '12px 18px', fontSize: 11, fontWeight: 700, letterSpacing: '0.05em', textTransform: 'uppercase', color: T.faint, borderBottom: `1px solid ${T.hair}` }}>Pending invitations · {invites.length}</div>
      {invites.length === 0 ? <EmptyState icon="users" title="No pending invitations" body="Invite a recruiter or manager to share leads, tasks and pipelines." action={<Hover as="button" onClick={() => setOpen(true)} style={primaryBtn} hover={{ background: '#0066D6' }}>Invite teammate</Hover>} />
        : invites.map((r: any) => <div key={r.id} data-invite={r.data?.email} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 18px', borderTop: `1px solid ${T.hair}` }}>
          <span style={{ width: 32, height: 32, flex: 'none', borderRadius: 999, background: '#F2F2F7', color: T.muted, display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Icon name="mail" size={15} /></span>
          <div style={{ flex: 1, minWidth: 0 }}><div style={{ fontSize: 13.5, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{r.data?.name || r.data?.email}</div><div style={{ fontSize: 12, color: T.faint }}>{r.data?.email} · {r.data?.role} · invited <TimeAgo iso={r.at} /></div></div>
          <Hover as="button" onClick={() => revoke(r)} style={{ ...ghostBtn, height: 30, padding: '0 11px', fontSize: 12.5, color: '#C62820' }} hover={{ background: 'rgba(255,59,48,0.06)' }}>Revoke</Hover>
        </div>)}
    </section>
    {open && <InviteModal onClose={() => setOpen(false)} />}
  </div>;
}

export function PreferencesSettings() {
  const prefs = usePrefs();
  const ob = useOnboardingState();
  const prog = progressOf(ob.done);
  return <div style={{ maxWidth: 760 }}>
    <PageTitle title="Preferences" desc="How QuickHire looks and where it starts — just for you." />
    <section style={{ background: '#fff', border: `1px solid ${T.border}`, borderRadius: 14, padding: '4px 18px' }}>
      <SettingRow label="Role" desc={prefs.role === 'recruiter' ? 'Home opens on “My day”: your tasks, calls to return and leads needing a next step.' : 'Home opens on the team dashboard.'}>
        <Segmented value={prefs.role} onChange={(v: any) => setPrefs({ role: v })} options={[{ value: 'recruiter', label: 'Recruiter' }, { value: 'manager', label: 'Manager' }]} />
      </SettingRow>
      <SettingRow label="Density" desc="Row spacing in Tasks, the Pipelines list and the Drivers table.">
        <Segmented value={prefs.density} onChange={(v: any) => setPrefs({ density: v })} options={[{ value: 'comfortable', label: 'Comfortable' }, { value: 'compact', label: 'Compact' }]} />
      </SettingRow>
      <SettingRow label="Get started checklist" desc={`${prog.done} of ${prog.total} steps done${ob.dismissed ? ' · hidden' : ''}.`}>
        <div style={{ display: 'flex', gap: 8 }}>
          {ob.dismissed ? <Hover as="button" onClick={() => setDismissed(false)} style={{ ...ghostBtn, height: 32, fontSize: 12.5 }} hover={{ background: 'rgba(0,0,0,0.04)' }}>Show</Hover>
            : <Hover as="button" onClick={() => setDismissed(true)} style={{ ...ghostBtn, height: 32, fontSize: 12.5 }} hover={{ background: 'rgba(0,0,0,0.04)' }}>Hide</Hover>}
          <Hover as="button" onClick={() => { const prev = { ...ob }; resetOnboarding(); showUndo('Checklist restarted', () => restoreOnboarding(prev), { kind: 'info' }); }} style={{ ...ghostBtn, height: 32, fontSize: 12.5 }} hover={{ background: 'rgba(0,0,0,0.04)' }}>Restart</Hover>
        </div>
      </SettingRow>
      <SettingRow label="Keyboard shortcuts" desc="Press ? anywhere to see them. ⌘K / Ctrl+K opens the command palette.">
        <Hover as="button" onClick={() => appNav().openHelp()} style={{ ...ghostBtn, height: 32, fontSize: 12.5 }} hover={{ background: 'rgba(0,0,0,0.04)' }}>View shortcuts</Hover>
      </SettingRow>
    </section>
  </div>;
}
