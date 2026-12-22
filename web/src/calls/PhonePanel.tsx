import React from 'react';
import { Hover } from '../lib/dc';
import { T, Icon, Avatar } from '../tasks/lib';
import { CALL_OUTCOMES } from '../comms/store';
import { fmtAgo } from '../recruit/store';
import { canDial, canTransfer, clock, formatPhone, SCREENING } from './model';
import * as ph from './store';

const { usePhone } = ph;
const GREEN = '#1E8E3E', RED = '#D92D20', ORANGE = '#B45309';
const KEYS = [['1', ''], ['2', 'ABC'], ['3', 'DEF'], ['4', 'GHI'], ['5', 'JKL'], ['6', 'MNO'], ['7', 'PQRS'], ['8', 'TUV'], ['9', 'WXYZ'], ['*', ''], ['0', '+'], ['#', '']];
const PHASE: Record<string, string> = { ringing_me: 'Ringing your phone…', ringing_them: 'Calling…', connected: 'Connected', ended: 'Call ended', failed: "Call didn't go through" };
const input: React.CSSProperties = { width: '100%', height: 36, border: `1px solid ${T.border}`, borderRadius: 9, padding: '0 11px', fontSize: 13, fontFamily: 'inherit', boxSizing: 'border-box' };
const wide = (bg: string, off = false): React.CSSProperties => ({ width: '100%', height: 42, border: 'none', borderRadius: 11, background: bg, color: '#fff', fontSize: 14, fontWeight: 650, cursor: off ? 'default' : 'pointer', opacity: off ? 0.45 : 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, fontFamily: 'inherit', textDecoration: 'none' });
const plain: React.CSSProperties = { height: 32, padding: '0 11px', border: `1px solid ${T.border}`, borderRadius: 9, background: '#fff', color: T.text, fontSize: 12.5, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' };
const chip = (on: boolean): React.CSSProperties => ({ height: 28, padding: '0 9px', borderRadius: 8, border: `1px solid ${on ? T.primary : T.border}`, background: on ? 'rgba(0,122,255,0.09)' : '#fff', color: on ? '#0058B0' : T.text, fontSize: 12, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' });
const Label = ({ children }: any) => <div style={{ fontSize: 12, fontWeight: 600, color: T.muted, margin: '12px 0 6px' }}>{children}</div>;

/** The phone. Docked on the Calls page, floating everywhere else. */
export default function PhonePanel({ docked }: { docked?: boolean }) {
  const p = usePhone(); const a = p.active;
  React.useEffect(() => { if (!p.loaded) ph.loadCalls(); }, []);
  if (!docked && !p.open && !a) return null;
  const box: React.CSSProperties = docked
    ? { width: 300, flex: 'none', borderLeft: `1px solid ${T.border}`, background: '#fff', overflowY: 'auto' }
    : { position: 'fixed', right: 20, bottom: 20, width: 300, maxHeight: 'calc(100vh - 40px)', overflowY: 'auto', zIndex: 78, background: '#fff', borderRadius: 16, border: `1px solid ${T.border}`, boxShadow: '0 18px 50px rgba(0,0,0,0.22)' };
  return <section aria-label="Phone" style={box}>
    <div style={{ display: 'flex', alignItems: 'center', height: 46, padding: '0 10px 0 16px', borderBottom: `1px solid ${T.hair}` }}>
      <span style={{ flex: 1, fontSize: 14, fontWeight: 650 }}>{a ? (a.direction === 'inbound' ? 'Incoming call' : 'Call') : p.queueOn ? 'Call list' : 'Dial pad'}</span>
      {!docked && !a && <Hover as="button" aria-label="Close phone" onClick={ph.closePhone} style={{ width: 30, height: 30, border: 'none', background: 'transparent', borderRadius: 8, cursor: 'pointer', color: T.muted }} hover={{ background: T.hover }}><Icon name="x" size={15} /></Hover>}
    </div>
    {p.others.map((o) => <div key={o.key} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 16px', background: '#FFF6E5', borderBottom: `1px solid ${T.hair}`, fontSize: 12.5 }}>
      <span style={{ flex: 1, minWidth: 0 }}><b>{o.name || formatPhone(o.number)}</b> · {ph.isLive(o) ? 'on hold' : 'needs notes'}</span><button onClick={() => ph.switchTo(o.key)} style={plain}>Switch</button></div>)}
    <div style={{ padding: 16 }}>{a ? <OnCall key={a.key} a={a} /> : <DialPad />}</div>
  </section>;
}

function DialPad() {
  const p = usePhone(); const browser = p.mode === 'browser';
  const lead = p.dial ? ph.leadFor(p.dial, p.target?.leadId) : null; const name = lead?.name || p.target?.name;
  const blocked = !!p.dial && ph.isBlocked(p.dial); const parked = browser && /^\*\d{3,5}$/.test(p.dial.trim());
  const ready = (canDial(p.dial) || parked) && !blocked; const off = !ready || p.starting || (browser && p.line.status !== 'ready');
  return <form onSubmit={(e) => { e.preventDefault(); if (p.connected && !off) ph.startCall(); }}>
    <input aria-label="Number to call" value={p.dial} onChange={(e) => ph.setDial(e.target.value.replace(/[^\d+*#() .-]/g, ''))} onBlur={() => canDial(p.dial) && ph.setDial(formatPhone(p.dial))} placeholder="Enter a number" inputMode="tel" autoComplete="off"
      style={{ width: '100%', height: 44, border: 'none', borderBottom: `1px solid ${T.border}`, textAlign: 'center', fontSize: 21, fontWeight: 600, fontFamily: 'inherit', boxSizing: 'border-box', background: 'transparent' }} />
    <div style={{ minHeight: 22, marginTop: 5, textAlign: 'center', fontSize: 12.5, color: T.muted }}>{name}</div>
    {p.queueOn ? <><LeadCard lead={lead} /><div style={{ display: 'flex', gap: 8, margin: '12px 0' }}><button type="button" onClick={ph.skipLead} style={{ ...plain, flex: 1 }}>Skip</button><button type="button" onClick={ph.stopQueue} style={{ ...plain, flex: 1 }}>Stop list</button></div></>
      : <Keys press={(k) => ph.setDial(p.dial + k)} />}
    {blocked && <Note color={RED}>This driver is marked Do-Not-Contact, so calling is off.</Note>}
    {p.error && !blocked && <Note color={RED}>{p.error}</Note>}
    {p.connected ? <>
      <div role="group" aria-label="Talk on" style={{ display: 'flex', gap: 2, padding: 3, background: '#F2F2F7', borderRadius: 10, marginBottom: 10 }}>{([['browser', 'This computer'], ['phone', 'My phone']] as const).map(([k, l]) => <button key={k} type="button" aria-pressed={p.mode === k} onClick={() => ph.setMode(k)} style={{ flex: 1, height: 28, border: 'none', borderRadius: 8, fontSize: 12.5, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer', background: p.mode === k ? '#fff' : 'transparent', color: p.mode === k ? T.text : T.muted, boxShadow: p.mode === k ? '0 1px 2px rgba(0,0,0,0.12)' : 'none' }}>{l}</button>)}</div>
      {browser ? <div role="status" style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 12, color: T.muted, marginBottom: 12, lineHeight: 1.4 }}>
        <span style={{ width: 8, height: 8, flex: 'none', borderRadius: 9, background: p.line.status === 'ready' ? GREEN : p.line.status === 'error' ? RED : '#E0A100' }} />
        <span style={{ flex: 1 }}>{p.line.status === 'ready' ? 'Ready to make and receive calls' : p.line.message || 'Connecting…'}</span>{p.line.status === 'error' && <button type="button" onClick={ph.retryLine} style={plain}>Try again</button>}</div>
        : <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: T.muted, marginBottom: 12 }}>Your phone
          <input value={p.myPhone} onChange={(e) => ph.setMyPhone(e.target.value)} placeholder="(555) 000-0000" inputMode="tel" style={{ ...input, marginTop: 5 }} />
          <span style={{ display: 'block', fontWeight: 400, marginTop: 5, lineHeight: 1.4 }}>RingCentral rings this phone first. Answer it and you're connected to the driver.</span></label>}
      <button type="submit" disabled={off} style={wide(GREEN, off)}><Icon name="phone" size={16} />{p.starting ? 'Starting…' : 'Call'}</button>
    </> : p.loaded && <>
      {ready ? <a href={`tel:${p.dial.replace(/[^\d+]/g, '')}`} onClick={ph.noteOwnCall} style={wide(GREEN)}><Icon name="phone" size={16} />Call from my phone</a>
        : <button type="button" disabled style={wide(GREEN, true)}><Icon name="phone" size={16} />Call from my phone</button>}
      <p style={{ fontSize: 12, color: T.muted, lineHeight: 1.45, margin: '10px 0 0' }}>{p.setup ? "RingCentral isn't connected, so this opens your own phone app. You can still save notes." : "Calling through RingCentral isn't available right now. This opens your own phone app."}</p>
    </>}
  </form>;
}

function Keys({ press }: { press: (k: string) => void }) {
  return <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8, justifyItems: 'center', margin: '4px 0 14px' }}>
    {KEYS.map(([k, sub]) => <Hover key={k} as="button" type="button" aria-label={k} onClick={() => press(k)} style={{ width: 58, height: 50, borderRadius: 14, border: 'none', background: '#F2F2F7', cursor: 'pointer', fontFamily: 'inherit', color: T.text }} hover={{ background: '#E5E5EA' }}>
      <div style={{ fontSize: 19, fontWeight: 600, lineHeight: 1.1 }}>{k}</div><div style={{ fontSize: 9, fontWeight: 600, color: T.muted, height: 10 }}>{sub}</div></Hover>)}
  </div>;
}

/** What you'd want to know about the driver before and while you talk. */
function LeadCard({ lead }: { lead: any }) {
  if (!lead) return null;
  const facts = [lead.licenseType, lead.experienceYears != null && `${lead.experienceYears} yrs experience`, lead.location].filter(Boolean).join(' · ');
  const last = (lead.activities || []).find((x: any) => x.type === 'comm' || x.type === 'note');
  return <div style={{ background: '#F7F7FA', borderRadius: 11, padding: '10px 12px', fontSize: 12.5, lineHeight: 1.5 }}>
    <div style={{ fontWeight: 650 }}>{lead.stageName}</div>{facts && <div>{facts}</div>}
    {lead.nextAction?.title && lead.nextAction.status !== 'done' && <div style={{ color: T.muted }}>Next: {lead.nextAction.title}</div>}
    {last && <div style={{ color: T.muted }}>Last: {last.title}{last.at ? `, ${fmtAgo(last.at)}` : ''}</div>}
  </div>;
}

function Tool({ icon, label, on, onClick, busy }: { icon: string; label: string; on?: boolean; busy?: boolean; onClick: () => void }) {
  return <button type="button" aria-pressed={on} disabled={busy} onClick={onClick} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, padding: '9px 0 7px', borderRadius: 12, border: 'none', background: on ? '#1D1D1F' : '#F2F2F7', color: on ? '#fff' : T.text, fontSize: 11, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', opacity: busy ? 0.5 : 1 }}><Icon name={icon} size={16} />{label}</button>;
}

function OnCall({ a }: { a: ph.Active }) {
  const [, tick] = React.useReducer((x: number) => x + 1, 0);
  const [pane, setPane] = React.useState<'' | 'keys' | 'transfer'>(''); const [to, setTo] = React.useState(''); const [state, setState] = React.useState('');
  React.useEffect(() => { const t = setInterval(tick, 1000); return () => clearInterval(t); }, []);
  const live = ph.isLive(a); const secs = ph.secondsSoFar(a); const tools = live && a.kind === 'browser' && a.phase === 'connected'; const lead = ph.leadFor(a.number, a.leadId);
  const color = a.held ? ORANGE : a.phase === 'connected' ? GREEN : a.phase === 'failed' ? RED : live ? ORANGE : T.muted;
  // RingCentral reports outgoing browser calls as answered at once, so don't claim the driver picked up.
  const status = a.kind === 'own' ? 'Calling from your phone' : a.consult ? `Talking to ${a.consult.name}` : live && a.held ? 'On hold' : a.phase === 'connected' && a.kind === 'browser' && a.direction === 'outbound' ? 'On the line' : PHASE[a.phase];
  const flip = (p: 'keys' | 'transfer') => setPane(pane === p ? '' : p);
  const save = async () => { setState('saving'); if (!await ph.finishCall(CALL_OUTCOMES.find((o) => o.key === a.outcome)!.label)) setState('error'); };
  return <div>
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', marginBottom: 12 }}>
      <Avatar name={a.name || '#'} size={52} />
      <div style={{ fontSize: 16, fontWeight: 650, marginTop: 8 }}>{a.name || formatPhone(a.number) || 'Unknown caller'}</div>
      {a.name && <div style={{ fontSize: 12.5, color: T.muted, marginTop: 2 }}>{formatPhone(a.number)}</div>}
      <div role="status" style={{ fontSize: 13, fontWeight: 600, color, marginTop: 6 }}>{status}{a.kind !== 'own' && secs > 0 ? ` · ${clock(secs)}` : ''}</div>
      {a.recording && live && <div style={{ fontSize: 12, fontWeight: 600, color: RED, marginTop: 3 }}>● Recording</div>}
      {a.message && <div style={{ fontSize: 12.5, color: T.muted, marginTop: 4, lineHeight: 1.4 }}>{a.message}</div>}
    </div>
    {a.consult ? <div style={{ display: 'grid', gap: 8, marginBottom: 12 }}><button onClick={() => ph.finishTransfer(a)} disabled={!!a.busy} style={wide(GREEN, !!a.busy)}>Complete transfer</button><button onClick={() => ph.cancelTransfer(a)} disabled={!!a.busy} style={{ ...plain, height: 36 }}>Go back to the driver</button></div>
      : tools && <><div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 7, marginBottom: 10 }}>
        <Tool icon="mic" label={a.muted ? 'Unmute' : 'Mute'} on={a.muted} busy={!!a.busy || a.held} onClick={() => ph.toggleMute(a)} />
        <Tool icon="clock" label={a.held ? 'Resume' : 'Hold'} on={a.held} busy={!!a.busy} onClick={() => ph.toggleHold(a)} />
        <Tool icon="layout" label="Keypad" on={pane === 'keys'} onClick={() => flip('keys')} />
        <Tool icon="target" label={a.recording ? 'Stop rec.' : 'Record'} on={a.recording} busy={!!a.busy || a.held} onClick={() => ph.toggleRecording(a)} />
        <Tool icon="arrowRight" label="Transfer" on={pane === 'transfer'} busy={!!a.busy} onClick={() => flip('transfer')} />
        <Tool icon="mapPin" label="Park" busy={!!a.busy} onClick={() => ph.parkCall(a)} /></div>
        {pane === 'keys' && <Keys press={(k) => ph.sendKey(a, k)} />}
        {pane === 'transfer' && <div style={{ marginBottom: 10 }}><input aria-label="Transfer to" autoFocus value={to} onChange={(e) => setTo(e.target.value)} placeholder="Number or extension" style={input} />
          <div style={{ display: 'flex', gap: 7, marginTop: 7 }}><button disabled={!canTransfer(to) || !!a.busy} onClick={() => ph.transferNow(a, to)} style={{ ...plain, flex: 1, opacity: canTransfer(to) ? 1 : 0.5 }}>Transfer now</button><button disabled={!canTransfer(to) || !!a.busy} onClick={() => ph.askFirst(a, to)} style={{ ...plain, flex: 1, opacity: canTransfer(to) ? 1 : 0.5 }}>Ask first</button></div></div>}</>}
    {live && !a.consult && <button onClick={ph.endCall} style={{ ...wide(RED), marginBottom: 12 }}><Icon name="phoneMissed" size={16} />{a.phase === 'connected' ? (a.kind === 'browser' ? 'Hang up' : 'Finish call') : 'Cancel call'}</button>}
    <LeadCard lead={lead} />
    <details style={{ marginTop: 10 }} open={Object.keys(a.answers).length > 0 || undefined}><summary style={{ fontSize: 12.5, fontWeight: 600, cursor: 'pointer' }}>Screening questions</summary>
      {SCREENING.map((q) => <div key={q.key} role="group" aria-label={q.label}><Label>{q.label}</Label><div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>{q.options.map((o) => { const on = a.answers[q.key] === o; return <button key={o} type="button" aria-pressed={on} onClick={() => { const { [q.key]: _, ...rest } = a.answers; ph.editCall(a, { answers: on ? rest : { ...rest, [q.key]: o } }); }} style={chip(on)}>{o}</button>; })}</div></div>)}</details>
    <textarea aria-label="Call notes" value={a.notes} onChange={(e) => ph.editCall(a, { notes: e.target.value })} placeholder="Notes about this call" style={{ ...input, height: 70, padding: '9px 11px', resize: 'vertical', marginTop: 10 }} />
    {!live && <>
      <Label>How did it go?</Label><Outcomes value={a.outcome} onChange={(outcome) => ph.editCall(a, { outcome })} />
      {lead && <><Label>Follow up</Label><div role="group" aria-label="Follow up" style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>{ph.FOLLOW_UPS.map(([k, l]) => <button key={k} type="button" aria-pressed={a.followUp === k} onClick={() => ph.editCall(a, { followUp: k })} style={chip(a.followUp === k)}>{l}</button>)}</div></>}
      {state === 'error' && <div style={{ marginTop: 10 }}><Note color={RED}>That didn't save. Your notes are still here, so try again.</Note></div>}
      <button onClick={save} disabled={!a.outcome || state === 'saving'} style={{ ...wide(T.primary, !a.outcome || state === 'saving'), marginTop: 14 }}>{state === 'saving' ? 'Saving…' : 'Save call'}</button>
      <button onClick={ph.resetPhone} style={{ width: '100%', height: 34, marginTop: 6, border: 'none', background: 'transparent', color: T.muted, fontSize: 12.5, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}>Close without saving</button>
    </>}
  </div>;
}

const REPLIES = ["I'll call you back in a few minutes.", "I'm on another call. I'll call you back today.", 'Please send me a text message.'];
/** Shows over any page while someone is calling. */
export function IncomingCalls() {
  const p = usePhone(); if (!p.incoming.length) return null;
  return <div style={{ position: 'fixed', top: 16, left: '50%', transform: 'translateX(-50%)', zIndex: 95, display: 'grid', gap: 10, width: 380, maxWidth: 'calc(100vw - 32px)' }}>{p.incoming.map((i) => { const lead = ph.leadFor(i.number, i.leadId); return <section key={i.key} role="alertdialog" aria-label={`Incoming call from ${i.name || formatPhone(i.number)}`} style={{ background: '#1D1D1F', color: '#fff', borderRadius: 18, padding: 16, boxShadow: '0 20px 60px rgba(0,0,0,0.4)' }}>
    <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}><Avatar name={i.name || '#'} size={44} /><div style={{ flex: 1, minWidth: 0 }}><div style={{ fontSize: 12, color: '#C7C7CC' }}>Incoming call</div><div style={{ fontSize: 16, fontWeight: 650 }}>{i.name || formatPhone(i.number) || 'Unknown caller'}</div><div style={{ fontSize: 12.5, color: '#C7C7CC' }}>{[i.name && formatPhone(i.number), lead?.stageName].filter(Boolean).join(' · ')}</div></div></div>
    {i.replying ? <div style={{ display: 'grid', gap: 6, marginTop: 12 }}>{REPLIES.map((r) => <button key={r} onClick={() => ph.replyWith(i, r)} style={{ ...plain, height: 'auto', padding: '8px 11px', textAlign: 'left' }}>{r}</button>)}</div>
      : <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 14 }}><button onClick={() => ph.answer(i)} style={wide(GREEN)}>{p.active && ph.isLive(p.active) ? 'Hold and answer' : 'Answer'}</button><button onClick={() => ph.decline(i)} style={wide(RED)}>Decline</button><button onClick={() => ph.toVoicemail(i)} style={{ ...plain, height: 36 }}>Send to voicemail</button><button onClick={() => ph.startReply(i)} style={{ ...plain, height: 36 }}>Reply with message</button></div>}
  </section>; })}</div>;
}

export function Outcomes({ value, onChange }: { value: string; onChange: (k: string) => void }) {
  return <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>{CALL_OUTCOMES.map((o) => {
    const on = value === o.key;
    return <button key={o.key} type="button" aria-pressed={on} onClick={() => onChange(o.key)} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, height: 30, padding: '0 10px', borderRadius: 8, border: `1px solid ${on ? T.primary : T.border}`, background: on ? 'rgba(0,122,255,0.09)' : '#fff', color: on ? '#0058B0' : T.text, fontSize: 12, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}><Icon name={o.icon} size={13} />{o.label}</button>;
  })}</div>;
}
const Note = ({ color, children }: any) => <div role="alert" style={{ fontSize: 12.5, color, background: `${color}12`, borderRadius: 9, padding: '8px 11px', marginBottom: 12, lineHeight: 1.4 }}>{children}</div>;
