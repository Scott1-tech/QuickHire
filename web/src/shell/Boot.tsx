/* First thing on the page: decides between the signing page (a recipient's
   personal link), sign-in screens, and the app. The app is imported only once
   the session and the shared data are in place, because its stores read both
   when they load. Without a server the app opens on example data. */
import React from 'react';
import { AuthCard, Field, Notice, PrimaryButton, TextButton, Splash } from './authUi';

const HAS_SERVER = 'qh_server';
const isSetupError = (e: any) => (e?.message && !/fetch|network|load failed/i.test(e.message) ? e.message : 'The server could not be reached. Check your connection and try again.');
async function call(method: string, path: string, body?: any) {
  const res = await fetch('/api' + path, { method, credentials: 'same-origin', headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined });
  const data = (res.headers.get('content-type') || '').includes('json') ? await res.json() : null;
  if (!res.ok || !data) throw Object.assign(new Error(data?.error || data?.detail || 'Something went wrong. Try again.'), { status: res.status, json: !!data });
  return data;
}
const remember = (on?: boolean) => { try { if (on) localStorage.setItem(HAS_SERVER, '1'); return localStorage.getItem(HAS_SERVER) === '1'; } catch { return false; } };

type View = { at: 'loading'; text?: string } | { at: 'app'; App: React.ComponentType } | { at: 'offline' } | { at: 'login' } | { at: 'forgot' }
  | { at: 'setup'; code: boolean } | { at: 'start'; me: any } | { at: 'join'; token: string };

export function Boot() {
  const [view, setView] = React.useState<View>({ at: 'loading' });
  const [company, setCompany] = React.useState('');
  const begun = React.useRef(false);

  const open = React.useCallback(async (me: any) => {
    if (me) {
      (window as any).__QH_SESSION = { user: me.user, team: me.team, company: me.company, email: me.email, sms: me.sms, operator: me.operator };
      const sync = await import('./sync');
      await sync.loadWorkspace();
      sync.startSync();
    }
    const App = (await import('../QuickHire')).default as React.ComponentType;
    if (me) void import('../auto/jobs').then((m) => m.startJobs());
    setView({ at: 'app', App });
  }, []);

  const start = React.useCallback(async () => {
    if (sessionStorage.getItem('qh_signing_out')) { sessionStorage.removeItem('qh_signing_out'); (await import('./slices')).DATA_KEYS.forEach((x) => localStorage.removeItem(x)); }
    setView({ at: 'loading' });
    const path = location.pathname.replace(/^\/app/, '');
    const sign = /^\/sign\/([\w-]+)/.exec(path);
    if (sign) {
      (window as any).__QH_SIGNER = true;
      const { SignPage } = await import('../esign/SignPage');
      setView({ at: 'app', App: () => <SignPage token={sign[1]} /> });
      return;
    }
    const join = /^\/join\/([\w-]+)/.exec(path);
    if (join) { setView({ at: 'join', token: join[1] }); return; }
    let me: any;
    try { me = await call('GET', '/auth/me'); remember(true); }
    catch (e: any) { if (remember() && !(e.status === 404)) { setView({ at: 'offline' }); return; } await open(null); return; }
    setCompany(me.company || '');
    if (me.needsSetup) { if (sessionStorage.getItem('qh_look_around')) await open(null); else setView({ at: 'setup', code: me.setupCode }); return; }
    if (!me.user) { setView({ at: 'login' }); return; }
    try { if (sessionStorage.getItem('qh_first_run')) { setView({ at: 'start', me }); return; } await open(me); }
    catch { setView({ at: 'offline' }); }
  }, [open]);

  React.useEffect(() => { if (!begun.current) { begun.current = true; void start(); } }, [start]);
  const home = () => { history.replaceState(null, '', '/app/'); void start(); };

  switch (view.at) {
    case 'app': return <view.App />;
    case 'loading': return <Splash text={view.text} />;
    case 'offline': return <AuthCard title="QuickHire can’t be reached" sub="Your work on this device is safe and will be sent when the connection is back."><PrimaryButton onClick={() => void start()}>Try again</PrimaryButton></AuthCard>;
    case 'login': return <Login company={company} onDone={start} onForgot={() => setView({ at: 'forgot' })} />;
    case 'forgot': return <Forgot onBack={() => setView({ at: 'login' })} />;
    case 'setup': return <Setup needsCode={view.code} onDone={() => { sessionStorage.setItem('qh_first_run', '1'); void start(); }} onLook={() => { sessionStorage.setItem('qh_look_around', '1'); void start(); }} />;
    case 'start': return <FirstRun me={view.me} onReady={() => { sessionStorage.removeItem('qh_first_run'); location.reload(); }} />;
    case 'join': return <Join token={view.token} onDone={home} />;
  }
}

