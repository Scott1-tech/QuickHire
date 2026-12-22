/* Calls: history, voicemail, recordings, texts and the call list. The phone itself is the dock. */
import React from 'react';
import { Hover } from '../lib/dc';
import { T, Icon, Avatar } from '../tasks/lib';
import { dueLabel, useRecruit } from '../recruit/store';
import { formatPhone, normalizePhone, phoneKey, samePhone } from './number';
import { blockedLead, callNumber, findRecords, fmtDuration, isRcMode, openPanel, openRecordFor, OUTCOMES, recordInfo, toast, usePhone } from './store';
import { allCalls, dayLabel, isMissed, loadAudio, loadCalls, loadTexts, markTextsRead, queue, saveNotes, sendText, startList, stopList, threads, useCallLog, type LogCall, type Text, type Voicemail } from './callLog';

const RED = '#D92D20', GREEN = '#1E8E3E', REFRESH_MS = 30000;
type Tab = 'all' | 'missed' | 'voicemail' | 'recordings' | 'texts' | 'list';
const TABS: [Tab, string, string][] = [['all', 'All calls', 'phone'], ['missed', 'Missed', 'phoneMissed'], ['voicemail', 'Voicemail', 'voicemail'], ['recordings', 'Recordings', 'mic'], ['texts', 'Texts', 'message'], ['list', 'Call list', 'listChecks']];
const EMPTY: Record<string, string> = { all: 'No calls yet. Open the dial pad to make one.', missed: 'No missed calls in the last 30 days.', voicemail: 'No voicemail in the last 30 days.', recordings: 'No recorded calls in the last 30 days.' };
const RESULT: Record<LogCall['result'], string> = { connected: 'Connected', no_answer: 'No answer', missed: 'Missed', voicemail: 'Went to voicemail', in_progress: 'In progress' };
const time = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const nameOf = (i: { number: string; name: string }) => findRecords(i.number)[0]?.name || i.name || '';
const button = (bg: string, off = false): React.CSSProperties => ({ display: 'inline-flex', alignItems: 'center', gap: 7, height: 36, padding: '0 15px', border: 'none', borderRadius: 10, background: bg, color: '#fff', fontSize: 13, fontWeight: 650, cursor: off ? 'default' : 'pointer', opacity: off ? 0.45 : 1, fontFamily: 'inherit', flex: 'none' });
const plain: React.CSSProperties = { height: 36, padding: '0 14px', border: `1px solid ${T.border}`, borderRadius: 10, background: '#fff', color: T.text, fontSize: 13, fontWeight: 650, cursor: 'pointer', fontFamily: 'inherit' };
const field: React.CSSProperties = { flex: 1, minWidth: 0, height: 34, border: 'none', borderRadius: 10, background: '#F2F2F7', padding: '0 11px', fontSize: 13, fontFamily: 'inherit' };
const hint: React.CSSProperties = { padding: '26px 22px', textAlign: 'center', fontSize: 13, color: T.muted, lineHeight: 1.5 };

function useNarrow() {
  const query = '(max-width: 900px)'; const [on, setOn] = React.useState(() => window.matchMedia(query).matches);
  React.useEffect(() => { const m = window.matchMedia(query); const f = () => setOn(m.matches); m.addEventListener('change', f); return () => m.removeEventListener('change', f); }, []);
  return on;
}
function call(number: string) { const r = findRecords(number)[0]; callNumber(number, r ? { recordId: r.id, kind: r.kind, name: r.name } : {}); }

