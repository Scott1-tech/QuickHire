/* Settings of a real workspace: the company, its own phone, text and lead accounts,
   and, for the people who run the server, the companies on it. */
import React from 'react';
import { T } from '../tasks/lib';
import { Modal, Field, Input, Icon, SettingRow } from '../esign/ui';
import { SmallBtn } from '../pipes/ui';
import { api, isManager, MY_EMAIL, session } from './session';
import { PageHeader } from './PageHeader';
import { LinkBox } from './TeamPanel';
import { showSnack } from './undo';
import { appNav } from './nav';
import { PhoneCallingSettings } from '../phone/PhoneSettings';

const card: React.CSSProperties = { background: '#fff', border: `1px solid ${T.border}`, borderRadius: 14, overflow: 'hidden', marginBottom: 18 };
const Err = ({ children }: any) => (children ? <div role="alert" style={{ marginBottom: 12, color: '#B3261E', fontSize: 13 }}>{children}</div> : null);
const Loading = ({ error, again }: { error: string; again: () => void }) => <div style={{ padding: '28px 0', fontSize: 13.5, color: T.muted }}>{error ? <>{error} <SmallBtn label="Try again" onClick={again} /></> : 'Loading…'}</div>;

function useLoad<V>(path: string): [V | null, (v: V) => void, string, () => void] {
  const [v, setV] = React.useState<V | null>(null); const [err, setErr] = React.useState('');
  const load = React.useCallback(() => { setErr(''); api('GET', path).then(setV, (e) => setErr(e.message)); }, [path]);
  React.useEffect(load, [load]);
  return [v, setV, err, load];
}

/* ── Company ── */
export function CompanyPanel() {
  const [saved, setSaved, loadErr, load] = useLoad<{ name: string; contact: string }>('/company');
  const [v, setV] = React.useState({ name: '', contact: '' }); const [err, setErr] = React.useState(''); const [busy, setBusy] = React.useState(false);
  React.useEffect(() => { if (saved) setV(saved); }, [saved]);
  const changed = !!saved && (v.name !== saved.name || v.contact !== saved.contact);
  const save = async () => {
    if (!changed || busy) return; setBusy(true); setErr('');
    try { setSaved(await api('PATCH', '/company', v)); showSnack(v.name === session!.company ? 'Company details saved' : 'Company details saved. The new name shows everywhere after you reload the page.'); } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };
  return <div style={{ maxWidth: 640 }}>
    <PageHeader size="md" title="Company" subtitle="How your company appears to drivers in emails, texts and application links." />
    {!saved ? <Loading error={loadErr} again={load} /> : <section style={{ ...card, padding: 18 }}>
      <Err>{err}</Err>
      <Field label="Company name"><Input aria-label="Company name" value={v.name} disabled={!isManager} onChange={(e: any) => setV({ ...v, name: e.target.value })} /></Field>
      <Field label="Email for drivers’ replies" hint="When a driver answers an email from QuickHire, it goes here. New applications are announced here too."><Input aria-label="Email for drivers’ replies" type="email" value={v.contact} disabled={!isManager} placeholder={MY_EMAIL} onChange={(e: any) => setV({ ...v, contact: e.target.value })} /></Field>
      {isManager ? <SmallBtn tone="primary" label={busy ? 'Saving…' : 'Save'} disabled={!changed || busy} onClick={save} style={{ height: 36 }} /> : <div style={{ fontSize: 12.5, color: T.faint }}>Owners and managers can change this.</div>}
    </section>}
    <p style={{ fontSize: 12.5, color: T.faint, margin: 0 }}>The legal name, DOT and MC numbers printed on contracts are set in e-Signature → Settings.</p>
  </div>;
}

/* ── Phone ── */
export function PhonePanel() {
  return <div style={{ maxWidth: 760 }}>
    <PageHeader size="md" title="Phone" subtitle="Calling from inside QuickHire. The call log and texts use the RingCentral account in Connections."
      action={isManager ? <SmallBtn label="Open Connections" onClick={() => appNav().openSettings('connections')} style={{ height: 36 }} /> : undefined} />
    <PhoneCallingSettings />
  </div>;
}

