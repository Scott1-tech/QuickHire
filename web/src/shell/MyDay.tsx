/* "My day" — the Recruiter home. Everything that needs me today, in one calm
   page: my tasks due today/overdue, calls to return (missed calls nobody
   called back), and my leads/candidates with no next step or past their stage
   SLA. Every row has its one obvious action. The Manager home stays the
   existing Dashboard. */
import React from 'react';
import { MY_ID, MY_NAME, MY_EMAIL } from './session';
import { T, Icon, dueInfo, Avatar } from '../tasks/lib';
import { loadTasks, patchTask, subscribeTaskList } from '../tasks/persist';
import { syncTaskCompletion } from '../tasks/sync';
import { usePhone, store as phoneStore, callNumber, displayName } from '../phone/store';
import { normalizePhone } from '../phone/number';
import { useRecruit, svc as rSvc } from '../recruit/store';
import { useHire, svc as hSvc } from '../hire/store';
import { useComms, getStore } from '../comms/store';
import { useEsign } from '../esign/store';
import { Envelope, activeRecipients } from '../esign/model';
import * as remote from '../esign/remote';
import { Btn, IconButton } from '../esign/ui';
import * as S from '../pipes/service';
import { stageOf } from '../pipes/lifecycle';
import { stageTitle } from '../pipes/config';
import { ME as PIPE_ME, PipeKey } from '../pipes/stages';
import { appNav } from './nav';
import { findPeople, isLarge, useAsk } from './workset';
import { requestIntent } from './intents';
import { showSnack, showUndo } from './undo';
import { TimeAgo } from './TimeAgo';
import { GetStartedCard } from './GetStarted';
import { dueSteps, planFor, stuck, waitingReplies } from './home';
import { CardGrid, HomeCard, HomeHead, HomeLink, HomeRow, Nothing, Tick, page, useLayout } from './homeUi';

const ME = MY_ID;

function useTaskList() {
  const [, force] = React.useReducer((x) => x + 1, 0);
  React.useEffect(() => subscribeTaskList(force), []);
  return loadTasks();
}

/** Missed inbound calls nobody returned yet (newest first, one per number). */
export function callsToReturn(history: any[], tasks: any[] = []) {
  const key = (n: string) => normalizePhone(n).e164 || normalizePhone(n).digits || n;
  const doneTasks = new Set(tasks.filter((t) => t.status === 'complete').map((t) => t.id));
  const seen = new Set<string>();
  const out: any[] = [];
  for (const c of history) {
    if (c.state !== 'missed' || c.direction !== 'inbound' || c.declined) continue;
    const k = key(c.number);
    if (seen.has(k)) continue;
    seen.add(k);
    const returned = history.some((h) => h !== c && key(h.number) === k && +new Date(h.startedAt) > +new Date(c.startedAt) && (h.direction === 'outbound' || !!h.answeredAt));
    if (returned || (c.followUp?.taskId && doneTasks.has(c.followUp.taskId))) continue;
    out.push(c);
  }
  return out;
}

