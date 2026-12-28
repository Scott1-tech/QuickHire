import React from 'react';
import { MY_ID } from '../shell/session';
import { Hover } from '../lib/dc';
import {
  T, Icon, Btn, SegTabs, FilterSelect, Menu, MenuItem, TagChip, Avatar,
  STATUS, STATUS_ORDER, PRIORITY, PRIORITY_ORDER, SOURCE, dueInfo, iso, addDays,
  TasksCtx, useToasts, ToastHost, setStatusRegistry, setColumnsRegistry, deriveMeta,
} from './lib';
import { carrierNames, taskFields, WorkloadView } from './ExtraFields';
import { blockers, freedBy, tasksCsv } from './extras';
import { downloadCsv } from '../insights/TeamView';
import { FieldsTab } from '../pipes/Customize';
import { Modal } from '../esign/ui';
import { isManager } from '../shell/session';
import { Automations } from '../auto/Automations';
import { SEED_TASKS, TEMPLATES, PEOPLE, TAGS, ME, nameOf } from './data';
import { ListView, BoardView, CalendarView, TimelineView, MyWorkView } from './views';
import { TaskDetail, NewTaskModal, TemplatesDrawer } from './components';
import { subscribeTasks, subscribeWithdrawn } from './bus';
import { loadTasks, saveTasks, subscribeRemoteTasks } from './persist';
import { syncTaskCompletion } from './sync';
import { usePersistentState } from '../shell/prefs';
import { useIntent } from '../shell/intents';
import { Older } from '../shell/Older';
import { showUndo } from '../shell/undo';
import { svc as shellSvc } from '../shell/store';
import { useViewportWidth } from '../pipes/ui';

const EMPTY_FILTERS = { search: '', assignee: '', status: '', priority: '', due: '', carrier: '', related: '', source: '', tags: [] as string[] };

function applyFilters(tasks: any[], f: any, savedView: string, me: any) {
  return tasks.filter((t) => {
    if (savedView === 'me' && t.assignee !== me.initials) return false;
    if (savedView === 'overdue' && !(dueInfo(t).group === 'overdue' && t.status !== 'complete')) return false;
    if (savedView === 'today' && dueInfo(t).group !== 'today') return false;
    if (savedView === 'waiting' && t.status !== 'waiting') return false;
    if (savedView === 'compliance' && !(t.source === 'compliance' || t.tags.includes('Compliance'))) return false;
    if (savedView === 'docusign' && !(t.source === 'docusign' || t.tags.some((x: string) => x === 'e-Signature' || x === 'DocuSign'))) return false;
    if (savedView === 'carrier' && !(t.relatedType === 'carrier' || t.source === 'carrier' || t.tags.includes('Carrier Setup'))) return false;
    if (f.search) { const q = f.search.toLowerCase(); if (!(t.title.toLowerCase().includes(q) || (t.related || '').toLowerCase().includes(q) || (t.carrier || '').toLowerCase().includes(q))) return false; }
    if (f.assignee && t.assignee !== f.assignee) return false;
    if (f.status && t.status !== f.status) return false;
    if (f.priority && t.priority !== f.priority) return false;
    if (f.due && dueInfo(t).group !== f.due) return false;
    if (f.carrier && t.carrier !== f.carrier) return false;
    if (f.related && t.relatedType !== f.related) return false;
    if (f.source && t.source !== f.source) return false;
    if (f.tags.length && !f.tags.some((tg: string) => t.tags.includes(tg))) return false;
    return true;
  });
}

const VIEWS = ['list', 'board', 'calendar', 'timeline', 'mywork', 'workload', 'automations'];