/* ── Connections ── */
type Shown = { connected: boolean; onServer: boolean; fields: Record<string, { set: boolean; value: string }> };
type Overview = { groups: Record<string, Shown>; email: boolean; canSave: boolean; unreadable: boolean; addresses: Record<string, string> };
const FIELDS: Record<string, [string, string?]> = {
  RINGCENTRAL_CLIENT_ID: ['Client ID'], RINGCENTRAL_CLIENT_SECRET: ['Client Secret'], RINGCENTRAL_JWT_TOKEN: ['JWT credential'], RINGCENTRAL_FROM: ['Phone number', 'The RingCentral number that calls and texts come from, like +12145550100.'],
  TWILIO_ACCOUNT_SID: ['Account SID'], TWILIO_AUTH_TOKEN: ['Auth Token'], TWILIO_FROM: ['Phone number', 'The Twilio number that texts come from.'],
  LEAD_WEBHOOK_SECRET: ['Secret', 'Make up a long password. Zapier or your website sends it along with every lead.'],
  META_APP_SECRET: ['App Secret'], META_VERIFY_TOKEN: ['Verify token', 'Make one up, then type the same one in Meta.'], META_PAGE_TOKEN: ['Page access token'],
  INDEED_WEBHOOK_SECRET: ['Secret'],
};
const GROUPS: { key: string; title: string; what: string; where: string; address?: string; addressHint?: string; test?: boolean }[] = [
  { key: 'ringcentral', title: 'RingCentral', what: 'Call log, voicemail and texts from your own RingCentral number.', where: 'In the RingCentral developer console, open your app and copy its Client ID and Client Secret. Create the JWT credential under your name → Credentials.', address: 'ringcentral', addressHint: 'Webhook address for incoming texts', test: true },
  { key: 'twilio', title: 'Twilio', what: 'Text messages from your own Twilio number.', where: 'The Account SID and Auth Token are on the first page of the Twilio console.', address: 'twilio', addressHint: 'In Twilio, set this as “A message comes in”', test: true },
  { key: 'leads', title: 'Zapier or your website', what: 'Leads from any form land on the Leads pipeline.', where: 'Send leads as JSON to the address below, with the secret in a header named X-QuickHire-Secret.', address: 'leads', addressHint: 'Send leads to' },
  { key: 'meta', title: 'Facebook and Instagram lead ads', what: 'Leads from your Meta ads, the moment someone fills in the form.', where: 'In Meta for Developers, open your app. The App Secret is under Settings → Basic.', address: 'meta', addressHint: 'Callback address for Webhooks → Page → leadgen' },
  { key: 'indeed', title: 'Indeed', what: 'Applicants from Indeed Apply.', where: 'Indeed gives you the secret when they approve your account.', address: 'indeed', addressHint: 'Address for Indeed' },
];

function Address({ label, value }: { label: string; value: string }) {
  return <div style={{ marginTop: 14 }}><div style={{ fontSize: 12, fontWeight: 600, color: T.muted, marginBottom: 5 }}>{label}</div><LinkBox link={value} label={label} /></div>;
}

function Connect({ g, now, address, canSave, onClose, onSaved }: { g: (typeof GROUPS)[number]; now: Shown; address: string; canSave: boolean; onClose: () => void; onSaved: (v: Overview) => void }) {
  const names = Object.keys(now.fields);
  const [v, setV] = React.useState<Record<string, string>>(() => Object.fromEntries(names.map((n) => [n, now.onServer ? '' : now.fields[n].value])));
  const [err, setErr] = React.useState(''); const [busy, setBusy] = React.useState(false);
  const kept = (n: string) => now.fields[n].set && !now.onServer;
  const ready = canSave && names.every((n) => v[n].trim() || kept(n));
  const save = async () => { if (!ready || busy) return; setBusy(true); setErr(''); try { onSaved(await api('PUT', `/connections/${g.key}`, v)); showSnack(`${g.title} saved`); onClose(); } catch (e: any) { setErr(e.message); setBusy(false); } };
  return <Modal title={`Connect ${g.title}`} subtitle={g.where} width={520} onClose={onClose} footer={<><SmallBtn label="Cancel" onClick={onClose} style={{ height: 36 }} /><SmallBtn tone="primary" label={busy ? 'Saving…' : 'Save'} disabled={!ready || busy} onClick={save} style={{ height: 36 }} /></>}>
    <Err>{err || (!canSave ? 'Keys can’t be saved yet: the person who runs the server has to set SECRET_KEY first.' : '')}</Err>
    {names.map((n, i) => <Field key={n} label={FIELDS[n]?.[0] || n} hint={FIELDS[n]?.[1]}><Input aria-label={FIELDS[n]?.[0] || n} autoFocus={!i} autoComplete="off" spellCheck={false} value={v[n]} placeholder={kept(n) ? 'Saved. Leave empty to keep it.' : ''} onChange={(e: any) => setV({ ...v, [n]: e.target.value })} /></Field>)}
    {address && <Address label={g.addressHint!} value={address} />}
  </Modal>;
}