export default function CallsPage() {
  const narrow = useNarrow(); const log = useCallLog(); usePhone(); useRecruit();
  const [tab, setTab] = React.useState<Tab>('all'); const [query, setQuery] = React.useState(''); const [picked, setPicked] = React.useState(''); const [chat, setChat] = React.useState('');
  React.useEffect(() => { const refresh = () => { loadCalls(); loadTexts(); }; refresh(); const t = setInterval(refresh, REFRESH_MS); return () => clearInterval(t); }, []);
  const vm = tab === 'voicemail'; const q = query.trim().toLowerCase(); const qd = q.replace(/\D/g, '');
  const match = (i: LogCall | Voicemail) => !q || nameOf(i).toLowerCase().includes(q) || (!!qd && phoneKey(i.number).includes(qd)) || ((i as LogCall).notes || '').toLowerCase().includes(q);
  const calls = allCalls();
  const items = (vm ? log.voicemails : calls.filter((c) => tab === 'all' || (tab === 'missed' ? isMissed(c) : !!c.recordingId))).filter(match) as (LogCall | Voicemail)[];
  const sel = items.find((i) => i.id === picked);
  const badge: Record<string, number> = { voicemail: log.voicemails.filter((v) => v.unread).length, texts: log.texts.filter((t) => t.unread).length };
  const switchTab = (t: Tab) => { setTab(t); setPicked(''); setChat(''); };
  const back = narrow ? () => { setPicked(''); setChat(''); } : undefined;
  const notice = log.loaded && !log.connected ? `RingCentral history isn’t connected yet, so this shows only calls saved in QuickHire.${isRcMode() ? '' : ' The phone is in practice mode and doesn’t reach real numbers.'} An admin can connect it in Settings.` : '';

  return <div data-testid="calls-page" style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0, background: T.bg }}>
    {notice && <div style={{ flex: 'none', display: 'flex', gap: 9, alignItems: 'center', padding: '10px 18px', background: '#FFF6E5', color: '#7A4100', fontSize: 13, lineHeight: 1.45 }}><Icon name="alert" size={15} />{notice}</div>}
    {log.error && <div role="alert" style={{ flex: 'none', padding: '10px 18px', background: '#FDECEA', color: '#8F1D13', fontSize: 13 }}>{log.error}</div>}
    <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: narrow ? 'column' : 'row' }}>
      <nav aria-label="Calls sections" style={narrow ? { display: 'flex', overflowX: 'auto', flex: 'none', gap: 4, padding: 8, borderBottom: `1px solid ${T.border}`, background: '#FAFAFC' } : { width: 164, flex: 'none', borderRight: `1px solid ${T.border}`, padding: '14px 8px', background: '#FAFAFC' }}>
        <button onClick={() => openPanel('dialer')} style={{ ...button(GREEN), justifyContent: 'center', width: narrow ? undefined : '100%', marginBottom: narrow ? 0 : 12 }}><Icon name="phone" size={14} />Dial pad</button>
        {TABS.map(([key, label, icon]) => { const on = tab === key; return <Hover key={key} as="button" aria-current={on ? 'page' : undefined} onClick={() => switchTab(key)} style={{ display: 'flex', alignItems: 'center', gap: 9, width: narrow ? 'auto' : '100%', flex: 'none', height: 36, padding: '0 10px', border: 'none', borderRadius: 9, background: on ? 'rgba(0,122,255,0.10)' : 'transparent', color: on ? '#0066CC' : T.text, fontSize: 13, fontWeight: on ? 650 : 500, cursor: 'pointer', fontFamily: 'inherit', whiteSpace: 'nowrap' }} hover={{ background: on ? 'rgba(0,122,255,0.10)' : T.hover }}>
          <Icon name={icon} size={15} /><span style={{ flex: 1, textAlign: 'left' }}>{label}</span>{badge[key] > 0 && <span aria-label={`${badge[key]} new`} style={{ fontSize: 10.5, fontWeight: 700, background: RED, color: '#fff', borderRadius: 99, padding: '1px 6px' }}>{badge[key]}</span>}</Hover>; })}
      </nav>
      {tab === 'texts' ? <Texts narrow={narrow} chat={chat} setChat={setChat} back={back} /> : tab === 'list' ? <CallList /> : <>
        {!(narrow && sel) && <div style={{ width: narrow ? 'auto' : 310, flex: narrow ? 1 : 'none', minHeight: 0, borderRight: `1px solid ${T.border}`, background: '#fff', display: 'flex', flexDirection: 'column' }}>
          <div style={{ padding: 12, display: 'flex' }}><input aria-label="Search calls" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name, number or notes" style={field} /></div>
          <div style={{ flex: 1, overflowY: 'auto' }}>
            {!items.length && <p style={hint}>{!log.loaded ? 'Loading calls…' : query ? 'Nothing matches your search.' : EMPTY[tab]}</p>}
            {items.map((i, n) => { const day = dayLabel(i.startedAt); return <React.Fragment key={i.id}>{(!n || dayLabel(items[n - 1].startedAt) !== day) && <div style={{ padding: '9px 16px 5px', fontSize: 11.5, fontWeight: 650, color: T.muted }}>{day}</div>}
              <Row item={i} vm={vm} on={i.id === picked} pick={() => setPicked(i.id)} /></React.Fragment>; })}
          </div>
        </div>}
        {(!narrow || sel) && <div style={{ flex: 1, minWidth: 0, minHeight: 0, overflowY: 'auto', padding: narrow ? 16 : 24 }}>
          {sel ? <Detail key={sel.id} item={sel} vm={vm} others={calls.filter((c) => c.id !== sel.id && samePhone(c.number, sel.number)).slice(0, 8)} back={back} text={() => { setTab('texts'); setChat(sel.number); }} pick={(id) => { setTab('all'); setQuery(''); setPicked(id); }} />
            : <p style={{ ...hint, marginTop: 70 }}>Choose a {vm ? 'voicemail' : 'call'} to see its details.</p>}
        </div>}
      </>}
    </div>
  </div>;
}