function useForm(run: () => Promise<void>) {
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState('');
  const submit = async (e?: React.FormEvent) => {
    e?.preventDefault(); if (busy) return;
    setBusy(true); setErr('');
    try { await run(); } catch (x) { setErr(isSetupError(x)); } finally { setBusy(false); }
  };
  return { busy, err, setErr, submit };
}

function Login({ company, onDone, onForgot }: { company: string; onDone: () => void; onForgot: () => void }) {
  const [email, setEmail] = React.useState(''); const [password, setPassword] = React.useState('');
  const f = useForm(async () => { await call('POST', '/auth/login', { email, password }); onDone(); });
  return <AuthCard title="Sign in" sub={company ? `Welcome back to ${company}.` : 'Welcome back.'}>
    <form onSubmit={f.submit}>
      <Field label="Email" type="email" name="email" autoComplete="username" autoFocus value={email} onChange={setEmail} />
      <Field label="Password" type="password" name="password" autoComplete="current-password" value={password} onChange={setPassword} />
      <Notice text={f.err} />
      <PrimaryButton busy={f.busy} disabled={!email || !password}>Sign in</PrimaryButton>
    </form>
    <TextButton onClick={onForgot}>Forgot your password?</TextButton>
  </AuthCard>;
}

function Forgot({ onBack }: { onBack: () => void }) {
  const [email, setEmail] = React.useState(''); const [sent, setSent] = React.useState<null | boolean>(null);
  const f = useForm(async () => { setSent((await call('POST', '/auth/forgot', { email })).email); });
  if (sent != null) return <AuthCard title={sent ? 'Check your email' : 'Ask your manager'} sub={sent ? 'If that address has an account, a link to choose a new password is on its way. It works for one hour.' : 'Email is not connected on this server yet, so a reset link can’t be sent. The person who runs the server can connect email in its settings.'}>
    <PrimaryButton onClick={onBack}>Back to sign in</PrimaryButton></AuthCard>;
  return <AuthCard title="Reset your password" sub="We’ll email you a link to choose a new one.">
    <form onSubmit={f.submit}><Field label="Email" type="email" autoFocus value={email} onChange={setEmail} /><Notice text={f.err} /><PrimaryButton busy={f.busy} disabled={!email}>Send link</PrimaryButton></form>
    <TextButton onClick={onBack}>Back to sign in</TextButton>
  </AuthCard>;
}