export function ConnectionsPanel() {
  const [o, setO, loadErr, load] = useLoad<Overview>('/connections');
  const [open, setOpen] = React.useState(''); const [testing, setTesting] = React.useState('');
  const test = async (key: string) => { setTesting(key); try { const r = await api('POST', `/connections/${key}/test`, {}); showSnack(r.detail, r.ok ? 'success' : 'warning'); } catch (e: any) { showSnack(e.message, 'warning'); } finally { setTesting(''); } };
  const [removing, setRemoving] = React.useState('');
  const remove = async (key: string, title: string) => { try { setO(await api('DELETE', `/connections/${key}`)); showSnack(`${title} disconnected`); } catch (e: any) { showSnack(e.message, 'warning'); } setRemoving(''); };
  const g = GROUPS.find((x) => x.key === open); const r = GROUPS.find((x) => x.key === removing);
  return <div style={{ maxWidth: 760 }}>
    <PageHeader size="md" title="Connections" subtitle="Your company’s own phone, text and lead accounts. Other companies on QuickHire can’t see or use them." />
    {!o ? <Loading error={loadErr} again={load} /> : <>
      {o.unreadable && <div role="alert" style={{ ...card, padding: '12px 18px', fontSize: 13, color: '#8A4B00', background: '#FFF8EC' }}>Your saved keys can’t be read because the server’s SECRET_KEY changed. Enter them again.</div>}
      <section style={{ ...card, padding: '4px 18px' }}>{GROUPS.map((x) => { const s = o.groups[x.key]; return <div key={x.key} data-connection={x.key}>
        <SettingRow label={<span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>{x.title}<span style={{ fontSize: 11.5, fontWeight: 600, borderRadius: 999, padding: '2px 8px', color: s.connected ? '#1E7B34' : T.muted, background: s.connected ? '#E8F7EC' : '#F2F2F7' }}>{s.connected ? 'Connected' : 'Not connected'}</span></span>}
          desc={s.onServer ? `${x.what} Set up on the server.` : x.what}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
            {s.connected && x.test && <SmallBtn label={testing === x.key ? 'Checking…' : 'Check'} disabled={!!testing} onClick={() => void test(x.key)} />}
            <SmallBtn tone={s.connected ? undefined : 'primary'} label={s.connected ? 'Change' : 'Connect'} onClick={() => setOpen(x.key)} />
            {s.connected && !s.onServer && <SmallBtn tone="danger" label="Disconnect" onClick={() => setRemoving(x.key)} />}
          </div>
        </SettingRow></div>; })}
      </section>
      <section style={{ ...card, padding: '4px 18px' }}><SettingRow label="Email" desc={o.email ? 'QuickHire sends email under your company’s name. Replies go to the address in Settings → Company.' : 'Not connected yet. The person who runs the server sets this up.'}><Icon name={o.email ? 'check' : 'alert'} size={16} style={{ color: o.email ? '#1E7B34' : '#A05A00' }} /></SettingRow></section>
    </>}
    {o && g && <Connect g={g} now={o.groups[g.key]} address={g.address ? o.addresses[g.address] : ''} canSave={o.canSave} onClose={() => setOpen('')} onSaved={setO} />}
    {r && <Modal title={`Disconnect ${r.title}?`} subtitle="QuickHire forgets the keys. You can connect again later, but you’ll have to enter them again." width={440} onClose={() => setRemoving('')} footer={<><SmallBtn label="Keep it" onClick={() => setRemoving('')} style={{ height: 36 }} /><SmallBtn tone="danger" label="Disconnect" onClick={() => void remove(r.key, r.title)} style={{ height: 36 }} /></>} />}
  </div>;
}

/* ── Companies (for the people who run the server) ── */
type Row = { id: string; name: string; status: 'active' | 'suspended'; createdAt: string; people: number; joined: boolean; home: boolean };

