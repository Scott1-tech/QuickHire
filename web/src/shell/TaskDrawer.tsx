/* Top-bar "Today's tasks" drawer — the same persisted tasks as the Tasks page
   (it used to show a separate static list). Tick a task here and it's done
   everywhere, logged on the linked driver/lead timeline, and undoable. */
import React from 'react';
import { MY_ID } from './session';
import { Hover } from '../lib/dc';
import { T, Icon, CheckCircle, dueInfo, Avatar, SegTabs } from '../tasks/lib';
import { nameOf } from '../tasks/data';
import { loadTasks, patchTask, subscribeTaskList } from '../tasks/persist';
import { syncTaskCompletion } from '../tasks/sync';
import { useEscape } from './useEscape';
import { showUndo } from './undo';
import { appNav } from './nav';
import { requestIntent } from './intents';
import { usePersistentState } from './prefs';

const ME = MY_ID;
const GROUPS: [string, string, string][] = [['overdue', 'Overdue', '#C62820'], ['today', 'Today', '#0066CC'], ['tomorrow', 'Tomorrow', '#5856D6'], ['week', 'This week', '#6E6E73']];

/** Open tasks of mine due today or overdue — the top-bar badge count. */
export function todayCount(tasks = loadTasks()) {
  return tasks.filter((t) => t.assignee === ME && t.status !== 'complete' && ['overdue', 'today'].includes(dueInfo(t).group)).length;
}

export function useTodayCount() {
  const [, force] = React.useReducer((x) => x + 1, 0);
  React.useEffect(() => subscribeTaskList(force), []);
  return todayCount();
}

export function TaskDrawer({ onClose }: { onClose: () => void }) {
  const [, force] = React.useReducer((x) => x + 1, 0);
  React.useEffect(() => subscribeTaskList(force), []);
  useEscape(onClose);
  const [scope, setScope] = usePersistentState<'mine' | 'team'>('qh_task_drawer_scope_v1', 'mine', (v) => v === 'mine' || v === 'team');
  const tasks = loadTasks().filter((t) => t.status !== 'complete' && (scope === 'team' || t.assignee === ME));
  const groups = GROUPS.map(([k, label, color]) => ({ k, label, color, items: tasks.filter((t) => dueInfo(t).group === k) })).filter((g) => g.items.length);
  const nav = appNav();
  const complete = (t: any) => {
    const prev = t.status;
    patchTask(t.id, { status: 'complete' });
    const rec = syncTaskCompletion(t, true);
    showUndo(rec ? `Completed · logged on ${rec.name}’s timeline` : `Completed — ${t.title}`, () => { patchTask(t.id, { status: prev }); syncTaskCompletion(t, false); });
  };
  const open = (id: string) => { onClose(); nav.go('tasks'); requestIntent('openTask', id); };

  return <>
    <div onClick={onClose} style={{ position: 'fixed', inset: 0, zIndex: 65, background: 'rgba(0,0,0,0.24)', backdropFilter: 'blur(3px)', animation: 'qhFade .18s ease' }} />
    <aside role="dialog" aria-label="Today’s tasks" data-task-drawer style={{ position: 'fixed', top: 0, right: 0, bottom: 0, width: 400, maxWidth: '100vw', zIndex: 66, background: 'rgba(255,255,255,0.96)', backdropFilter: 'blur(20px)', WebkitBackdropFilter: 'blur(20px)', borderLeft: `1px solid ${T.border}`, boxShadow: '-12px 0 40px rgba(0,0,0,0.12)', display: 'flex', flexDirection: 'column', animation: 'qhSheetIn .22s ease' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: '18px 18px 12px', flex: 'none' }}>
        <div><div style={{ fontSize: 18, fontWeight: 700, letterSpacing: '-0.01em' }}>Tasks</div><div style={{ fontSize: 12.5, color: T.muted, marginTop: 2 }}>{todayCount()} due today or overdue</div></div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <Hover as="button" onClick={() => { onClose(); nav.go('tasks'); requestIntent('newTask'); }} style={{ display: 'flex', alignItems: 'center', gap: 6, height: 32, padding: '0 12px', background: '#007AFF', border: 'none', borderRadius: 9, color: '#fff', fontSize: 12.5, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }} hover={{ background: '#0066D6' }}><Icon name="plus" size={14} />New task</Hover>
          <Hover as="button" onClick={onClose} aria-label="Close" style={{ width: 32, height: 32, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'transparent', border: 'none', borderRadius: 8, color: T.muted, cursor: 'pointer' }} hover={{ background: 'rgba(0,0,0,0.06)' }}><Icon name="x" size={17} /></Hover>
        </div>
      </div>
      <div style={{ padding: '0 16px 12px', flex: 'none' }}><SegTabs value={scope} onChange={setScope} tabs={[{ key: 'mine', label: 'Mine' }, { key: 'team', label: 'Team' }]} /></div>
      <div style={{ flex: 1, overflowY: 'auto', padding: '4px 16px 24px' }}>
        {groups.length === 0 && <div style={{ textAlign: 'center', padding: '48px 12px', color: T.faint }}>
          <Icon name="checkCircle" size={28} style={{ color: '#34C759' }} />
          <div style={{ fontSize: 14.5, fontWeight: 650, color: T.muted, marginTop: 10 }}>Nothing due this week</div>
          <div style={{ fontSize: 12.5, marginTop: 4 }}>Plan your next follow-up so it doesn’t slip.</div>
          <Hover as="button" onClick={() => { onClose(); nav.go('tasks'); requestIntent('newTask'); }} style={{ marginTop: 14, height: 34, padding: '0 14px', borderRadius: 9, border: 'none', background: '#007AFF', color: '#fff', fontSize: 13, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }} hover={{ background: '#0066D6' }}>New task</Hover>
        </div>}
        {groups.map((g) => <div key={g.k} style={{ marginBottom: 16 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 4px' }}><span style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.04em', textTransform: 'uppercase', color: g.color }}>{g.label}</span><span style={{ fontSize: 11, fontWeight: 600, color: T.faint }}>{g.items.length}</span></div>
          {g.items.map((t) => { const di = dueInfo(t); return <div key={t.id} data-drawer-task={t.id} style={{ display: 'flex', alignItems: 'flex-start', gap: 11, padding: 'var(--qh-row-py, 11px) 12px', marginBottom: 7, background: '#fff', border: `1px solid ${T.border}`, borderRadius: 12 }}>
            <span style={{ marginTop: 1 }}><CheckCircle done={false} onClick={() => complete(t)} /></span>
            <button onClick={() => open(t.id)} style={{ flex: 1, minWidth: 0, textAlign: 'left', border: 'none', background: 'transparent', padding: 0, cursor: 'pointer', fontFamily: 'inherit' }}>
              <div style={{ fontSize: 13, fontWeight: 600, color: T.text }}>{t.title}</div>
              <div style={{ fontSize: 11.5, color: T.faint, marginTop: 3, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{t.related || 'No related record'}</div>
            </button>
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 6, flex: 'none' }}><span style={{ fontSize: 11, fontWeight: 600, color: di.color }}>{di.label}</span><Avatar name={nameOf(t.assignee)} size={22} /></div>
          </div>; })}
        </div>)}
      </div>
      <div style={{ flex: 'none', padding: '10px 16px', borderTop: `1px solid ${T.hair}` }}>
        <button onClick={() => { onClose(); nav.go('tasks'); }} style={{ width: '100%', height: 34, border: 'none', background: 'transparent', color: '#007AFF', fontSize: 13, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}>Open all tasks</button>
      </div>
    </aside>
  </>;
}

export default TaskDrawer;