function Row({ item, vm, on, pick }: { item: LogCall | Voicemail; vm: boolean; on: boolean; pick: () => void }) {
  const c = item as LogCall; const name = nameOf(item); const missed = !vm && isMissed(c);
  const sub = vm ? `Voicemail · ${fmtDuration(item.durationSec)}` : `${OUTCOMES.find((o) => o.key === c.outcome)?.label || RESULT[c.result]}${c.durationSec ? ` · ${fmtDuration(c.durationSec)}` : ''}`;
  return <Hover as="button" onClick={pick} aria-pressed={on} style={{ display: 'flex', alignItems: 'center', gap: 11, width: '100%', padding: '9px 14px 9px 16px', border: 'none', textAlign: 'left', cursor: 'pointer', background: on ? 'rgba(0,122,255,0.08)' : 'transparent', fontFamily: 'inherit' }} hover={{ background: on ? 'rgba(0,122,255,0.08)' : T.hover }}>
    <Avatar name={name || '#'} size={34} />
    <span style={{ flex: 1, minWidth: 0 }}>
      <span style={{ display: 'block', fontSize: 13.5, fontWeight: vm && (item as Voicemail).unread ? 750 : 600, color: missed ? RED : T.text, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{name || formatPhone(item.number) || 'Unknown caller'}</span>
      <span style={{ display: 'flex', alignItems: 'center', gap: 5, marginTop: 2, fontSize: 12, color: T.muted }}><Icon name={vm ? 'voicemail' : missed ? 'phoneMissed' : c.direction === 'inbound' ? 'phoneIncoming' : 'phone'} size={12} />{sub}</span></span>
    <span style={{ fontSize: 11.5, color: T.muted, flex: 'none' }}>{time(item.startedAt)}</span>
  </Hover>;
}

function Detail({ item, vm, others, text, pick, back }: { item: LogCall | Voicemail; vm: boolean; others: LogCall[]; text: () => void; pick: (id: string) => void; back?: () => void }) {
  const c = item as LogCall; const name = nameOf(item); const rec = findRecords(item.number)[0]; const info = rec ? recordInfo(rec.kind, rec.id) : null; const blocked = !!blockedLead(item.number);
  const facts = vm ? ['Voicemail', fmtDuration(item.durationSec)] : [c.direction === 'inbound' ? 'Incoming' : 'Outgoing', RESULT[c.result], c.durationSec ? fmtDuration(c.durationSec) : ''];
  return <div style={{ maxWidth: 560, margin: '0 auto' }}>
    {back && <button onClick={back} style={{ ...plain, marginBottom: 14 }}>Back</button>}
    <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
      <Avatar name={name || '#'} size={52} />
      <div style={{ flex: 1, minWidth: 150 }}><h2 style={{ margin: 0, fontSize: 19, fontWeight: 700 }}>{name || formatPhone(item.number) || 'Unknown caller'}</h2>
        <div style={{ fontSize: 13, color: T.muted, marginTop: 3 }}>{[name && formatPhone(item.number), info?.subtitle, c.location].filter(Boolean).join(' · ')}</div></div>
      {rec && <button onClick={() => openRecordFor(rec.kind, rec.id)} style={plain}>Open</button>}
      {!blocked && item.number && <button onClick={text} style={plain}>Text</button>}
      <button disabled={blocked || !item.number} onClick={() => call(item.number)} style={button(GREEN, blocked || !item.number)}>Call</button>
    </div>
    {blocked && <p style={{ fontSize: 13, color: RED, fontWeight: 600 }}>Marked Do-Not-Contact, so calling and texting are off.</p>}
    <Card><div style={{ fontSize: 13.5, fontWeight: 600 }}>{facts.filter(Boolean).join(' · ')}</div><div style={{ fontSize: 12.5, color: T.muted, marginTop: 3 }}>{dayLabel(item.startedAt)}, {time(item.startedAt)}</div>
      {(vm || c.recordingId) && <Player label={vm ? 'Play voicemail' : 'Play recording'} load={() => (vm ? loadAudio('voicemail', item.id) : loadAudio('recording', c.recordingId!))} />}</Card>
    {!vm && <Notes call={c} />}
    {others.length > 0 && <Card title={vm ? 'Calls with this number' : 'Other calls with this number'}>{others.map((o) => <Hover key={o.id} as="button" onClick={() => pick(o.id)} style={{ display: 'flex', width: '100%', gap: 9, padding: '7px 6px', border: 'none', borderRadius: 8, background: 'transparent', cursor: 'pointer', fontSize: 12.5, color: isMissed(o) ? RED : T.text, textAlign: 'left', fontFamily: 'inherit' }} hover={{ background: T.hover }}><span style={{ flex: 1 }}>{RESULT[o.result]}{o.notes ? ` — ${o.notes.slice(0, 60)}` : ''}</span><span style={{ color: T.muted }}>{dayLabel(o.startedAt)}, {time(o.startedAt)}</span></Hover>)}</Card>}
  </div>;
}

function Notes({ call: c }: { call: LogCall }) {
  const [notes, setNotes] = React.useState(c.notes); const [outcome, setOutcome] = React.useState(c.outcome || ''); const [busy, setBusy] = React.useState(false);
  const off = busy || (notes === c.notes && outcome === (c.outcome || ''));
  const save = async () => { setBusy(true); const ok = await saveNotes(c, { notes, ...(outcome ? { outcome } : {}) }); setBusy(false); toast(ok ? 'Saved' : "That didn't save. Try again.", ok ? 'success' : 'danger'); };
  return <Card title="Outcome and notes">
    <div role="radiogroup" aria-label="Call outcome" style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>{OUTCOMES.map((o) => { const on = outcome === o.key; return <button key={o.key} role="radio" aria-checked={on} onClick={() => setOutcome(o.key)} style={{ height: 30, padding: '0 12px', borderRadius: 99, border: `1px solid ${on ? '#0066CC' : T.border}`, background: on ? 'rgba(0,122,255,0.1)' : '#fff', color: on ? '#0066CC' : T.text, fontSize: 12.5, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}>{o.label}</button>; })}</div>
    <textarea aria-label="Notes" value={notes} maxLength={4000} onChange={(e) => setNotes(e.target.value)} placeholder="Add notes about this call" style={{ width: '100%', minHeight: 78, marginTop: 11, padding: '9px 11px', border: `1px solid ${T.border}`, borderRadius: 10, fontSize: 13, fontFamily: 'inherit', boxSizing: 'border-box', resize: 'vertical' }} />
    <button disabled={off} onClick={save} style={{ ...button('#007AFF', off), marginTop: 8 }}>{busy ? 'Saving…' : 'Save'}</button></Card>;
}

function Player({ label, load }: { label: string; load: () => Promise<string> }) {
  const [url, setUrl] = React.useState(''); const [state, setState] = React.useState('');
  React.useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  if (url) return <audio controls autoPlay src={url} style={{ width: '100%', marginTop: 12 }} />;
  return <div style={{ marginTop: 12 }}><button disabled={state === 'loading'} onClick={async () => { setState('loading'); try { setUrl(await load()); } catch { setState('error'); } }} style={plain}>{state === 'loading' ? 'Loading…' : label}</button>
    {state === 'error' && <span role="alert" style={{ marginLeft: 10, fontSize: 12.5, color: RED }}>The audio couldn't be loaded. Try again.</span>}</div>;
}
const Card = ({ title, children }: { title?: string; children: React.ReactNode }) => <section style={{ background: '#fff', border: `1px solid ${T.border}`, borderRadius: 14, padding: 16, marginTop: 16 }}>{title && <h3 style={{ margin: '0 0 11px', fontSize: 13.5, fontWeight: 650 }}>{title}</h3>}{children}</section>;

/* ── Texts ── */
function Texts({ narrow, chat, setChat, back }: { narrow: boolean; chat: string; setChat: (n: string) => void; back?: () => void }) {
  const log = useCallLog(); const [to, setTo] = React.useState(''); const ready = normalizePhone(to).dialable;
  const list = threads(log.texts); const open = list.find((t) => samePhone(t.number, chat));
  const unread = (open?.texts || []).filter((t) => t.unread).map((t) => t.id).join();
  React.useEffect(() => { if (unread) markTextsRead(unread.split(',')); }, [unread]);
  return <>
    {!(narrow && chat) && <div style={{ width: narrow ? 'auto' : 310, flex: narrow ? 1 : 'none', minHeight: 0, borderRight: `1px solid ${T.border}`, background: '#fff', display: 'flex', flexDirection: 'column' }}>
      <form onSubmit={(e) => { e.preventDefault(); if (ready) { setChat(to); setTo(''); } }} style={{ padding: 12, display: 'flex', gap: 7 }}>
        <input aria-label="New message to" value={to} onChange={(e) => setTo(e.target.value)} placeholder="New message: number" style={field} /><button disabled={!ready} style={{ ...button('#007AFF', !ready), height: 34 }}>Start</button></form>
      <div style={{ flex: 1, overflowY: 'auto' }}>
        {!list.length && <p style={hint}>{!log.textsLoaded ? 'Loading texts…' : log.connected ? 'No texts in the last 30 days.' : 'Texts appear here once RingCentral is connected.'}</p>}
        {list.map((t) => { const name = nameOf(t); const on = open?.id === t.id; return <Hover key={t.id} as="button" aria-pressed={on} onClick={() => setChat(t.number)} style={{ display: 'flex', alignItems: 'center', gap: 11, width: '100%', padding: '9px 14px 9px 16px', border: 'none', textAlign: 'left', cursor: 'pointer', background: on ? 'rgba(0,122,255,0.08)' : 'transparent', fontFamily: 'inherit' }} hover={{ background: on ? 'rgba(0,122,255,0.08)' : T.hover }}>
          <Avatar name={name || '#'} size={34} /><span style={{ flex: 1, minWidth: 0 }}><span style={{ display: 'block', fontSize: 13.5, fontWeight: t.unread ? 750 : 600 }}>{name || formatPhone(t.number)}</span><span style={{ display: 'block', fontSize: 12, color: T.muted, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{t.last.direction === 'outbound' ? 'You: ' : ''}{t.last.text}</span></span>
          {t.unread > 0 && <span aria-label={`${t.unread} new`} style={{ width: 9, height: 9, borderRadius: 9, background: '#007AFF' }} />}</Hover>; })}
      </div></div>}
    {(!narrow || chat) && <div style={{ flex: 1, minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column' }}>{chat ? <Chat key={phoneKey(chat)} number={chat} texts={open?.texts || []} name={nameOf(open || { number: chat, name: '' })} back={back} /> : <p style={{ ...hint, marginTop: 70 }}>Choose a conversation or start a new one.</p>}</div>}
  </>;
}

function Chat({ number, texts, name, back }: { number: string; texts: Text[]; name: string; back?: () => void }) {
  const log = useCallLog(); const [body, setBody] = React.useState(''); const [error, setError] = React.useState(''); const [busy, setBusy] = React.useState(false); const end = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => { end.current?.scrollIntoView?.({ block: 'end' }); }, [texts.length]);
  const blocked = !!blockedLead(number); const off = !body.trim() || busy || blocked || !log.connected;
  const send = async () => { if (off) return; setBusy(true); const problem = await sendText(number, body.trim()); setBusy(false); setError(problem); if (!problem) setBody(''); };
  return <>
    <div style={{ display: 'flex', alignItems: 'center', gap: 11, padding: '12px 18px', background: '#fff', borderBottom: `1px solid ${T.border}` }}>{back && <button onClick={back} style={plain}>Back</button>}<Avatar name={name || '#'} size={34} /><div style={{ flex: 1, minWidth: 0 }}><h2 style={{ margin: 0, fontSize: 15, fontWeight: 650 }}>{name || formatPhone(number)}</h2>{name && <div style={{ fontSize: 12, color: T.muted }}>{formatPhone(number)}</div>}</div>
      <button disabled={blocked} onClick={() => call(number)} style={button(GREEN, blocked)}>Call</button></div>
    <div style={{ flex: 1, overflowY: 'auto', padding: 18, display: 'flex', flexDirection: 'column', gap: 6 }}>
      {texts.map((t, i) => { const out = t.direction === 'outbound'; const day = dayLabel(t.at); return <React.Fragment key={t.id}>{(!i || dayLabel(texts[i - 1].at) !== day) && <div style={{ alignSelf: 'center', fontSize: 11.5, color: T.muted, margin: '8px 0 4px' }}>{day}</div>}
        <div style={{ alignSelf: out ? 'flex-end' : 'flex-start', maxWidth: '76%', padding: '8px 12px', borderRadius: 15, background: out ? '#0066CC' : '#fff', color: out ? '#fff' : T.text, border: out ? 'none' : `1px solid ${T.border}`, fontSize: 13.5, lineHeight: 1.45, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{t.text}</div>
        <div style={{ alignSelf: out ? 'flex-end' : 'flex-start', fontSize: 11, color: t.failed ? RED : T.muted }}>{time(t.at)}{t.failed ? ' · Not delivered' : ''}</div></React.Fragment>; })}<div ref={end} /></div>
    <div style={{ padding: '10px 84px 14px 14px', background: '#fff', borderTop: `1px solid ${T.border}` }}>
      {(blocked || error || log.textError) && <div role="alert" style={{ fontSize: 12.5, color: RED, marginBottom: 8 }}>{blocked ? 'This driver is marked Do-Not-Contact, so texting is off.' : error || log.textError}</div>}
      <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}><textarea aria-label="Message" rows={2} value={body} maxLength={1000} disabled={blocked || !log.connected} onChange={(e) => { setBody(e.target.value); setError(''); }} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }} placeholder={log.connected ? 'Write a message' : 'RingCentral isn’t connected'} style={{ flex: 1, minWidth: 0, padding: '9px 11px', border: `1px solid ${T.border}`, borderRadius: 10, fontSize: 13.5, fontFamily: 'inherit', resize: 'none' }} />
        <button disabled={off} onClick={send} style={button('#007AFF', off)}>{busy ? 'Sending…' : 'Send'}</button></div></div>
  </>;
}

/* ── Call list ── */
function CallList() {
  const log = useCallLog(); const list = queue();
  return <div style={{ flex: 1, minWidth: 0, minHeight: 0, overflowY: 'auto', padding: 22 }}><div style={{ maxWidth: 720, margin: '0 auto' }}>
    <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 14, flexWrap: 'wrap' }}><div style={{ flex: '1 1 260px' }}><h2 style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>{list.length} {list.length === 1 ? 'lead' : 'leads'} to call</h2><p style={{ margin: '4px 0 0', fontSize: 13, color: T.muted, lineHeight: 1.45 }}>Your leads and unassigned ones, soonest follow-up first. Anyone called today is left out. After you save a call, the next number is ready in the phone. You press Call yourself.</p></div>
      {log.listOn ? <button onClick={stopList} style={button('#48484A')}>Stop</button> : <button disabled={!list.length} onClick={startList} style={button(GREEN, !list.length)}>Start calling</button>}</div>
    <div data-testid="call-list" style={{ background: '#fff', border: `1px solid ${T.border}`, borderRadius: 14, overflow: 'hidden' }}>{!list.length && <p style={hint}>Nobody left to call today.</p>}
      {list.map((l: any, i: number) => { const due = l.nextAction?.title && l.nextAction.status !== 'done' && l.nextAction.due ? dueLabel(l.nextAction.due) : ''; return <div key={l.id} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 16px', borderTop: i ? `1px solid ${T.hair}` : 'none', background: log.listOn && !i ? 'rgba(0,122,255,0.07)' : undefined }}><Avatar name={l.name} size={34} />
        <div style={{ flex: 1, minWidth: 0 }}><div style={{ fontSize: 13.5, fontWeight: 600 }}>{l.name}</div><div style={{ fontSize: 12, color: T.muted }}>{l.stageName} · {formatPhone(l.phone)}</div></div>
        {due && <span style={{ fontSize: 12, fontWeight: 600, color: /overdue/i.test(due) ? RED : T.muted }}>{due}</span>}
        <button aria-label={`Call ${l.name}`} onClick={() => callNumber(l.phone, { recordId: l.id, kind: 'lead', name: l.name })} style={plain}>Call</button></div>; })}</div>
  </div></div>;
}