export default function TasksWorkspace() {
  // remembered between visits: view, saved view, grouping and filters
  const [view, setView] = usePersistentState('qh_tasks_view_v1', 'list', (v) => VIEWS.includes(v));
  const [savedView, setSavedView] = usePersistentState('qh_tasks_saved_v1', 'all', (v) => typeof v === 'string');
  const [grouping, setGrouping] = usePersistentState('qh_tasks_group_v1', 'due', (v) => ['due', 'status', 'assignee', 'carrier', 'none'].includes(v));
  const [filters, setFilters] = usePersistentState<any>('qh_tasks_filters_v1', { ...EMPTY_FILTERS }, (v) => v && typeof v === 'object' && Array.isArray(v.tags));
  const [tasks, setTasks] = React.useState<any[]>(() => loadTasks());
  const tasksRef = React.useRef(tasks); tasksRef.current = tasks;
  const vw = useViewportWidth();
  const narrow = vw < 760;
  const [selected, setSelected] = React.useState<Set<string>>(new Set());
  const [detailId, setDetailId] = React.useState<string | null>(null);
  const [newOpen, setNewOpen] = React.useState(false);
  const [newInit, setNewInit] = React.useState<any>(null);
  const [fieldsOpen, setFieldsOpen] = React.useState(false);
  const [tplOpen, setTplOpen] = React.useState(false);
  const [columns, setColumns] = React.useState<any[]>(STATUS_ORDER.map((k) => ({ key: k, label: STATUS[k].label, color: STATUS[k].dot })));
  const { toasts, toast } = useToasts();

  // configurable columns drive status labels/colors everywhere
  const statusMeta = React.useCallback((key: string) => {
    const c = columns.find((x) => x.key === key);
    if (STATUS[key]) { if (c && c.color !== STATUS[key].dot) return deriveMeta(key, c.label || STATUS[key].label, c.color); return { key, ...STATUS[key], label: c ? c.label : STATUS[key].label }; }
    return deriveMeta(key, c ? c.label : key, c ? c.color : '#8E8E93');
  }, [columns]);
  setStatusRegistry(statusMeta);
  setColumnsRegistry(columns);
  const openNew = (init: any = null) => { setNewInit(init); setNewOpen(true); };
  const addColumn = () => setColumns((cs) => [...cs, { key: 'col' + Date.now(), label: 'New Status', color: '#5856D6' }]);
  const renameColumn = (key: string, label: string) => setColumns((cs) => cs.map((c) => c.key === key ? { ...c, label } : c));
  const recolorColumn = (key: string, color: string) => setColumns((cs) => cs.map((c) => c.key === key ? { ...c, color } : c));
  const removeColumn = (key: string) => {
    const cs = columns;
    if (cs.length <= 1) return;
    const idx = cs.findIndex((c) => c.key === key); if (idx < 0) return;
    const fallback = cs[idx === 0 ? 1 : idx - 1].key;
    const moved = tasksRef.current.filter((t) => t.status === key).map((t) => t.id);
    setTasks((ts) => ts.map((t) => t.status === key ? { ...t, status: fallback } : t));
    setColumns(cs.filter((c) => c.key !== key));
    showUndo(`Column “${cs[idx].label}” removed${moved.length ? ` · ${moved.length} task${moved.length === 1 ? '' : 's'} moved` : ''}`, () => {
      setColumns((now) => { const next = now.filter((c) => c.key !== key); next.splice(Math.min(idx, next.length), 0, cs[idx]); return next; });
      setTasks((ts) => ts.map((t) => moved.includes(t.id) ? { ...t, status: key } : t));
    }, { kind: 'warning' });
  };

  const setF = (patch: any) => setFilters((s: any) => ({ ...s, ...patch }));
  const mkAct = (text: string) => ({ id: 'a' + Date.now() + Math.random(), who: ME.name, text, time: iso(new Date()) });

  /** Completion is mirrored onto the linked driver/lead timeline (and clears its next step). */
  const completion = (t: any, done: boolean) => {
    if (done) freedBy(t, tasksRef.current).forEach((x) => toast(`“${x.title}” can start now`, 'info'));
    const rec = syncTaskCompletion(t, done);
    if (done) showUndo(rec ? `Completed · logged on ${rec.name}’s timeline` : 'Task completed', () => ctxRef.current?.toggleComplete(t.id, true));
    return rec;
  };
  const ctxRef = React.useRef<any>(null);
  const ctx = React.useMemo(() => ({
    me: ME,
    openTask: (id: string) => setDetailId(id),
    closeTask: () => setDetailId(null),
    toast,
    updateTask: (id: string, patch: any) => {
      const prev = tasksRef.current.find((t) => t.id === id);
      setTasks((ts) => ts.map((t) => {
        if (t.id !== id) return t;
        const act: any[] = [];
        if (patch.status && patch.status !== t.status) act.push(mkAct('set status to ' + statusMeta(patch.status).label));
        if (patch.priority && patch.priority !== t.priority) act.push(mkAct('set priority to ' + PRIORITY[patch.priority].label));
        if ('due' in patch && patch.due !== t.due) act.push(mkAct('changed the due date'));
        if (patch.assignee && patch.assignee !== t.assignee) act.push(mkAct('reassigned to ' + nameOf(patch.assignee)));
        return { ...t, ...patch, activity: [...t.activity, ...act] };
      }));
      if (prev && patch.status && patch.status !== prev.status && (patch.status === 'complete' || prev.status === 'complete')) completion({ ...prev, ...patch }, patch.status === 'complete');
    },
    toggleComplete: (id: string, silent = false) => {
      const t = tasksRef.current.find((x) => x.id === id); if (!t) return;
      const done = t.status !== 'complete';
      const wait = done ? blockers(t, tasksRef.current) : []; if (wait.length) { toast(`Finish “${wait[0].title}” first, or stop waiting for it in the task`, 'warning'); return; }
      setTasks((ts) => ts.map((x) => x.id === id ? { ...x, status: done ? 'complete' : 'todo', activity: [...x.activity, mkAct(done ? 'completed this task' : 'reopened this task')] } : x));
      if (silent) syncTaskCompletion(t, done); else completion(t, done);
    },
    deleteTask: (id: string) => {
      const idx = tasksRef.current.findIndex((t) => t.id === id); const t = tasksRef.current[idx]; if (!t) return;
      setTasks((ts) => ts.filter((x) => x.id !== id)); setDetailId((d) => (d === id ? null : d));
      showUndo(`Task deleted — ${t.title}`, () => setTasks((ts) => { if (ts.some((x) => x.id === id)) return ts; const next = ts.slice(); next.splice(Math.min(idx, next.length), 0, t); return next; }), { kind: 'warning' });
    },
    duplicateTask: (id: string) => setTasks((ts) => { const t = ts.find((x) => x.id === id); if (!t) return ts; const copy = { ...t, id: 'tk' + Date.now(), title: t.title + ' (copy)', status: 'todo', activity: [mkAct('created this task')] }; toast('Task duplicated', 'success'); return [...ts, copy]; }),
    addComment: (id: string, text: string, mentions: string[] = []) => {
      setTasks((ts) => ts.map((t) => t.id === id ? { ...t, comments: [...t.comments, { id: 'm' + Date.now(), author: ME.name, text, time: iso(new Date()), mentions, replies: [] }], activity: [...t.activity, mkAct('added a comment')] } : t));
    },
    addReply: (taskId: string, commentId: string, text: string, mentions: string[] = []) => {
      setTasks((ts) => ts.map((t) => t.id === taskId ? { ...t, comments: t.comments.map((c: any) => c.id === commentId ? { ...c, replies: [...(c.replies || []), { id: 'r' + Date.now(), author: ME.name, text, time: iso(new Date()), mentions }] } : c), activity: [...t.activity, mkAct('replied to a comment')] } : t));
    },
  }), [toast, statusMeta]); // eslint-disable-line react-hooks/exhaustive-deps
  ctxRef.current = ctx;

  const filtered = React.useMemo(() => applyFilters(tasks, filters, savedView, ME), [tasks, filters, savedView]);
  const detailTask = detailId ? tasks.find((t) => t.id === detailId) : null;

  // keyboard: N for new task
  React.useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || (el as any).isContentEditable)) return;
      if ((e.key === 'n' || e.key === 'N') && !e.metaKey && !e.ctrlKey && !e.altKey) { e.preventDefault(); openNew(); }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);

  // tasks pushed by integrations (RingCentral / Email / FMCSA)
  React.useEffect(() => subscribeTasks((t: any) => { setTasks((ts) => (ts.some((x) => x.id === t.id) ? ts : [t, ...ts])); }), []);
  // …and withdrawn again when the action that pushed them is undone
  React.useEffect(() => subscribeWithdrawn((ids) => setTasks((ts) => ts.filter((t) => !ids.includes(t.id)))), []);
  // a teammate (or another tab) changed the list
  React.useEffect(() => subscribeRemoteTasks((list) => setTasks(list)), []);
  // persist every change so completions and edits survive navigation and reloads
  React.useEffect(() => { saveTasks(tasks); }, [tasks]);
  // deep links (palette / onboarding / My day "New task") and the global C shortcut
  useIntent('newTask', () => openNew());
  useIntent('create', () => openNew());
  useIntent('openTask', (id: string) => { if (tasksRef.current.some((t) => t.id === id)) setDetailId(id); });

  const createTask = (data: any) => {
    const t = { id: 'tk' + Date.now(), title: data.title, description: data.description || '', status: data.status || 'todo', assignee: data.assignee || MY_ID, priority: data.priority || 'normal', due: data.due || null, start: null, relatedType: data.relatedType || null, related: data.related || null, carrier: data.carrier || null, ...(data.recordId ? { recordKind: data.recordKind, recordId: data.recordId } : {}), ...(data.repeat ? { repeat: data.repeat } : {}), source: 'manual', tags: data.tags || [], checklist: data.checklist || [], subtasks: [], comments: [], attachments: [], watching: false, createdBy: ME.name, createdDate: iso(new Date()), activity: [mkAct('created this task')] };
    setTasks((ts) => [t, ...ts]); setNewOpen(false); toast('Task created', 'success'); setDetailId(t.id);
    shellSvc.logActivity('task', `Task created — ${t.title}`, t.related ? `Related to ${t.related}` : '');
  };
  const useTemplate = (tpl: any) => {
    const t = { id: 'tk' + Date.now(), title: tpl.name, description: '', status: 'todo', assignee: tpl.assignee, priority: 'normal', due: null, start: null, relatedType: null, related: null, carrier: null, source: 'manual', tags: [tpl.category].filter((c) => TAGS.includes(c)), checklist: tpl.checklist.map((c: string, i: number) => ({ id: 'c' + i, text: c, done: false })), subtasks: [], comments: [], attachments: [], watching: false, createdBy: ME.name, createdDate: iso(new Date()), activity: [mkAct('created this task from a template')] };
    setTasks((ts) => [t, ...ts]); setTplOpen(false); toast('Task created from template', 'success'); setDetailId(t.id);
    shellSvc.logActivity('task', `Task created — ${t.title}`, 'From a template');
  };

  // selection helpers
  const toggleSel = (id: string) => setSelected((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const toggleMany = (ids: string[], on: boolean) => setSelected((s) => { const n = new Set(s); ids.forEach((id) => (on ? n.add(id) : n.delete(id))); return n; });
  const clearSel = () => setSelected(new Set());
  const bulk = (patch: any, msg: string) => {
    const before = tasksRef.current.filter((t) => selected.has(t.id));
    setTasks((ts) => ts.map((t) => selected.has(t.id) ? { ...t, ...patch } : t));
    if (patch.status === 'complete') before.filter((t) => t.status !== 'complete').forEach((t) => syncTaskCompletion(t, true));
    const prev = new Map(before.map((t) => [t.id, t]));
    showUndo(msg, () => setTasks((ts) => ts.map((t) => prev.get(t.id) || t)));
    clearSel();
  };
  const bulkDelete = () => {
    const snapshot = tasksRef.current.slice(); const n = selected.size;
    setTasks((ts) => ts.filter((t) => !selected.has(t.id)));
    showUndo(`${n} task${n === 1 ? '' : 's'} deleted`, () => setTasks(snapshot), { kind: 'warning' });
    clearSel();
  };

  const counts = {
    all: tasks.length,
    me: tasks.filter((t) => t.assignee === ME.initials).length,
    overdue: tasks.filter((t) => dueInfo(t).group === 'overdue' && t.status !== 'complete').length,
    today: tasks.filter((t) => dueInfo(t).group === 'today').length,
    waiting: tasks.filter((t) => t.status === 'waiting').length,
  } as any;

  const savedViews = [
    { key: 'all', label: 'All Tasks' }, { key: 'me', label: 'Assigned to Me' }, { key: 'overdue', label: 'Overdue' },
    { key: 'today', label: 'Due Today' }, { key: 'waiting', label: 'Waiting' }, { key: 'compliance', label: 'Compliance' },
    { key: 'docusign', label: 'e-Signature' }, { key: 'carrier', label: 'Carrier Setup' },
  ];

  const tabs = [
    { key: 'list', label: 'List', icon: 'list' }, { key: 'board', label: 'Board', icon: 'columns' },
    { key: 'calendar', label: 'Calendar', icon: 'calendar' }, { key: 'timeline', label: 'Timeline', icon: 'gantt' },
    { key: 'mywork', label: 'My Work', icon: 'user' }, { key: 'workload', label: 'Workload', icon: 'users' }, { key: 'automations', label: 'Automations', icon: 'zap' },
  ];

  const showFilters = ['list', 'board', 'calendar', 'timeline'].includes(view);
  const anyFilter = filters.search || filters.assignee || filters.status || filters.priority || filters.due || filters.carrier || filters.related || filters.source || filters.tags.length || savedView !== 'all';

  const clearFilters = () => { setFilters({ ...EMPTY_FILTERS }); setSavedView('all'); };
  const filterCount = ['assignee', 'status', 'priority', 'due', 'carrier', 'related', 'source'].filter((k) => filters[k]).length + (filters.tags.length ? 1 : 0);
  const [filtersOpen, setFiltersOpen] = React.useState(false);
  const EmptyState = ({ icon, title, text }: any) => (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '64px 20px', textAlign: 'center' }}>
      <span style={{ width: 56, height: 56, borderRadius: 16, background: '#F2F2F7', color: T.faint, display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: 16 }}><Icon name={icon} size={26} /></span>
      <div style={{ fontSize: 17, fontWeight: 650, marginBottom: 6 }}>{title}</div>
      <div style={{ fontSize: 13.5, color: T.muted, maxWidth: 360, marginBottom: 18 }}>{text}</div>
      {anyFilter ? <Btn variant="secondary" icon="x" onClick={clearFilters}>Clear filters</Btn> : <Btn variant="primary" icon="plus" onClick={() => openNew()}>New Task</Btn>}
    </div>
  );

  let content: React.ReactNode;
  if (view === 'automations') content = <Automations />;
  else if (view === 'workload') content = <WorkloadView tasks={tasks} onOpen={(who) => { setSavedView('all'); setFilters({ ...EMPTY_FILTERS, assignee: who }); setView('list'); }} />;
  else if (view === 'mywork') content = <MyWorkView tasks={filtered} me={ME} />;
  else if (filtered.length === 0) content = <div style={{ background: '#fff', border: `1px solid ${T.border}`, borderRadius: 14 }}>{anyFilter
    ? <EmptyState icon="filter" title="No tasks match these filters" text="Try a different saved view, or clear the filters to see every task." />
    : <EmptyState icon="listChecks" title="No tasks yet" text="Create a task or start from a template to track recruiting and compliance work." />}</div>;
  else if (view === 'list') content = <ListView tasks={filtered} grouping={grouping} selected={selected} onToggle={toggleSel} onToggleMany={toggleMany} />;
  else if (view === 'board') content = <BoardView tasks={filtered} columns={columns} onAdd={addColumn} onRename={renameColumn} onRecolor={recolorColumn} onRemove={removeColumn} onAddTask={(status: string) => openNew({ status })} />;
  else if (view === 'calendar') content = <CalendarView tasks={filtered} />;
  else if (view === 'timeline') content = <TimelineView tasks={filtered} />;

  return <TasksCtx.Provider value={ctx}>
    <div style={{ minHeight: '100%', background: T.bg }}>
      {/* page header */}
      <div style={{ padding: narrow ? '18px 16px 0' : '24px 28px 0' }}>
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' }}>
          <div style={{ minWidth: 0, flex: '1 1 260px' }}>
            <h1 style={{ margin: 0, fontSize: narrow ? 24 : 28, fontWeight: 700, letterSpacing: '-0.02em' }}>Tasks</h1>
            <p style={{ margin: '6px 0 0', fontSize: 14, color: T.muted }}>Recruiting, compliance, carrier setup and follow-up work.</p>
          </div>
          <div style={{ display: 'flex', gap: 8, flex: 'none' }}>
            <Btn variant="secondary" icon="listChecks" title="Templates" aria-label="Templates" onClick={() => setTplOpen(true)} style={narrow ? { width: 36, padding: 0, justifyContent: 'center' } : undefined}>{narrow ? null : 'Templates'}</Btn>
            <Menu align="right" width={210} trigger={<Btn variant="secondary" title="More" aria-label="More" style={{ width: 36, padding: 0, justifyContent: 'center', color: T.muted }}><Icon name="more" size={18} /></Btn>}>
              {(close: any) => <>
                <MenuItem icon="zap" label="Automations" onClick={() => { setView('automations'); close(); }} />
                <MenuItem icon="download" label="Export to spreadsheet" onClick={() => { downloadCsv('quickhire-tasks.csv', tasksCsv(filtered, nameOf, taskFields())); toast(`${filtered.length} task${filtered.length === 1 ? '' : 's'} exported`, 'success'); close(); }} />
                {isManager && <MenuItem icon="settings" label="Your own fields" onClick={() => { setFieldsOpen(true); close(); }} />}
              </>}
            </Menu>
            <Btn variant="primary" icon="plus" onClick={() => openNew()} title="New task (N)">New Task</Btn>
          </div>
        </div>

        {/* tabs + group-by */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, margin: '18px 0 14px', flexWrap: 'wrap' }}>
          <div style={{ maxWidth: '100%', overflowX: 'auto' }}><SegTabs value={view} onChange={setView} tabs={tabs} /></div>
          <div style={{ flex: 1 }} />
          {view === 'list' && <Menu align="right" width={190} trigger={<Hover as="button" style={{ display: 'inline-flex', alignItems: 'center', gap: 7, height: 34, padding: '0 12px', borderRadius: 10, border: `1px solid rgba(0,0,0,0.10)`, background: '#fff', color: '#3a3a3c', fontSize: 13, fontWeight: 600, cursor: 'pointer' }} hover={{ borderColor: 'rgba(0,0,0,0.18)' }}><Icon name="layout" size={15} />Group: {({ status: 'Status', due: 'Due Date', assignee: 'Assignee', carrier: 'Carrier', none: 'None' } as any)[grouping]}<Icon name="chevronDown" size={14} /></Hover>}>
            {(close: any) => [['due', 'Due Date'], ['status', 'Status'], ['assignee', 'Assignee'], ['carrier', 'Carrier'], ['none', 'No grouping']].map(([k, l]) => <MenuItem key={k} label={l} onClick={() => { setGrouping(k); close(); }} trailing={grouping === k ? <Icon name="check" size={14} style={{ color: '#007AFF' }} /> : null} />)}
          </Menu>}
        </div>

        {/* saved views */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: narrow ? 'nowrap' : 'wrap', overflowX: narrow ? 'auto' : 'visible', marginBottom: 12, paddingBottom: narrow ? 2 : 0 }}>
          {savedViews.map((s) => { const on = savedView === s.key; const c = counts[s.key]; return (
            <Hover as="button" key={s.key} onClick={() => setSavedView(s.key)} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, height: 30, padding: '0 12px', borderRadius: 999, border: on ? '1px solid #007AFF' : `1px solid rgba(0,0,0,0.10)`, background: on ? 'rgba(0,122,255,0.08)' : '#fff', color: on ? '#007AFF' : '#3a3a3c', fontSize: 12.5, fontWeight: 600, cursor: 'pointer', flex: 'none', whiteSpace: 'nowrap' }} hover={on ? {} : { background: 'rgba(0,0,0,0.03)' }}>
              {s.label}{c != null && <span style={{ opacity: 0.7 }}>{c}</span>}
            </Hover>); })}
        </div>

        {/* filters */}
        {showFilters && <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 16 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, height: 34, padding: '0 12px', background: '#fff', border: `1px solid rgba(0,0,0,0.10)`, borderRadius: 10, width: narrow ? 'auto' : 240, flex: narrow ? '1 1 0' : 'none', minWidth: 0, boxSizing: 'border-box' }}>
            <Icon name="search" size={15} style={{ color: T.faint }} />
            <input data-qh-search value={filters.search} onChange={(e) => setF({ search: e.target.value })} onKeyDown={(e) => { if (e.key === 'Escape' && filters.search) { e.preventDefault(); setF({ search: '' }); } }} placeholder="Search tasks" aria-label="Search tasks" style={{ flex: 1, minWidth: 0, border: 'none', outline: 'none', fontSize: 13, fontFamily: 'inherit', background: 'transparent' }} />
            {!narrow && !filters.search && <kbd title="Press / to search" style={{ fontSize: 10.5, fontWeight: 600, color: T.faint, border: `1px solid ${T.hair}`, borderRadius: 5, padding: '0 5px', fontFamily: 'inherit' }}>/</kbd>}
          </div>
          {narrow && <Hover as="button" onClick={() => setFiltersOpen((o) => !o)} aria-expanded={filtersOpen} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, height: 34, padding: '0 12px', borderRadius: 10, border: `1px solid ${filterCount ? 'rgba(0,122,255,0.4)' : 'rgba(0,0,0,0.10)'}`, background: filterCount ? 'rgba(0,122,255,0.06)' : '#fff', color: filterCount ? '#0066CC' : '#3a3a3c', fontSize: 13, fontWeight: 600, cursor: 'pointer', flex: 'none' }} hover={{ borderColor: 'rgba(0,0,0,0.18)' }}><Icon name="filter" size={14} />Filters{filterCount ? ` · ${filterCount}` : ''}</Hover>}
          {(!narrow || filtersOpen) && <><FilterSelect icon="user" label="Assignee" value={filters.assignee} onChange={(v: string) => setF({ assignee: v })} options={[{ value: '', label: 'Anyone' }, ...PEOPLE.map((p) => ({ value: p.initials, label: p.name }))]} />
          <FilterSelect icon="circle" label="Status" value={filters.status} onChange={(v: string) => setF({ status: v })} options={[{ value: '', label: 'Any status' }, ...columns.map((c) => ({ value: c.key, label: c.label }))]} />
          <FilterSelect icon="flag" label="Priority" value={filters.priority} onChange={(v: string) => setF({ priority: v })} options={[{ value: '', label: 'Any priority' }, ...PRIORITY_ORDER.map((k) => ({ value: k, label: PRIORITY[k].label }))]} />
          <FilterSelect icon="calendar" label="Due" value={filters.due} onChange={(v: string) => setF({ due: v })} options={[{ value: '', label: 'Any due' }, { value: 'overdue', label: 'Overdue' }, { value: 'today', label: 'Today' }, { value: 'tomorrow', label: 'Tomorrow' }, { value: 'week', label: 'This Week' }, { value: 'later', label: 'Later' }, { value: 'none', label: 'No Due Date' }]} />
          <FilterSelect icon="building" label="Carrier" value={filters.carrier} onChange={(v: string) => setF({ carrier: v })} options={[{ value: '', label: 'Any carrier' }, ...carrierNames().map((c) => ({ value: c, label: c }))]} />
          <FilterSelect icon="link" label="Related" value={filters.related} onChange={(v: string) => setF({ related: v })} options={[{ value: '', label: 'Any type' }, { value: 'candidate', label: 'Candidate' }, { value: 'driver', label: 'Driver' }, { value: 'carrier', label: 'Carrier' }, { value: 'truck', label: 'Truck' }, { value: 'document', label: 'Document' }, { value: 'docusign', label: 'e-Signature' }]} />
          <FilterSelect icon="zap" label="Source" value={filters.source} onChange={(v: string) => setF({ source: v })} options={[{ value: '', label: 'Any source' }, ...Object.keys(SOURCE).map((k) => ({ value: k, label: SOURCE[k].label }))]} />
          <Menu width={200} trigger={<Hover as="div" style={{ display: 'inline-flex', alignItems: 'center', gap: 7, height: 34, padding: '0 12px', borderRadius: 10, border: `1px solid ${filters.tags.length ? 'rgba(0,122,255,0.4)' : 'rgba(0,0,0,0.10)'}`, background: filters.tags.length ? 'rgba(0,122,255,0.06)' : '#fff', color: filters.tags.length ? '#0066CC' : '#3a3a3c', fontSize: 13, fontWeight: 600, cursor: 'pointer' }} hover={{ borderColor: 'rgba(0,0,0,0.18)' }}><Icon name="tag" size={15} />{filters.tags.length ? `${filters.tags.length} tags` : 'Tags'}<Icon name="chevronDown" size={14} /></Hover>}>
            {() => TAGS.map((tg) => { const on = filters.tags.includes(tg); return <MenuItem key={tg} label={tg} onClick={() => setF({ tags: on ? filters.tags.filter((x: string) => x !== tg) : [...filters.tags, tg] })} trailing={on ? <Icon name="check" size={14} style={{ color: '#007AFF' }} /> : null} />; })}
          </Menu></>}
          {anyFilter && <Hover as="button" onClick={clearFilters} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, height: 34, padding: '0 11px', borderRadius: 10, border: 'none', background: 'transparent', color: '#C62820', fontSize: 13, fontWeight: 600, cursor: 'pointer' }} hover={{ background: 'rgba(255,59,48,0.06)' }}><Icon name="x" size={14} />Clear</Hover>}
        </div>}
      </div>

      {/* bulk action bar */}
      {selected.size > 0 && <div style={{ position: 'sticky', top: 0, zIndex: 40, padding: narrow ? '0 16px' : '0 28px', marginBottom: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 10, padding: '10px 16px', background: '#1D1D1F', borderRadius: 12, boxShadow: '0 8px 24px rgba(0,0,0,0.18)', animation: 'qhSlideUp .2s ease' }}>
          <span style={{ fontSize: 13, fontWeight: 600, color: '#fff' }}>{selected.size} selected</span>
          <div style={{ flex: 1 }} />
          {[
            ['Complete', () => bulk({ status: 'complete' }, `${selected.size} tasks completed`)],
          ].map(([l, fn]: any) => <button key={l} onClick={fn} style={{ height: 30, padding: '0 12px', fontSize: 12.5, fontWeight: 600, color: '#1D1D1F', background: '#fff', border: 'none', borderRadius: 8, cursor: 'pointer' }}>{l}</button>)}
          <Menu align="right" width={180} trigger={<button style={{ height: 30, padding: '0 12px', fontSize: 12.5, fontWeight: 600, color: '#fff', background: 'rgba(255,255,255,0.14)', border: 'none', borderRadius: 8, cursor: 'pointer' }}>Status</button>}>
            {(close: any) => columns.map((c) => <MenuItem key={c.key} label={c.label} onClick={() => { bulk({ status: c.key }, `Status changed for ${selected.size} tasks`); close(); }} />)}
          </Menu>
          <Menu align="right" width={200} trigger={<button style={{ height: 30, padding: '0 12px', fontSize: 12.5, fontWeight: 600, color: '#fff', background: 'rgba(255,255,255,0.14)', border: 'none', borderRadius: 8, cursor: 'pointer' }}>Assign</button>}>
            {(close: any) => PEOPLE.map((p) => <Hover key={p.initials} as="button" onClick={() => { bulk({ assignee: p.initials }, `Assigned ${selected.size} tasks to ${p.name}`); close(); }} style={{ display: 'flex', alignItems: 'center', gap: 9, width: '100%', height: 34, padding: '0 10px', border: 'none', background: 'transparent', borderRadius: 8, cursor: 'pointer', fontSize: 13 }} hover={{ background: 'rgba(0,0,0,0.05)' }}><Avatar name={p.name} size={22} />{p.name}</Hover>)}
          </Menu>
          <Menu align="right" width={180} trigger={<button style={{ height: 30, padding: '0 12px', fontSize: 12.5, fontWeight: 600, color: '#fff', background: 'rgba(255,255,255,0.14)', border: 'none', borderRadius: 8, cursor: 'pointer' }}>Due date</button>}>
            {(close: any) => [['Today', 0], ['Tomorrow', 1], ['Next week', 7], ['No date', null]].map(([l, n]: any) => <MenuItem key={l} label={l} onClick={() => { bulk({ due: n === null ? null : iso(addDays(new Date(), n)) }, `Due date set for ${selected.size} tasks`); close(); }} />)}
          </Menu>
          <Menu align="right" width={160} trigger={<button style={{ height: 30, padding: '0 12px', fontSize: 12.5, fontWeight: 600, color: '#fff', background: 'rgba(255,255,255,0.14)', border: 'none', borderRadius: 8, cursor: 'pointer' }}>Priority</button>}>
            {(close: any) => PRIORITY_ORDER.map((k) => <MenuItem key={k} label={PRIORITY[k].label} onClick={() => { bulk({ priority: k }, `Priority changed for ${selected.size} tasks`); close(); }} />)}
          </Menu>
          <button onClick={bulkDelete} style={{ height: 30, padding: '0 12px', fontSize: 12.5, fontWeight: 600, color: '#fff', background: 'rgba(255,59,48,0.9)', border: 'none', borderRadius: 8, cursor: 'pointer' }}>Delete</button>
          <button onClick={clearSel} style={{ width: 30, height: 30, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', color: '#fff', background: 'rgba(255,255,255,0.14)', border: 'none', borderRadius: 8, cursor: 'pointer' }}><Icon name="x" size={15} /></button>
        </div>
      </div>}

      {/* view content */}
      <div style={{ padding: narrow ? '0 16px 88px' : '0 28px 64px' }}>{content}{(showFilters || view === 'mywork') && <Older c="tasks.items" q={view === 'mywork' ? '' : filters.search} what="tasks" />}</div>
    </div>

    {detailTask && <TaskDetail task={detailTask} onClose={() => setDetailId(null)} />}
    {newOpen && <NewTaskModal initial={newInit} columns={columns} onClose={() => { setNewOpen(false); setNewInit(null); }} onCreate={createTask} />}
    {tplOpen && <TemplatesDrawer templates={TEMPLATES} onClose={() => setTplOpen(false)} onUse={useTemplate} />}
    <ToastHost toasts={toasts} />
    {fieldsOpen && <Modal title="Your own task fields" subtitle="They appear on every task, for the whole team." onClose={() => setFieldsOpen(false)}><FieldsTab id="tasks" intro="" /></Modal>}
  </TasksCtx.Provider>;
}
