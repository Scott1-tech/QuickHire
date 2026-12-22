import React from 'react';
import { Hover } from '../lib/dc';
import { T, Icon, Avatar } from '../tasks/lib';
import { CALL_OUTCOMES } from '../comms/store';
import { canDial, clock, formatPhone } from './model';
import { closePhone, endCall, finishCall, isBlocked, leadFor, loadCalls, noteOwnCall, resetPhone, secondsSoFar, setDial, setMyPhone, startCall, usePhone } from './store';

const GREEN = '#1E8E3E', RED = '#D92D20', ORANGE = '#B45309';
const KEYS = [['1', ''], ['2', 'ABC'], ['3', 'DEF'], ['4', 'GHI'], ['5', 'JKL'], ['6', 'MNO'], ['7', 'PQRS'], ['8', 'TUV'], ['9', 'WXYZ'], ['*', ''], ['0', '+'], ['#', '']];
const PHASE: Record<string, string> = { ringing_me: 'Ringing your phone…', ringing_them: 'Calling the driver…', connected: 'Connected', ended: 'Call ended', failed: "Call didn't go through" };
const input: React.CSSProperties = { width: '100%', height: 36, border: `1px solid ${T.border}`, borderRadius: 9, padding: '0 11px', fontSize: 13, fontFamily: 'inherit', boxSizing: 'border-box' };
const wide = (bg: string, off = false): React.CSSProperties => ({ width: '100%', height: 42, border: 'none', borderRadius: 11, background: bg, color: '#fff', fontSize: 14, fontWeight: 650, cursor: off ? 'default' : 'pointer', opacity: off ? 0.45 : 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, fontFamily: 'inherit', textDecoration: 'none' });

/** The phone. Docked on the Calls page, floating everywhere else. */
export default function PhonePanel({ docked }: { docked?: boolean }) {
  const p = usePhone();
  React.useEffect(() => { if (docked && !p.loaded) loadCalls(); }, [docked]);
  if (!docked && !p.open && !p.active) return null;
  const box: React.CSSProperties = docked
    ? { width: 300, flex: 'none', borderLeft: `1px solid ${T.border}`, background: '#fff', overflowY: 'auto' }
    : { position: 'fixed', right: 20, bottom: 20, width: 300, maxHeight: 'calc(100vh - 40px)', overflowY: 'auto', zIndex: 78, background: '#fff', borderRadius: 16, border: `1px solid ${T.border}`, boxShadow: '0 18px 50px rgba(0,0,0,0.22)' };
  return <section aria-label="Phone" style={box}>
    <div style={{ display: 'flex', alignItems: 'center', height: 46, padding: '0 10px 0 16px', borderBottom: `1px solid ${T.hair}` }}>
      <span style={{ flex: 1, fontSize: 14, fontWeight: 650 }}>{p.active ? 'Call' : 'Dial pad'}</span>
      {!docked && !p.active && <Hover as="button" aria-label="Close phone" onClick={closePhone} style={{ width: 30, height: 30, border: 'none', background: 'transparent', borderRadius: 8, cursor: 'pointer', color: T.muted }} hover={{ background: T.hover }}><Icon name="x" size={15} /></Hover>}
    </div>
    <div style={{ padding: 16 }}>{p.active ? <OnCall key={p.active.callId || 'own'} /> : <DialPad />}</div>
  </section>;
}

function DialPad() {
  const p = usePhone();
  const lead = p.dial ? leadFor(p.dial, p.target?.leadId) : null;
  const name = lead?.name || p.target?.name;
  const blocked = !!p.dial && isBlocked(p.dial); const ready = canDial(p.dial) && !blocked;
  return <form onSubmit={(e) => { e.preventDefault(); if (p.connected) startCall(); }}>
    <input aria-label="Number to call" value={p.dial} onChange={(e) => setDial(e.target.value.replace(/[^\d+*#() .-]/g, ''))} onBlur={() => canDial(p.dial) && setDial(formatPhone(p.dial))} placeholder="Enter a number" inputMode="tel" autoComplete="off"
      style={{ width: '100%', height: 44, border: 'none', borderBottom: `1px solid ${T.border}`, textAlign: 'center', fontSize: 21, fontWeight: 600, fontFamily: 'inherit', boxSizing: 'border-box', background: 'transparent' }} />
    <div style={{ height: 22, marginTop: 5, textAlign: 'center', fontSize: 12.5, color: T.muted }}>{name}</div>
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8, justifyItems: 'center', margin: '4px 0 14px' }}>
      {KEYS.map(([k, sub]) => <Hover key={k} as="button" type="button" aria-label={k} onClick={() => setDial(p.dial + k)} style={{ width: 58, height: 50, borderRadius: 14, border: 'none', background: '#F2F2F7', cursor: 'pointer', fontFamily: 'inherit', color: T.text }} hover={{ background: '#E5E5EA' }}>
        <div style={{ fontSize: 19, fontWeight: 600, lineHeight: 1.1 }}>{k}</div><div style={{ fontSize: 9, fontWeight: 600, color: T.muted, height: 10 }}>{sub}</div></Hover>)}
    </div>
    {blocked && <Note color={RED}>This driver is marked Do-Not-Contact, so calling is off.</Note>}
    {p.error && !blocked && <Note color={RED}>{p.error}</Note>}
    {p.connected ? <>
      <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: T.muted, marginBottom: 12 }}>Your phone
        <input value={p.myPhone} onChange={(e) => setMyPhone(e.target.value)} placeholder="(555) 000-0000" inputMode="tel" style={{ ...input, marginTop: 5 }} />
        <span style={{ display: 'block', fontWeight: 400, marginTop: 5, lineHeight: 1.4 }}>RingCentral rings this phone first. Answer it and you're connected to the driver.</span></label>
      <button type="submit" disabled={!ready || p.starting} style={wide(GREEN, !ready || p.starting)}><Icon name="phone" size={16} />{p.starting ? 'Starting…' : 'Call'}</button>
    </> : p.loaded && <>
      {ready ? <a href={`tel:${p.dial.replace(/[^\d+]/g, '')}`} onClick={noteOwnCall} style={wide(GREEN)}><Icon name="phone" size={16} />Call from my phone</a>
        : <button type="button" disabled style={wide(GREEN, true)}><Icon name="phone" size={16} />Call from my phone</button>}
      <p style={{ fontSize: 12, color: T.muted, lineHeight: 1.45, margin: '10px 0 0' }}>{p.setup ? "RingCentral isn't connected, so this opens your own phone app. You can still save notes." : "Calling through RingCentral isn't available right now. This opens your own phone app."}</p>
    </>}
  </form>;
}

