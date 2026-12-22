/* What a recipient opens from their email. Everything they see comes from, and
   is saved on, the server; nothing is kept on their device. */
import React from 'react';
import { AuthCard, Field, Notice, PrimaryButton, Splash, TextButton } from '../shell/authUi';
import { ApiError, api } from '../shell/session';
import { setRemoteLoader } from './blobs';
import { store, svc } from './store';
import { SigningSession } from './signing';
import { downloadBytes, safeFilename } from './pdf';

type Info = { envelope?: any; recipientId?: string; state?: string | null; host?: boolean; needs?: string[]; title?: string; sender?: string; name?: string; phoneEnd?: string };
const TEXT: Record<string, [string, string]> = {
  completed: ['Everyone has signed', 'Your signed copy, with its certificate, is ready to download.'], voided: ['This was cancelled', 'The sender cancelled these documents. Nothing more is needed from you.'], expired: ['This link has expired', 'Ask the sender to send the documents again.'],
  declined: ['Signing was declined', 'These documents are closed. Contact the sender if that was a mistake.'], correcting: ['The sender is making a change', 'You’ll get a new email when the documents are ready again.'], done: ['You’ve already signed', 'You’ll get the finished copy by email when everyone has signed.'], waiting: ['It’s not your turn yet', 'You’ll get an email when it is.'],
};
const words = (e: any) => (e instanceof ApiError ? e.message : 'The server could not be reached. Check your connection and try again.');

export function SignPage({ token }: { token: string }) {
  const key = 'qh_sign_' + token.slice(0, 12);
  const proof = React.useRef<string>(''); const [info, setInfo] = React.useState<Info | null>(null); const [bad, setBad] = React.useState(''); const [over, setOver] = React.useState(false); const [note, setNote] = React.useState('');
  const call = React.useCallback((method: string, path = '', body?: any, extra?: Record<string, string>) => api(method, `/sign/${token}${path}`, body, { headers: { ...(proof.current ? { 'X-Sign-Session': proof.current } : {}), ...(extra || {}) } }), [token]);
  const load = React.useCallback(async () => {
    setBad('');
    try { const r: Info = await call('GET'); if (r.envelope) { r.envelope.audit ||= []; store.envelopes = [r.envelope]; if (r.envelope.sender?.company) store.settings.sender.company = r.envelope.sender.company; } setInfo(r); } catch (e) { setBad(words(e)); }
  }, [call]);

  React.useEffect(() => {
    try { proof.current = sessionStorage.getItem(key) || ''; } catch { /* private mode */ }
    setRemoteLoader(async (id) => call('GET', `/doc/${id}`));
    // every step is saved in order; signing waits for the ones before it
    let chain: Promise<any> = Promise.resolve();
    const step = (action: string, body: any = {}) => { const p = chain.catch(() => {}).then(() => call('POST', '/' + action, body)).then((r) => { if (r.envelope) { store.envelopes = [r.envelope]; svc.touch(); } return r; }); chain = p; return p; };
    const quiet = (p: Promise<any>) => { p.catch((e) => setNote(words(e))); };
    const asked = (p: Promise<any>) => p.then((r) => ({ ok: true, complete: r.envelope?.status === 'completed' }), (e) => ({ ok: false, error: words(e) }));
    Object.assign(svc, {
      openSession: () => quiet(step('open')), consent: (_e: string, rid: string) => { const r = svc.envelope(_e)?.recipients.find((x) => x.id === rid); if (r) r.consentAt = new Date().toISOString(); quiet(step('consent', { disclosure: (svc.envelope(_e) as any)?.disclosure?.sha256 })); },
      saveProgress: (_e: string, _r: string, values: any) => asked(step('save', { values })), finish: (_e: string, _r: string, values: any, signature: any) => asked(step('finish', { values, signature })),
      decline: (_e: string, _r: string, reason: string) => asked(step('decline', { reason })), delegate: (_e: string, _r: string, to: any) => asked(step('delegate', to)),
      addComment: (_e: string, c: any) => quiet(step('comment', { text: c.text })), markDownloaded: () => {},
      attach: async (file: File) => { const r = await call('PUT', '/attachment', file, { 'Content-Type': file.type || 'application/octet-stream' }); return { blobId: r.blobId, name: file.name }; },
      signedPdf: () => call('GET', '/pdf'),
    });
    void load();
  }, [call, key, load]);

  if (bad) return <AuthCard title="This link can’t be opened" sub={bad}><PrimaryButton onClick={() => void load()}>Try again</PrimaryButton></AuthCard>;
  if (!info) return <Splash />;
  if (info.needs) return <Verify info={info} call={call} onNeeds={(needs) => setInfo({ ...info, needs })} onPass={(s) => { proof.current = s; try { sessionStorage.setItem(key, s); } catch { /* private mode */ } void load(); }} />;
  if (over) return <AuthCard title="All done" sub="You can close this page." >{null}</AuthCard>;
  if (info.state) { const [title, sub] = TEXT[info.state] || TEXT.waiting; return <AuthCard title={title} sub={sub}>{info.state === 'completed' && <Download name={info.envelope.title} />}</AuthCard>; }
  return <><SigningSession envId={info.envelope.id} recipientId={info.recipientId!} mode={info.host && info.envelope.recipients.find((r: any) => r.id === info.recipientId)?.action === 'in_person' ? 'inperson' : 'remote'} onClose={() => { setOver(true); window.close(); }} toast={(t) => setNote(t)} />
    {note && <div role="alert" onClick={() => setNote('')} style={{ position: 'fixed', left: 16, right: 16, bottom: 84, zIndex: 400, display: 'flex', justifyContent: 'center' }}><div style={{ maxWidth: 460, padding: '12px 16px', borderRadius: 12, background: '#1D1D1F', color: '#fff', fontSize: 14, lineHeight: 1.4 }}>{note}</div></div>}</>;
}

