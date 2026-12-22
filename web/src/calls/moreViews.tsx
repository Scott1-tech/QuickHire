import React from 'react';
import { Hover } from '../lib/dc';
import { T, Icon, Avatar } from '../tasks/lib';
import { dueLabel } from '../recruit/store';
import { canDial, dayLabel, digits, formatPhone, sameNumber, threads } from './model';
import { isBlocked, leadFor, markTextsRead, nameFor, openPhone, queue, sendText, startQueue, stopQueue, usePhone } from './store';

const RED = '#D92D20', GREEN = '#1E8E3E';
const button = (bg: string, off = false): React.CSSProperties => ({ height: 36, padding: '0 15px', border: 'none', borderRadius: 10, background: bg, color: '#fff', fontSize: 13, fontWeight: 650, cursor: off ? 'default' : 'pointer', opacity: off ? 0.45 : 1, fontFamily: 'inherit', flex: 'none' });

/* ── Texts ── */
export function Texts({ wide, chat, setChat }: { wide: boolean; chat: string; setChat: (n: string) => void }) {
  const p = usePhone(); const [to, setTo] = React.useState('');
  const list = threads(p.texts); const open = list.find((t) => sameNumber(t.number, chat));
  const ids = (open?.texts || []).filter((t) => t.unread).map((t) => t.id);
  React.useEffect(() => { markTextsRead(ids); }, [ids.join()]);
  return <>
    <div style={{ width: wide ? 310 : 236, flex: 'none', borderRight: `1px solid ${T.border}`, background: '#fff', display: 'flex', flexDirection: 'column' }}>
      <form onSubmit={(e) => { e.preventDefault(); if (canDial(to)) { setChat(to); setTo(''); } }} style={{ padding: 12, display: 'flex', gap: 7 }}>
        <input aria-label="New message to" value={to} onChange={(e) => setTo(e.target.value)} placeholder="New message: number" style={{ flex: 1, minWidth: 0, height: 34, border: 'none', borderRadius: 10, background: '#F2F2F7', padding: '0 11px', fontSize: 13, fontFamily: 'inherit' }} /><button disabled={!canDial(to)} style={{ ...button(T.primary, !canDial(to)), height: 34, padding: '0 11px' }}>Start</button></form>
      <div style={{ flex: 1, overflowY: 'auto' }}>
        {!list.length && <p style={{ padding: '26px 22px', textAlign: 'center', fontSize: 13, color: T.muted, lineHeight: 1.5 }}>{p.setup ? 'Texts appear here once RingCentral is connected.' : p.textsLoaded ? 'No texts in the last 30 days.' : 'Loading texts…'}</p>}
        {list.map((t) => { const name = nameFor(t); const on = open?.id === t.id; return <Hover key={t.id} as="button" aria-pressed={on} onClick={() => setChat(t.number)} style={{ display: 'flex', alignItems: 'center', gap: 11, width: '100%', padding: '9px 14px 9px 16px', border: 'none', textAlign: 'left', cursor: 'pointer', background: on ? 'rgba(0,122,255,0.08)' : 'transparent', fontFamily: 'inherit' }} hover={{ background: on ? 'rgba(0,122,255,0.08)' : T.hover }}>
          <Avatar name={name || '#'} size={34} /><span style={{ flex: 1, minWidth: 0 }}><span style={{ display: 'block', fontSize: 13.5, fontWeight: t.unread ? 700 : 600 }}>{name || formatPhone(t.number)}</span><span style={{ display: 'block', fontSize: 12, color: T.muted, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', fontWeight: t.unread ? 600 : 400 }}>{t.last.direction === 'outbound' ? 'You: ' : ''}{t.last.text}</span></span>
          {t.unread > 0 && <span aria-label={`${t.unread} new`} style={{ width: 9, height: 9, borderRadius: 9, background: T.primary }} />}</Hover>; })}
      </div></div>
    <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>{chat ? <Chat key={digits(chat)} number={chat} texts={open?.texts || []} name={nameFor(open || { number: chat })} /> : <p style={{ marginTop: 90, textAlign: 'center', fontSize: 13.5, color: T.muted }}>Choose a conversation or start a new one.</p>}</div>
  </>;
}

function Chat({ number, texts, name }: { number: string; texts: ReturnType<typeof threads>[number]['texts']; name: string }) {
  const p = usePhone(); const [body, setBody] = React.useState(''); const [error, setError] = React.useState(''); const [busy, setBusy] = React.useState(false); const end = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [texts.length]);
  const blocked = isBlocked(number); const off = !body.trim() || busy || blocked || !p.connected;
  const send = async () => { if (off) return; setBusy(true); const problem = await sendText(number, body.trim()); setBusy(false); setError(problem); if (!problem) setBody(''); };
  return <>
    <div style={{ display: 'flex', alignItems: 'center', gap: 11, padding: '12px 18px', background: '#fff', borderBottom: `1px solid ${T.border}` }}><Avatar name={name || '#'} size={34} /><div style={{ flex: 1, minWidth: 0 }}><h2 style={{ margin: 0, fontSize: 15, fontWeight: 650 }}>{name || formatPhone(number)}</h2>{name && <div style={{ fontSize: 12, color: T.muted }}>{formatPhone(number)}</div>}</div>
      <button disabled={blocked || !!p.active} onClick={() => openPhone({ number: formatPhone(number), name, leadId: leadFor(number)?.id })} style={button(GREEN, blocked || !!p.active)}>Call</button></div>
    <div style={{ flex: 1, overflowY: 'auto', padding: 18, display: 'flex', flexDirection: 'column', gap: 6 }}>
      {texts.map((t, i) => { const out = t.direction === 'outbound'; const day = dayLabel(t.at); const newDay = !i || dayLabel(texts[i - 1].at) !== day; return <React.Fragment key={t.id}>{newDay && <div style={{ alignSelf: 'center', fontSize: 11.5, color: T.muted, margin: '8px 0 4px' }}>{day}</div>}
        <div style={{ alignSelf: out ? 'flex-end' : 'flex-start', maxWidth: '76%', padding: '8px 12px', borderRadius: 15, background: out ? '#0066CC' : '#fff', color: out ? '#fff' : T.text, border: out ? 'none' : `1px solid ${T.border}`, fontSize: 13.5, lineHeight: 1.45, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{t.text}</div>
        <div style={{ alignSelf: out ? 'flex-end' : 'flex-start', fontSize: 11, color: t.failed ? RED : T.muted }}>{new Date(t.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}{t.failed ? ' · Not delivered' : ''}</div></React.Fragment>; })}<div ref={end} /></div>
    <div style={{ padding: '10px 14px 14px', background: '#fff', borderTop: `1px solid ${T.border}` }}>
      {(blocked || error || p.textError) && <div role="alert" style={{ fontSize: 12.5, color: RED, marginBottom: 8 }}>{blocked ? 'This driver is marked Do-Not-Contact, so texting is off.' : error || p.textError}</div>}
      <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}><textarea aria-label="Message" value={body} maxLength={1000} disabled={blocked || !p.connected} onChange={(e) => { setBody(e.target.value); setError(''); }} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }} placeholder={p.connected ? 'Write a message' : "RingCentral isn't connected"} style={{ flex: 1, minHeight: 38, height: 38, maxHeight: 140, resize: 'vertical', border: `1px solid ${T.border}`, borderRadius: 12, padding: '9px 12px', fontSize: 13.5, fontFamily: 'inherit', boxSizing: 'border-box' }} /><button disabled={off} onClick={send} style={button(T.primary, off)}>{busy ? 'Sending…' : 'Send'}</button></div></div>
  </>;
}

/* ── Call list ── */
export function CallList() {
  const p = usePhone(); const list = queue();
  return <div style={{ flex: 1, minWidth: 0, overflowY: 'auto', padding: 22 }}><div style={{ maxWidth: 720, margin: '0 auto' }}>
    <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 14 }}><div style={{ flex: 1 }}><h2 style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>{list.length} {list.length === 1 ? 'lead' : 'leads'} to call</h2><p style={{ margin: '4px 0 0', fontSize: 13, color: T.muted, lineHeight: 1.45 }}>Soonest follow-ups first. Leads you've already called today are left out. After you save a call, the next lead is ready to dial.</p></div>
      {p.queueOn ? <button onClick={stopQueue} style={button('#48484A')}>Stop</button> : <button disabled={!list.length} onClick={startQueue} style={button(GREEN, !list.length)}>Start calling</button>}</div>
    <div style={{ background: '#fff', border: `1px solid ${T.border}`, borderRadius: 14, overflow: 'hidden' }}>{!list.length && <p style={{ padding: 24, textAlign: 'center', fontSize: 13, color: T.muted }}>Everyone's been called today.</p>}
      {list.map((l: any, i: number) => { const due = l.nextAction?.title && l.nextAction.status !== 'done' ? dueLabel(l.nextAction.due) : ''; const now = p.queueOn && p.target?.leadId === l.id; return <div key={l.id} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 16px', borderTop: i ? `1px solid ${T.hair}` : 'none', background: now ? 'rgba(0,122,255,0.07)' : undefined }}><Avatar name={l.name} size={32} />
        <div style={{ flex: 1, minWidth: 0 }}><div style={{ fontSize: 13.5, fontWeight: 600 }}>{l.name}</div><div style={{ fontSize: 12, color: T.muted }}>{l.stageName} · {formatPhone(l.phone)}</div></div>
        {due && <span style={{ fontSize: 12, fontWeight: 600, color: /overdue/.test(due) ? RED : T.muted }}>{due}</span>}
        <Hover as="button" aria-label={`Call ${l.name}`} disabled={!!p.active} onClick={() => openPhone({ number: formatPhone(l.phone), name: l.name, leadId: l.id })} style={{ width: 32, height: 32, border: 'none', borderRadius: 9, background: 'transparent', color: GREEN, cursor: 'pointer' }} hover={{ background: T.hover }}><Icon name="phone" size={15} /></Hover></div>; })}</div>
  </div></div>;
}