function OnCall() {
  const p = usePhone(); const a = p.active!;
  const [, tick] = React.useReducer((x: number) => x + 1, 0);
  const [outcome, setOutcome] = React.useState(''); const [notes, setNotes] = React.useState(''); const [state, setState] = React.useState('');
  React.useEffect(() => { const t = setInterval(tick, 1000); return () => clearInterval(t); }, []);
  const over = a.phase === 'ended' || a.phase === 'failed'; const secs = secondsSoFar(a);
  const color = a.phase === 'connected' ? GREEN : a.phase === 'failed' ? RED : over ? T.muted : ORANGE;
  const save = async () => { setState('saving'); if (!await finishCall(outcome, CALL_OUTCOMES.find((o) => o.key === outcome)!.label, notes.trim())) setState('error'); };
  return <div>
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', marginBottom: 14 }}>
      <Avatar name={a.name || '#'} size={56} />
      <div style={{ fontSize: 16, fontWeight: 650, marginTop: 9 }}>{a.name || formatPhone(a.number)}</div>
      {a.name && <div style={{ fontSize: 12.5, color: T.muted, marginTop: 2 }}>{formatPhone(a.number)}</div>}
      <div role="status" style={{ fontSize: 13, fontWeight: 600, color, marginTop: 7 }}>{a.byHand ? 'Calling from your phone' : PHASE[a.phase]}{!a.byHand && secs > 0 ? ` · ${clock(secs)}` : ''}</div>
      {a.message && <div style={{ fontSize: 12.5, color: T.muted, marginTop: 4, lineHeight: 1.4 }}>{a.message}</div>}
    </div>
    {!over && <button onClick={endCall} style={{ ...wide(RED), marginBottom: 14 }}><Icon name="phoneMissed" size={16} />{a.phase === 'connected' ? 'Finish call' : 'Cancel call'}</button>}
    <textarea aria-label="Call notes" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Notes about this call" style={{ ...input, height: 74, padding: '9px 11px', resize: 'vertical' }} />
    {over && <>
      <div style={{ fontSize: 12, fontWeight: 600, color: T.muted, margin: '12px 0 7px' }}>How did it go?</div>
      <Outcomes value={outcome} onChange={setOutcome} />
      {state === 'error' && <div style={{ marginTop: 10 }}><Note color={RED}>That didn't save. Your notes are still here, so try again.</Note></div>}
      <button onClick={save} disabled={!outcome || state === 'saving'} style={{ ...wide(T.primary, !outcome || state === 'saving'), marginTop: 12 }}>{state === 'saving' ? 'Saving…' : 'Save call'}</button>
      <button onClick={resetPhone} style={{ width: '100%', height: 34, marginTop: 6, border: 'none', background: 'transparent', color: T.muted, fontSize: 12.5, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}>Close without saving</button>
    </>}
  </div>;
}

export function Outcomes({ value, onChange }: { value: string; onChange: (k: string) => void }) {
  return <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>{CALL_OUTCOMES.map((o) => {
    const on = value === o.key;
    return <button key={o.key} type="button" aria-pressed={on} onClick={() => onChange(o.key)} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, height: 30, padding: '0 10px', borderRadius: 8, border: `1px solid ${on ? T.primary : T.border}`, background: on ? 'rgba(0,122,255,0.09)' : '#fff', color: on ? '#0058B0' : T.text, fontSize: 12, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}><Icon name={o.icon} size={13} />{o.label}</button>;
  })}</div>;
}
const Note = ({ color, children }: any) => <div role="alert" style={{ fontSize: 12.5, color, background: `${color}12`, borderRadius: 9, padding: '8px 11px', marginBottom: 12, lineHeight: 1.4 }}>{children}</div>;