function Download({ name }: { name: string }) {
  const [busy, setBusy] = React.useState(false); const [err, setErr] = React.useState('');
  return <><Notice text={err} /><PrimaryButton busy={busy} onClick={async () => { setBusy(true); setErr(''); try { downloadBytes(await svc.signedPdf(''), `${safeFilename(name)} (signed).pdf`); } catch (e) { setErr(words(e)); } finally { setBusy(false); } }}>Download signed PDF</PrimaryButton></>;
}

function Verify({ info, call, onNeeds, onPass }: { info: Info; call: (m: string, p?: string, b?: any) => Promise<any>; onNeeds: (n: string[]) => void; onPass: (session: string) => void }) {
  const step = info.needs![0]; const [code, setCode] = React.useState(''); const [err, setErr] = React.useState(''); const [busy, setBusy] = React.useState(false); const [sent, setSent] = React.useState(false);
  const run = async (body: any) => { setBusy(true); setErr(''); try { return await call('POST', '/verify', body); } catch (e) { setErr(words(e)); return null; } finally { setBusy(false); } };
  const text = async () => { if (await run({ sendSms: true })) setSent(true); };
  if (step === 'sms' && !sent) return <AuthCard title="Confirm it’s you" sub={`We’ll text a code to the number ending in ${info.phoneEnd}.`}><Notice text={err} /><PrimaryButton busy={busy} onClick={() => void text()}>Text me a code</PrimaryButton></AuthCard>;
  return <AuthCard title={step === 'sms' ? 'Enter the code we texted' : 'Enter your access code'} sub={step === 'sms' ? `Sent to the number ending in ${info.phoneEnd}. It works for 10 minutes.` : `${info.sender} protected “${info.title}” with a code. They’ll have given it to you separately.`}>
    <form onSubmit={async (e) => { e.preventDefault(); const r = await run({ code }); if (!r) return; setCode(''); if (r.needs) onNeeds(r.needs); else onPass(r.session); }}><Field label="Code" autoFocus autoComplete="one-time-code" inputMode={step === 'sms' ? 'numeric' : undefined} value={code} onChange={setCode} /><Notice text={err} /><PrimaryButton busy={busy} disabled={!code.trim()}>Continue</PrimaryButton></form>
    {step === 'sms' && <TextButton onClick={() => void text()}>Send a new code</TextButton>}
  </AuthCard>;
}