const PW_HINT = 'At least 10 characters. A short sentence works well.';
function Setup({ needsCode, onDone, onLook }: { needsCode: boolean; onDone: () => void; onLook: () => void }) {
  const [v, setV] = React.useState({ company: '', name: '', email: '', password: '', adminPassword: '' });
  const set = (k: string) => (x: string) => setV((s) => ({ ...s, [k]: x }));
  const f = useForm(async () => { await call('POST', '/auth/setup', v); onDone(); });
  return <AuthCard title="Set up your workspace" sub="Create the owner account. You can invite your team right after.">
    <form onSubmit={f.submit}>
      <Field label="Company" name="organization" autoComplete="organization" autoFocus value={v.company} onChange={set('company')} placeholder="Your company name" />
      <Field label="Your name" name="name" autoComplete="name" value={v.name} onChange={set('name')} />
      <Field label="Work email" type="email" name="email" autoComplete="username" value={v.email} onChange={set('email')} />
      <Field label="Password" type="password" name="password" autoComplete="new-password" value={v.password} onChange={set('password')} hint={PW_HINT} />
      {needsCode && <Field label="Server admin password" type="password" name="admin" autoComplete="off" value={v.adminPassword} onChange={set('adminPassword')} hint="The ADMIN_PASSWORD set on your server. It proves you run it." />}
      <Notice text={f.err} />
      <PrimaryButton busy={f.busy} disabled={!v.name || !v.email || !v.password || (needsCode && !v.adminPassword)}>Create workspace</PrimaryButton>
    </form>
    <TextButton onClick={onLook}>Look around with example data first</TextButton>
  </AuthCard>;
}

function Join({ token, onDone }: { token: string; onDone: () => void }) {
  const [info, setInfo] = React.useState<any>(null); const [name, setName] = React.useState(''); const [password, setPassword] = React.useState('');
  const [bad, setBad] = React.useState('');
  React.useEffect(() => { call('GET', '/auth/link/' + token).then((i) => { setInfo(i); setName(i.name || ''); }, (e) => setBad(isSetupError(e))); }, [token]);
  const f = useForm(async () => { await call('POST', '/auth/link/' + token, { name, password }); onDone(); });
  if (bad) return <AuthCard title="This link can’t be used" sub={bad}><PrimaryButton onClick={onDone}>Go to sign in</PrimaryButton></AuthCard>;
  if (!info) return <Splash />;
  return <AuthCard title={info.joining ? `Join ${info.company}` : 'Choose a new password'} sub={info.joining ? `You’ll sign in as ${info.email}.` : info.email}>
    <form onSubmit={f.submit}>
      <input type="hidden" name="email" autoComplete="username" value={info.email} readOnly />
      {info.joining && <Field label="Your name" name="name" autoComplete="name" autoFocus value={name} onChange={setName} />}
      <Field label="Password" type="password" name="password" autoComplete="new-password" autoFocus={!info.joining} value={password} onChange={setPassword} hint={PW_HINT} />
      <Notice text={f.err} />
      <PrimaryButton busy={f.busy} disabled={!password || (info.joining && !name)}>{info.joining ? 'Join' : 'Save password'}</PrimaryButton>
    </form>
  </AuthCard>;
}

/** Owner's first visit: choose what the shared workspace starts with. */
function FirstRun({ me, onReady }: { me: any; onReady: () => void }) {
  const hasLocal = React.useMemo(() => { try { return !!localStorage.getItem('qh_recruit_v1') || !!localStorage.getItem('qh_esign_v2'); } catch { return false; } }, []);
  const [busy, setBusy] = React.useState(''); const [err, setErr] = React.useState('');
  const go = async (kind: 'empty' | 'examples' | 'keep') => {
    setBusy(kind); setErr('');
    try {
      (window as any).__QH_SESSION = { user: me.user, team: me.team, company: me.company, operator: me.operator };
      await (await import('./firstRun')).prepareWorkspace(kind);
      onReady();
    } catch (e) { setErr(isSetupError(e)); setBusy(''); }
  };
  const Option = ({ kind, title, text }: any) => <button type="button" className="qh-auth-option" disabled={!!busy} onClick={() => go(kind)} data-start={kind}><b>{title}</b><span>{busy === kind ? 'Preparing…' : text}</span></button>;
  return <AuthCard title={`Welcome, ${String(me.user.name).split(' ')[0]}`} sub="How should your workspace start?">
    <Option kind="empty" title="Start fresh" text="No leads or drivers. The document templates and carriers are ready to use." />
    <Option kind="examples" title="Start with examples" text="Example leads, drivers, tasks and envelopes to learn with." />
    {hasLocal && <Option kind="keep" title="Bring in this browser’s data" text="Share what you already entered here with your team." />}
    <Notice text={err} />
  </AuthCard>;
}
