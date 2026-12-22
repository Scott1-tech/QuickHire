import React from 'react';
import { Hover } from '../lib/dc';
import { T, Icon, Avatar, useToasts, ToastHost } from '../tasks/lib';
import { api } from '../comms/api';
import { CALL_OUTCOMES } from '../comms/store';
import { hydrateRemote, useRecruit } from '../recruit/store';
import { Call, clock, dayLabel, formatPhone, groupByDay, isMissed, resultLabel, sameNumber, Tab, visibleCalls, Voicemail } from './model';
import { isBlocked, leadFor, loadCalls, loadTexts, nameFor, openPhone, playVoicemail, saveNotes, usePhone } from './store';
import { CallList, Texts } from './moreViews';
import PhonePanel, { Outcomes } from './PhonePanel';

const RED = '#D92D20', REFRESH_MS = 30000;
type View = Tab | 'voicemail' | 'texts' | 'list';
const TABS: [View, string, string][] = [['all', 'All calls', 'phone'], ['missed', 'Missed', 'phoneMissed'], ['voicemail', 'Voicemail', 'voicemail'], ['recordings', 'Recordings', 'mic'], ['texts', 'Texts', 'message'], ['list', 'Call list', 'listChecks']];
const time = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const callIcon = (c: Call) => (isMissed(c) ? 'phoneMissed' : c.direction === 'inbound' ? 'phoneIncoming' : 'phone');

/** There's room for the phone as its own column only on a wide window. */
function useWide() {
  const query = '(min-width: 1280px)'; const [wide, setWide] = React.useState(() => window.matchMedia(query).matches);
  React.useEffect(() => { const m = window.matchMedia(query); const on = () => setWide(m.matches); m.addEventListener('change', on); return () => m.removeEventListener('change', on); }, []);
  return wide;
}