export function MyDay({ headerRight }: { headerRight?: React.ReactNode }) {
  useRecruit(); useHire(); usePhone(); useComms(); const es = useEsign();
  const tasks = useTaskList();
  // a large company: bring in the people I look after who need something
  const mineNow = useAsk(isLarge() ? 'myday' : null, () => Promise.all([findPeople({ mine: true, overdue: true, today: true }, { sort: 'due', limit: 200 }), ...['leads', 'hiring'].map((pipe) => findPeople({ mine: true, pipe, noNext: true }, { sort: 'since', limit: 100 }))]), 60000);
  const nav = appNav();
  const hr = new Date().getHours();
  const greeting = hr < 12 ? 'Good morning' : hr < 18 ? 'Good afternoon' : 'Good evening';

  /* my tasks: overdue + due today, open */
  const mine = tasks.filter((t) => t.assignee === ME && t.status !== 'complete' && ['overdue', 'today'].includes(dueInfo(t).group))
    .sort((a, b) => (dueInfo(a).group === 'overdue' ? 0 : 1) - (dueInfo(b).group === 'overdue' ? 0 : 1) || String(a.due).localeCompare(String(b.due)));
  const complete = (t: any) => {
    const prev = t.status;
    patchTask(t.id, { status: 'complete', activity: [...(t.activity || []), { id: 'a' + Date.now(), who: MY_NAME, text: 'completed this task', time: new Date().toISOString().slice(0, 10) }] });
    const rec = syncTaskCompletion(t, true);
    showUndo(rec ? `Completed · logged on ${rec.name}’s timeline` : `Completed — ${t.title}`, () => { patchTask(t.id, { status: prev }); syncTaskCompletion(t, false); });
  };

  /* calls to return */
  const calls = callsToReturn(phoneStore.history, tasks);

  /* follow-ups planned on people, and people without a plan */
  const defs = S.pipes(); const due = dueSteps(defs, S.records, PIPE_ME); const slow = stuck(defs, S.records, PIPE_ME); const replies = waitingReplies(getStore().messages, getStore().contacts, MY_NAME);
  const openRec = (pipe: PipeKey, id: string) => (pipe === 'leads' ? nav.openLead(id) : nav.openDriver(id));
  const undoable = (r: any, pipe: PipeKey, text: string, run: () => void) => { const snap = JSON.parse(JSON.stringify(r)); run(); if (pipe === 'leads') rSvc.touch(); else hSvc.touch(); showUndo(text, () => (pipe === 'leads' ? rSvc.replace(snap) : hSvc.replace(snap))); };
  const signing = es.envelopes.filter((e) => ['sent', 'viewed', 'partially_signed'].includes(e.status) && !e.deletedAt && (!e.sender?.email || e.sender.email === MY_EMAIL)).sort((a, b) => +new Date(a.sentAt || 0) - +new Date(b.sentAt || 0));
  const dayOf = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : '');
  const today = [...mine.map((t) => ({ key: 't' + t.id, late: dueInfo(t).group === 'overdue', at: String(t.due), row: <HomeRow key={t.id} data-myday-task={t.id} lead={<Tick label={`Complete ${t.title}`} onClick={() => complete(t)} />} title={t.title} sub={t.related || 'Task'} onClick={() => { nav.go('tasks'); requestIntent('openTask', t.id); }} right={<When late={dueInfo(t).group === 'overdue'} text={dayOf(`${String(t.due).slice(0, 10)}T12:00:00`)} />} /> })),
    ...due.map(({ pipe, r, title, due: at, when }) => ({ key: pipe + r.id, late: when === 'overdue', at: String(at), row: <HomeRow key={pipe + r.id} data-myday-due={r.id} lead={<Tick label={`Complete ${title}`} onClick={() => undoable(r, pipe, `Done: ${title}`, () => S.completeNextStep(pipe, r.id))} />} title={title} sub={`${r.name}, ${stageTitle(stageOf(pipe, r))}`} onClick={() => openRec(pipe, r.id)} right={<><When late={when === 'overdue'} text={dayOf(at)} />{r.phone && <IconButton icon="phone" title={`Call ${r.name}`} onClick={() => callNumber(r.phone, { name: r.name, recordId: r.id, kind: pipe === 'leads' ? 'lead' : 'driver' })} />}</>} /> }))]
    .sort((a, b) => Number(b.late) - Number(a.late) || a.at.localeCompare(b.at));
  const total = today.length + calls.length + replies.length;
  const [all, setAll] = React.useState(false);

  const { menu, shown } = useLayout('myday', [
    { key: 'today', title: 'To do today', render: () => <HomeCard id="today" title="To do today" count={today.length} action={<HomeLink onClick={() => nav.go('tasks')}>All tasks</HomeLink>}>{!today.length ? <Nothing>Nothing is due. New follow-ups will show up here.</Nothing> : <>{today.slice(0, all ? 99 : 9).map((x) => <React.Fragment key={x.key}>{x.row}</React.Fragment>)}{today.length > 9 && !all && <div style={{ padding: '6px 16px 12px', borderTop: `1px solid ${T.hair}` }}><HomeLink onClick={() => setAll(true)}>Show {today.length - 9} more</HomeLink></div>}</>}</HomeCard> },
    { key: 'reach', title: 'Waiting for your answer', render: () => <HomeCard id="reach" title="Waiting for your answer" count={calls.length + replies.length} action={<HomeLink onClick={() => nav.go('messages')}>Inbox</HomeLink>}>{!calls.length && !replies.length ? <Nothing>No missed calls or unanswered messages.</Nothing> : <>
      {calls.slice(0, 6).map((c: any) => <HomeRow key={c.id} data-myday-call={c.id} lead={<Icon name="phoneMissed" size={17} style={{ color: '#D92D20' }} />} title={displayName(c)} sub={<>Missed call, <TimeAgo iso={c.startedAt} /></>} onClick={() => (c.recordId ? openRec(c.recordKind === 'lead' ? 'leads' : 'hiring', c.recordId) : nav.go('messages'))} right={<Btn size="sm" icon="phone" onClick={() => callNumber(c.number, { name: c.name || undefined, recordId: c.recordId || undefined, kind: c.recordKind || undefined })}>Call back</Btn>} />)}
      {replies.slice(0, 6).map((m) => <HomeRow key={m.id} data-myday-reply={m.id} lead={<Icon name="message" size={17} style={{ color: '#0066CC' }} />} title={m.name} sub={m.body} onClick={() => nav.go('messages')} right={<span style={{ fontSize: 12.5, color: T.faint, whiteSpace: 'nowrap' }}><TimeAgo iso={m.at} /></span>} />)}</>}</HomeCard> },
    { key: 'plan', title: 'Needs a plan', render: () => <HomeCard id="plan" title="Needs a plan" count={slow.length} action={<HomeLink onClick={() => nav.go('pipelines')}>Pipelines</HomeLink>}>{!slow.length ? <Nothing>Everyone has a next step.</Nothing> : slow.slice(0, 7).map((s) => <HomeRow key={s.pipe + s.r.id} data-myday-record={s.r.id} lead={<Avatar name={s.r.name} size={30} />} title={s.r.name} sub={<>{stageTitle(s.stage)}{s.late ? <b style={{ color: '#C62820', fontWeight: 600 }}>, {s.days} days there</b> : ', nothing planned'}</>} onClick={() => openRec(s.pipe, s.r.id)} right={s.noNext ? <Btn size="sm" title={`Plan “${planFor(s)}” for tomorrow`} onClick={() => undoable(s.r, s.pipe, `Planned for ${s.r.name}: ${planFor(s)}`, () => S.setNextStep(s.pipe, s.r.id, planFor(s)))}>Plan</Btn> : null} />)}</HomeCard> },
    { key: 'sign', title: 'Out for signature', render: () => <SigningCard list={signing} /> },
  ]);

  return <div data-my-day style={page}>
    <HomeHead title={`${greeting}, ${MY_NAME.split(' ')[0]}`} sub={<>{new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}. {total ? `${total} thing${total === 1 ? ' needs' : 's need'} you today.` : 'You are caught up.'}</>} right={<>{menu}{headerRight}</>} />
    {mineNow.error && <div role="alert" style={{ fontSize: 13, color: '#B3261E' }}>Your follow-ups could not be loaded: {mineNow.error}</div>}
    {mineNow.v?.some((x) => (x.total || 0) > x.items.length) && <div style={{ fontSize: 13, color: T.muted }}>You have more than fits here. Pipelines, My items shows them all.</div>}
    <GetStartedCard />
    <CardGrid cards={shown} />
  </div>;
}
const When = ({ late, text }: { late: boolean; text: string }) => <span style={{ fontSize: 12.5, fontWeight: 600, color: late ? '#C62820' : T.faint, whiteSpace: 'nowrap' }}>{late ? `Late, ${text}` : 'Today'}</span>;

/** Envelopes still waiting on someone, oldest first. */
export function SigningCard({ list }: { list: Envelope[] }) {
  const nav = appNav(); const [busy, setBusy] = React.useState('');
  const remind = async (e: Envelope) => { setBusy(e.id); const r = await remote.remind(e.id); setBusy(''); showSnack(r.ok ? remote.missedNote(r) || `Reminder sent for ${e.title}` : r.errors[0]); };
  return <HomeCard id="sign" title="Out for signature" count={list.length} action={<HomeLink onClick={() => nav.go('docusign')}>e-Signature</HomeLink>}>{!list.length ? <Nothing>Nothing is waiting for a signature.</Nothing> : list.slice(0, 6).map((e) => <HomeRow key={e.id} title={e.title} sub={<>Waiting for {activeRecipients(e).map((r) => r.name).join(', ') || 'the next signer'}{e.sentAt && <>, sent <TimeAgo iso={e.sentAt} /></>}</>} onClick={() => { nav.go('docusign'); requestIntent('openEnvelope', e.id); }} right={<Btn size="sm" disabled={busy === e.id} onClick={() => remind(e)}>Remind</Btn>} />)}</HomeCard>;
}

export default MyDay;