function AddCompany({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [v, setV] = React.useState({ name: '', ownerName: '', email: '' }); const [err, setErr] = React.useState(''); const [busy, setBusy] = React.useState(false); const [link, setLink] = React.useState('');
  const go = async () => {
    if (busy) return; setBusy(true); setErr('');
    try { const r = await api('POST', '/companies', v); onDone(); if (r.link) setLink(r.link); else { showSnack(`Invitation emailed to ${v.email}`); onClose(); } } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };
  if (link) return <Modal title="Send the owner this link" subtitle="Email isn’t connected on the server yet, so the invitation wasn’t sent." width={480} onClose={onClose} footer={<SmallBtn tone="primary" label="Done" onClick={onClose} style={{ height: 36 }} />}><LinkBox link={link} /></Modal>;
  return <Modal title="Add a company" subtitle="It gets its own empty workspace. The owner chooses a password and invites their team." width={460} onClose={onClose} footer={<><SmallBtn label="Cancel" onClick={onClose} style={{ height: 36 }} /><SmallBtn tone="primary" label={busy ? 'Adding…' : 'Add and invite'} disabled={busy} onClick={go} style={{ height: 36 }} /></>}>
    <Err>{err}</Err>
    <Field label="Company name"><Input autoFocus aria-label="Company name" value={v.name} onChange={(e: any) => setV({ ...v, name: e.target.value })} /></Field>
    <Field label="Owner’s name"><Input aria-label="Owner’s name" value={v.ownerName} onChange={(e: any) => setV({ ...v, ownerName: e.target.value })} /></Field>
    <Field label="Owner’s email"><Input type="email" aria-label="Owner’s email" value={v.email} onChange={(e: any) => setV({ ...v, email: e.target.value })} onKeyDown={(e: any) => { if (e.key === 'Enter') void go(); }} /></Field>
  </Modal>;
}

export function CompaniesPanel() {
  const [list, , loadErr, load] = useLoad<Row[]>('/companies');
  const [adding, setAdding] = React.useState(false); const [pausing, setPausing] = React.useState<Row | null>(null); const [link, setLink] = React.useState('');
  const change = async (r: Row, status: Row['status']) => { try { await api('PATCH', `/companies/${r.id}`, { status }); showSnack(status === 'active' ? `${r.name} can sign in again` : `${r.name} is paused`); } catch (e: any) { showSnack(e.message, 'warning'); } setPausing(null); load(); };
  const again = async (r: Row) => { try { const x = await api('POST', `/companies/${r.id}/invite`, {}); if (x.link) setLink(x.link); else showSnack('Invitation sent again'); } catch (e: any) { showSnack(e.message, 'warning'); } };
  return <div style={{ maxWidth: 760 }}>
    <PageHeader size="md" title="Companies" subtitle="Everyone who uses this QuickHire server. You can’t see inside another company’s workspace." action={<SmallBtn tone="primary" icon="plus" label="Add company" onClick={() => setAdding(true)} style={{ height: 38 }} />} />
    {!list ? <Loading error={loadErr} again={load} /> : <section style={card}>{list.map((r, i) => <div key={r.id} data-company={r.name} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '13px 18px', borderTop: i ? `1px solid ${T.hair}` : 0, flexWrap: 'wrap' }}>
      <div style={{ flex: '1 1 200px', minWidth: 0 }}><div style={{ fontSize: 13.5, fontWeight: 600, overflowWrap: 'anywhere' }}>{r.name || 'No name yet'}{r.home && <span style={{ color: T.faint, fontWeight: 500 }}> (yours)</span>}</div>
        <div style={{ fontSize: 12, color: T.faint, marginTop: 2 }}>{r.joined ? `${r.people} ${r.people === 1 ? 'person' : 'people'}` : 'Waiting for the owner to join'}{r.createdAt ? ` · since ${new Date(r.createdAt).toLocaleDateString()}` : ''}</div></div>
      {r.status === 'suspended' && <span style={{ fontSize: 11.5, fontWeight: 600, borderRadius: 999, padding: '2px 8px', color: '#8A4B00', background: '#FFF1DC' }}>Paused</span>}
      {!r.home && <>{!r.joined && r.status === 'active' && <SmallBtn label="Send invitation again" onClick={() => void again(r)} />}
        {r.status === 'active' ? <SmallBtn tone="danger" label="Pause" onClick={() => setPausing(r)} /> : <SmallBtn label="Resume" onClick={() => void change(r, 'active')} />}</>}
    </div>)}</section>}
    {adding && <AddCompany onClose={() => setAdding(false)} onDone={load} />}
    {link && <Modal title="Send the owner this link" subtitle="Email isn’t connected on the server yet." width={480} onClose={() => setLink('')}><LinkBox link={link} /></Modal>}
    {pausing && <Modal title={`Pause ${pausing.name}?`} subtitle="Everyone there is signed out and can’t sign in until you resume. Nothing is deleted." width={440} onClose={() => setPausing(null)} footer={<><SmallBtn label="Cancel" onClick={() => setPausing(null)} style={{ height: 36 }} /><SmallBtn tone="danger" label="Pause" onClick={() => void change(pausing, 'suspended')} style={{ height: 36 }} /></>} />}
  </div>;
}