export default function CallsWorkspace() {
  const wide = useWide();
  const p = usePhone(); useRecruit(); const { toasts, toast } = useToasts();
  const [tab, setTab] = React.useState<View>('all'); const [query, setQuery] = React.useState(''); const [picked, setPicked] = React.useState(''); const [chat, setChat] = React.useState('');
  React.useEffect(() => { const refresh = () => { loadCalls(); loadTexts(); }; refresh(); hydrateRemote(); const t = setInterval(refresh, REFRESH_MS); return () => clearInterval(t); }, []);
  const vm = tab === 'voicemail'; const q = query.trim().toLowerCase();
  const items: (Call | Voicemail)[] = vm ? p.voicemails.filter((v) => !q || nameFor(v).toLowerCase().includes(q) || (!!q.replace(/\D/g, '') && v.number.replace(/\D/g, '').includes(q.replace(/\D/g, '')))) : visibleCalls(p.calls, tab as Tab, query, nameFor);
  const sel = items.find((i) => i.id === picked); const unread = p.voicemails.filter((v) => v.unread).length;
  const newTexts = p.texts.filter((t) => t.unread).length; const badge: Record<string, number> = { voicemail: unread, texts: newTexts };
  const openChat = (number: string) => { setChat(number); setTab('texts'); };
  const empty = query ? 'Nothing matches your search.' : vm ? 'No voicemail in the last 30 days.' : tab === 'missed' ? 'No missed calls in the last 30 days.' : tab === 'recordings' ? 'No recorded calls in the last 30 days.' : 'No calls yet. Use the dial pad to make one.';

  return <div style={{ display: 'flex', flexDirection: 'column', height: '100%', background: T.bg }}>
    {p.setup && <div style={{ flex: 'none', display: 'flex', gap: 9, alignItems: 'center', padding: '10px 18px', background: '#FFF6E5', color: '#7A4100', fontSize: 13, borderBottom: '1px solid #F5DFB8' }}><Icon name="alert" size={15} />
      {p.setup === 'password' ? 'Calling is off until the dashboard has a password (ADMIN_PASSWORD), so strangers can’t place calls on your account.' : 'RingCentral isn’t connected yet. You can call from your own phone and save notes. Call history, voicemail and recordings appear once it’s connected.'}</div>}
    {p.historyError && <div role="alert" style={{ flex: 'none', padding: '10px 18px', background: '#FDECEA', color: '#8F1D13', fontSize: 13 }}>{p.historyError}</div>}
    <div style={{ flex: 1, minHeight: 0, display: 'flex' }}>
      <nav aria-label="Phone sections" style={{ width: 156, flex: 'none', borderRight: `1px solid ${T.border}`, padding: '14px 8px', background: '#FAFAFC' }}>
        {TABS.map(([key, label, icon]) => { const on = tab === key; return <Hover key={key} as="button" aria-current={on ? 'page' : undefined} onClick={() => { setTab(key); setPicked(''); }} style={{ display: 'flex', alignItems: 'center', gap: 9, width: '100%', height: 36, padding: '0 10px', border: 'none', borderRadius: 9, background: on ? 'rgba(0,122,255,0.10)' : 'transparent', color: on ? '#0066CC' : T.text, fontSize: 13, fontWeight: on ? 650 : 500, cursor: 'pointer', fontFamily: 'inherit' }} hover={{ background: on ? 'rgba(0,122,255,0.10)' : T.hover }}>
          <Icon name={icon} size={15} /><span style={{ flex: 1, textAlign: 'left' }}>{label}</span>{badge[key] > 0 && <span aria-label={`${badge[key]} new`} style={{ fontSize: 10.5, fontWeight: 700, background: RED, color: '#fff', borderRadius: 99, padding: '1px 6px' }}>{badge[key]}</span>}</Hover>; })}
        {!wide && <button onClick={() => openPhone()} style={{ width: '100%', height: 36, marginTop: 12, border: 'none', borderRadius: 9, background: '#1E8E3E', color: '#fff', fontSize: 13, fontWeight: 650, cursor: 'pointer', fontFamily: 'inherit' }}>Dial pad</button>}
      </nav>
      {tab === 'texts' ? <Texts wide={wide} chat={chat} setChat={setChat} /> : tab === 'list' ? <CallList /> : <><div style={{ width: wide ? 310 : 236, flex: 'none', borderRight: `1px solid ${T.border}`, background: '#fff', display: 'flex', flexDirection: 'column' }}>
        <div style={{ padding: 12 }}><div style={{ display: 'flex', alignItems: 'center', gap: 8, height: 34, padding: '0 11px', background: '#F2F2F7', borderRadius: 10 }}><Icon name="search" size={14} style={{ color: T.faint }} />
          <input aria-label="Search calls" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name or number" style={{ flex: 1, minWidth: 0, border: 'none', outline: 'none', background: 'transparent', fontSize: 13, fontFamily: 'inherit' }} /></div></div>
        <div style={{ flex: 1, overflowY: 'auto' }}>
          {!items.length && <p style={{ padding: '26px 22px', textAlign: 'center', fontSize: 13, color: T.muted, lineHeight: 1.5 }}>{p.loaded ? empty : 'Loading calls…'}</p>}
          {groupByDay(items).map((g) => <div key={g.day}><div style={{ padding: '9px 16px 5px', fontSize: 11.5, fontWeight: 650, color: T.muted }}>{g.day}</div>
            {g.items.map((i) => <Row key={i.id} item={i} vm={vm} on={i.id === picked} pick={() => setPicked(i.id)} />)}</div>)}
        </div>
      </div>
      <div style={{ flex: 1, minWidth: 0, overflowY: 'auto', padding: wide ? 24 : 16 }}>
        {sel ? <Detail key={sel.id} item={sel} vm={vm} toast={toast} text={() => openChat(sel.number)} pick={(id) => { setTab('all'); setQuery(''); setPicked(id); }} /> : <p style={{ marginTop: 90, textAlign: 'center', fontSize: 13.5, color: T.muted }}>Choose a {vm ? 'voicemail' : 'call'} to see its details.</p>}
      </div></>}
      <PhonePanel docked={wide} />
    </div>
    <ToastHost toasts={toasts} />
  </div>;
}

