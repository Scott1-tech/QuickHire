/* "My day" — the Recruiter home. Everything that needs me today, in one calm
   page: my tasks due today/overdue, calls to return (missed calls nobody
   called back), and my leads/candidates with no next step or past their stage
   SLA. Every row has its one obvious action. The Manager home stays the
   existing Dashboard. */
import React from 'react';
import { MY_ID, MY_NAME } from './session';
import { Hover } from '../lib/dc';
import { T, Icon, CheckCircle, dueInfo, Avatar } from '../tasks/lib';
import { loadTasks, patchTask, subscribeTaskList } from '../tasks/persist';
import { syncTaskCompletion } from '../tasks/sync';
import { usePhone, store as phoneStore, callNumber, displayName } from '../phone/store';
import { normalizePhone, formatPhone } from '../phone/number';
import { useRecruit, svc as rSvc } from '../recruit/store';
import { useHire, svc as hSvc } from '../hire/store';
import * as S from '../pipes/service';
import { ownerOf, isOpen, nextStepOf, recordSla, daysInStage, stageOf, stageDef, suggestedNextStep } from '../pipes/lifecycle';
import { ME as PIPE_ME, PipeKey } from '../pipes/stages';
import { appNav } from './nav';
import { requestIntent } from './intents';
import { showUndo } from './undo';
import { TimeAgo } from './TimeAgo';
import { GetStartedCard } from './GetStarted';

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

function Section({ title, count, icon, tone = '#007AFF', action, children }: any) {
  return <section style={{ background: '#fff', border: `1px solid ${T.border}`, borderRadius: 14, overflow: 'hidden', boxShadow: '0 1px 2px rgba(0,0,0,0.03)' }}>
    <header style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '14px 16px 12px' }}>
      <span style={{ width: 28, height: 28, flex: 'none', borderRadius: 8, background: tone + '1A', color: tone, display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Icon name={icon} size={15} /></span>
      <h2 style={{ margin: 0, flex: 1, minWidth: 0, fontSize: 15, fontWeight: 650, letterSpacing: '-0.01em' }}>{title}</h2>
      {count != null && <span style={{ fontSize: 12, fontWeight: 600, color: T.faint }}>{count}</span>}
      {action}
    </header>
    {children}
  </section>;
}

function Empty({ icon, text }: { icon: string; text: string }) {
  return <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '14px 16px 18px', color: T.faint, fontSize: 13 }}><Icon name={icon} size={16} style={{ color: '#34C759' }} />{text}</div>;
}