function Row({ item, vm, on, pick }: { item: Call | Voicemail; vm: boolean; on: boolean; pick: () => void }) {
  const c = item as Call; const v = item as Voicemail; const name = nameFor(item); const missed = !vm && isMissed(c); const strong = vm ? v.unread : false;
  const outcome = !vm && CALL_OUTCOMES.find((o) => o.key === c.outcome)?.label;
  return <Hover as="button" onClick={pick} aria-pressed={on} style={{ display: 'flex', alignItems: 'center', gap: 11, width: '100%', padding: '9px 14px 9px 16px', border: 'none', textAlign: 'left', cursor: 'pointer', background: on ? 'rgba(0,122,255,0.08)' : 'transparent', fontFamily: 'inherit' }} hover={{ background: on ? 'rgba(0,122,255,0.08)' : T.hover }}>
    <Avatar name={name || '#'} size={34} />
    <span style={{ flex: 1, minWidth: 0 }}>
      <span style={{ display: 'block', fontSize: 13.5, fontWeight: strong ? 700 : 600, color: missed ? RED : T.text, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{name || formatPhone(item.number) || 'Unknown caller'}</span>
      <span style={{ display: 'flex', alignItems: 'center', gap: 5, marginTop: 2, fontSize: 12, color: T.muted }}><Icon name={vm ? 'voicemail' : callIcon(c)} size={12} /><span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{vm ? `Voicemail · ${clock(v.durationSec)}` : `${outcome || resultLabel(c)}${c.durationSec ? ` · ${clock(c.durationSec)}` : ''}`}</span></span></span>
    <span style={{ fontSize: 11.5, color: T.muted, flex: 'none' }}>{time(item.startedAt)}</span>
  </Hover>;
}

function Detail({ item, vm, toast, pick, text }: { item: Call | Voicemail; vm: boolean; text: () => void; toast: (m: string, k?: string) => void; pick: (id: string) => void }) {
  const p = usePhone(); const c = item as Call; const name = nameFor(item); const lead = leadFor(item.number, c.leadId); const blocked = isBlocked(item.number);
  const others = item.number ? p.calls.filter((x) => x.id !== item.id && sameNumber(x.number, item.number)).slice(0, 8) : [];
  const facts = vm ? [`Voicemail`, clock(item.durationSec)] : [c.direction === 'inbound' ? 'Incoming' : 'Outgoing', resultLabel(c), c.durationSec ? clock(c.durationSec) : ''];
  return <div style={{ maxWidth: 560, margin: '0 auto' }}>
    <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
      <Avatar name={name || '#'} size={52} />
      <div style={{ flex: 1, minWidth: 150 }}><h2 style={{ margin: 0, fontSize: 19, fontWeight: 700 }}>{name || formatPhone(item.number) || 'Unknown caller'}</h2>
        <div style={{ fontSize: 13, color: T.muted, marginTop: 3 }}>{[name && formatPhone(item.number), lead?.stageName, c.location].filter(Boolean).join(' · ')}</div></div>
      {item.number && !blocked && <button onClick={text} style={{ height: 36, padding: '0 14px', border: `1px solid ${T.border}`, borderRadius: 10, background: '#fff', fontSize: 13, fontWeight: 650, cursor: 'pointer', fontFamily: 'inherit' }}>Text</button>}
      <button disabled={blocked || !!p.active || !item.number} onClick={() => openPhone({ number: formatPhone(item.number), name, leadId: lead?.id })} style={{ display: 'inline-flex', alignItems: 'center', gap: 7, height: 36, padding: '0 15px', border: 'none', borderRadius: 10, background: '#1E8E3E', color: '#fff', fontSize: 13, fontWeight: 650, cursor: 'pointer', opacity: blocked || p.active || !item.number ? 0.45 : 1, fontFamily: 'inherit' }}><Icon name="phone" size={14} />Call back</button>
    </div>
    {blocked && <p style={{ fontSize: 13, color: RED, fontWeight: 600 }}>Marked Do-Not-Contact, so calling is off.</p>}
    <Card><div style={{ fontSize: 13.5, fontWeight: 600 }}>{facts.filter(Boolean).join(' · ')}</div><div style={{ fontSize: 12.5, color: T.muted, marginTop: 3 }}>{dayLabel(item.startedAt)}, {time(item.startedAt)}</div>
      {(vm || c.recordingId) && <Player label={vm ? 'Play voicemail' : 'Play recording'} load={() => (vm ? playVoicemail(item.id) : api.callAudio('recording', c.recordingId!))} />}</Card>
    {!vm && <Notes call={c} toast={toast} />}
    {others.length > 0 && <Card title={vm ? 'Calls with this number' : 'Other calls with this number'}>{others.map((o) => <Hover key={o.id} as="button" onClick={() => pick(o.id)} style={{ display: 'flex', gap: 9, alignItems: 'center', width: '100%', padding: '7px 6px', border: 'none', borderRadius: 8, background: 'transparent', cursor: 'pointer', fontSize: 12.5, color: isMissed(o) ? RED : T.text, textAlign: 'left', fontFamily: 'inherit' }} hover={{ background: T.hover }}><Icon name={callIcon(o)} size={13} /><span style={{ flex: 1 }}>{resultLabel(o)}{o.durationSec ? ` · ${clock(o.durationSec)}` : ''}</span><span style={{ color: T.muted }}>{dayLabel(o.startedAt)}, {time(o.startedAt)}</span></Hover>)}</Card>}
  </div>;
}

function Notes({ call, toast }: { call: Call; toast: (m: string, k?: string) => void }) {
  const [notes, setNotes] = React.useState(call.notes); const [outcome, setOutcome] = React.useState(call.outcome || ''); const [busy, setBusy] = React.useState(false);
  const changed = notes !== call.notes || outcome !== (call.outcome || ''); const off = !changed || busy;
  const save = async () => { setBusy(true); const ok = await saveNotes(call, { notes, ...(outcome ? { outcome } : {}) }); setBusy(false); toast(ok ? 'Saved' : "That didn't save. Try again.", ok ? 'success' : 'danger'); };
  return <Card title="Outcome and notes"><Outcomes value={outcome} onChange={setOutcome} />
    <textarea aria-label="Notes" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Add notes about this call" style={{ width: '100%', minHeight: 78, marginTop: 11, padding: '9px 11px', border: `1px solid ${T.border}`, borderRadius: 10, fontSize: 13, fontFamily: 'inherit', boxSizing: 'border-box', resize: 'vertical' }} />
    <button disabled={off} onClick={save} style={{ marginTop: 8, height: 34, padding: '0 16px', border: 'none', borderRadius: 9, background: T.primary, color: '#fff', fontSize: 13, fontWeight: 600, cursor: off ? 'default' : 'pointer', opacity: off ? 0.45 : 1, fontFamily: 'inherit' }}>{busy ? 'Saving…' : 'Save'}</button></Card>;
}

function Player({ label, load }: { label: string; load: () => Promise<string> }) {
  const [url, setUrl] = React.useState(''); const [state, setState] = React.useState('');
  React.useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  if (url) return <audio controls autoPlay src={url} style={{ width: '100%', marginTop: 12 }} />;
  return <div style={{ marginTop: 12 }}><button disabled={state === 'loading'} onClick={async () => { setState('loading'); try { setUrl(await load()); } catch { setState('error'); } }} style={{ height: 34, padding: '0 14px', borderRadius: 9, border: `1px solid ${T.border}`, background: '#fff', fontSize: 13, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}>{state === 'loading' ? 'Loading…' : label}</button>
    {state === 'error' && <span role="alert" style={{ marginLeft: 10, fontSize: 12.5, color: RED }}>The audio couldn't be loaded. Try again.</span>}</div>;
}
const Card = ({ title, children }: any) => <div style={{ background: '#fff', border: `1px solid ${T.border}`, borderRadius: 14, padding: 16, marginTop: 16 }}>{title && <h3 style={{ margin: '0 0 11px', fontSize: 13.5, fontWeight: 650 }}>{title}</h3>}{children}</div>;