const rowStyle: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: 11, padding: 'var(--qh-row-py, 11px) 16px', borderTop: `1px solid ${T.hair}` };
const smallBtn = (primary = false): React.CSSProperties => ({ flex: 'none', height: 30, padding: '0 11px', borderRadius: 8, border: primary ? 'none' : '1px solid rgba(0,0,0,0.12)', background: primary ? '#007AFF' : '#fff', color: primary ? '#fff' : T.text, fontSize: 12.5, fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap', display: 'inline-flex', alignItems: 'center', gap: 6, fontFamily: 'inherit' });

export function MyDay({ headerRight }: { headerRight?: React.ReactNode }) {
  useRecruit(); useHire(); usePhone();
  const tasks = useTaskList();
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

  /* my records with no next step / past SLA */
  const P = S.pipes();
  const attention: { pipe: PipeKey; r: any; noNext: boolean; late: boolean; days: number; stage: string }[] = [];
  (['leads', 'hiring'] as PipeKey[]).forEach((pipe) => {
    S.records(pipe).forEach((r: any) => {
      if (ownerOf(pipe, r) !== PIPE_ME || !isOpen(P[pipe], r)) return;
      const noNext = !nextStepOf(pipe, r); const late = recordSla(P[pipe], r) === 'over';
      if (noNext || late) attention.push({ pipe, r, noNext, late, days: daysInStage(pipe, r), stage: stageOf(pipe, r) });
    });
  });
  attention.sort((a, b) => Number(b.late) - Number(a.late) || b.days - a.days);
  const openRec = (pipe: PipeKey, id: string) => (pipe === 'leads' ? nav.openLead(id) : nav.openDriver(id));
  const planNext = (pipe: PipeKey, r: any, stage: string) => {
    const snap = JSON.parse(JSON.stringify(r));
    const title = suggestedNextStep(stage);
    S.setNextStep(pipe, r.id, title);
    if (pipe === 'leads') rSvc.touch(); else hSvc.touch();
    showUndo(`Next step for ${r.name}: ${title}`, () => (pipe === 'leads' ? rSvc.replace(snap) : hSvc.replace(snap)));
  };

  const quick = [
    { icon: 'userPlus', label: 'New lead', run: () => { nav.go('recruiting'); requestIntent('newLead'); } },
    { icon: 'listChecks', label: 'New task', run: () => { nav.go('tasks'); requestIntent('newTask'); } },
    { icon: 'sign', label: 'Send for signature', run: () => { nav.go('docusign'); requestIntent('sendEnvelope'); } },
    { icon: 'message', label: 'Open inbox', run: () => nav.go('messages') },
  ];

  return <div data-my-day style={{ maxWidth: 1180, margin: '0 auto', padding: 'clamp(18px, 4vw, 32px) clamp(16px, 4vw, 32px) 88px' }}>
    <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap', marginBottom: 20 }}>
      <div style={{ minWidth: 0 }}>
        <h1 style={{ margin: 0, fontSize: 'clamp(24px, 5vw, 28px)', fontWeight: 700, letterSpacing: '-0.02em' }}>{greeting}, {MY_NAME.split(' ')[0]}.</h1>
        <p style={{ margin: '6px 0 0', fontSize: 14.5, color: T.muted }}>
          {new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })} · <b style={{ color: T.text, fontWeight: 600 }}>{mine.length + calls.length + attention.length}</b> thing{mine.length + calls.length + attention.length === 1 ? '' : 's'} need you today
        </p>
      </div>
      {headerRight}
    </div>

    <GetStartedCard />

    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 170px), 1fr))', gap: 10, marginBottom: 20 }}>
      {quick.map((q) => <Hover key={q.label} as="button" onClick={q.run} style={{ display: 'flex', alignItems: 'center', gap: 10, height: 48, padding: '0 14px', background: '#fff', border: `1px solid ${T.border}`, borderRadius: 12, cursor: 'pointer', fontSize: 13.5, fontWeight: 600, color: T.text, fontFamily: 'inherit', textAlign: 'left' }} hover={{ borderColor: 'rgba(0,122,255,0.35)', background: 'rgba(0,122,255,0.03)' }}>
        <span style={{ width: 28, height: 28, flex: 'none', borderRadius: 8, background: 'rgba(0,122,255,0.10)', color: '#007AFF', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Icon name={q.icon} size={15} /></span>{q.label}
      </Hover>)}
    </div>

    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 20, alignItems: 'flex-start' }}>
      <div style={{ flex: '1.4 1 420px', minWidth: 0 }}>
        <Section title="My tasks — today & overdue" count={mine.length} icon="listChecks" action={<button onClick={() => nav.go('tasks')} style={{ border: 'none', background: 'transparent', color: '#007AFF', fontSize: 12.5, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}>All tasks</button>}>
          {mine.length === 0 ? <Empty icon="checkCircle" text="Nothing due today. You’re clear." /> : mine.map((t) => { const di = dueInfo(t); return <div key={t.id} data-myday-task={t.id} style={rowStyle}>
            <CheckCircle done={false} onClick={() => complete(t)} size={20} />
            <button onClick={() => { nav.go('tasks'); requestIntent('openTask', t.id); }} style={{ flex: 1, minWidth: 0, textAlign: 'left', border: 'none', background: 'transparent', padding: 0, cursor: 'pointer', fontFamily: 'inherit' }}>
              <div style={{ fontSize: 13.5, fontWeight: 600, color: T.text, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{t.title}</div>
              <div style={{ fontSize: 12, color: T.faint, marginTop: 1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{t.related || 'No related record'}</div>
            </button>
            <span style={{ flex: 'none', fontSize: 12, fontWeight: 600, color: di.color }}>{di.overdue ? `Overdue · ${di.label}` : di.label}</span>
          </div>; })}
        </Section>
      </div>

      <div style={{ flex: '1 1 320px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 20 }}>
        <Section title="Calls to return" count={calls.length} icon="phoneMissed" tone="#FF3B30">
          {calls.length === 0 ? <Empty icon="checkCircle" text="No missed calls waiting." /> : calls.slice(0, 6).map((c) => <div key={c.id} data-myday-call={c.id} style={rowStyle}>
            <Avatar name={c.name || 'Unknown'} size={30} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 13.5, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{displayName(c)}</div>
              <div style={{ fontSize: 12, color: T.faint }}>{c.name ? formatPhone(c.number) + ' · ' : ''}<TimeAgo iso={c.startedAt} /></div>
            </div>
            <button onClick={() => callNumber(c.number, { name: c.name || undefined, recordId: c.recordId || undefined, kind: c.recordKind || undefined })} style={smallBtn(true)}><Icon name="phone" size={13} />Call back</button>
          </div>)}
        </Section>

        <Section title="Needs a next step" count={attention.length} icon="alert" tone="#FF9F0A" action={<button onClick={() => nav.go('pipelines')} style={{ border: 'none', background: 'transparent', color: '#007AFF', fontSize: 12.5, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}>Pipelines</button>}>
          {attention.length === 0 ? <Empty icon="checkCircle" text="Every lead and candidate has a plan." /> : attention.slice(0, 8).map(({ pipe, r, noNext, late, days, stage }) => <div key={pipe + r.id} data-myday-record={r.id} style={rowStyle}>
            <Avatar name={r.name} size={30} />
            <button onClick={() => openRec(pipe, r.id)} style={{ flex: 1, minWidth: 0, textAlign: 'left', border: 'none', background: 'transparent', padding: 0, cursor: 'pointer', fontFamily: 'inherit' }}>
              <div style={{ fontSize: 13.5, fontWeight: 600, color: T.text, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{r.name}</div>
              <div style={{ fontSize: 12, color: T.faint, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{pipe === 'leads' ? 'Lead' : 'Hiring'} · {stage}{' · '}
                {late && <span style={{ color: '#C62820', fontWeight: 600 }}>Past SLA · {days}d</span>}{late && noNext ? ' · ' : ''}{noNext && <span style={{ color: '#A05A00', fontWeight: 600 }}>No next step</span>}
              </div>
            </button>
            {noNext && stageDef(P[pipe], stage) ? <button onClick={() => planNext(pipe, r, stage)} title={`Set “${suggestedNextStep(stage)}” as the next step`} style={smallBtn()}>Plan next step</button>
              : <button onClick={() => openRec(pipe, r.id)} style={smallBtn()}>Open</button>}
          </div>)}
        </Section>
      </div>
    </div>
  </div>;
}

export default MyDay;
