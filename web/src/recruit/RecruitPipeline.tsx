/* Recruiting pipeline page: owns filters, selection and the open lead; each view
   renders the same filtered leads. Moving a lead never contacts the driver. */
import { activeMembers, memberOptions, meId } from '../team/store';
import React from 'react';
import { Hover } from '../lib/dc';
import { T, Icon, useToasts, ToastHost, SegTabs } from '../tasks/lib';
import { Select, primaryBtn, ghostBtn } from '../esign/ui';
import { RecruitDashboard, RecruitReports, RecruitArchive, RecruitAutomations } from './views';
import { LeadProfile } from './LeadProfile';
import { Kanban } from './Kanban';
import { ActivityBoard, LeadCalendar, LeadList } from './otherViews';
import { RecruitModals } from './modals';
import { useRecruit, svc, owner, SOURCES, SCORE_META, dismissStageNotice, hydrateRemote } from './store';
import { NO_FILTER, PRESETS, Sort, bucketOf, compareBy, isClosed, matches, outcomeOf } from './boardModel';

const VIEW_KEY = 'qh_recruit_view';
const VIEWS = [{ key: 'kanban', label: 'Kanban', icon: 'columns' }, { key: 'list', label: 'List', icon: 'list' }, { key: 'activities', label: 'Activities', icon: 'listChecks' }, { key: 'calendar', label: 'Calendar', icon: 'calendar' }];
const PAGES = [{ key: 'board', label: 'Leads', icon: 'columns' }, { key: 'dashboard', label: 'Dashboard', icon: 'layout' }, { key: 'reports', label: 'Reports', icon: 'barChart' }, { key: 'archive', label: 'Archive', icon: 'ban' }, { key: 'automations', label: 'Automations', icon: 'zap' }];
const SORTS: Record<string, Sort> = { created: { key: 'created', dir: -1 }, score: { key: 'score', dir: -1 }, activity: { key: 'activity', dir: 1 }, name: { key: 'name', dir: 1 } };
const savedView = () => { try { const v = localStorage.getItem(VIEW_KEY); return VIEWS.some((x) => x.key === v) ? v! : 'kanban'; } catch { return 'kanban'; } };

export default function RecruitPipeline({ go }: { go?: (p: string) => void }) {
  const store = useRecruit();
  const { toasts, toast } = useToasts();
  const [page, setPage] = React.useState('board');
  const [view, setView] = React.useState(savedView);
  const [f, setF] = React.useState(NO_FILTER);
  const [sort, setSort] = React.useState<Sort>(SORTS.created);
  const [picked, setPicked] = React.useState<Set<string>>(new Set());
  const [openId, setOpenId] = React.useState<string | null>(null);
  const [modal, setModal] = React.useState<any>(null);
  // Real intake leads (Meta / Indeed / Zapier / CSV) come from the backend.
  React.useEffect(() => { hydrateRemote(); const t = setInterval(hydrateRemote, 60000); return () => clearInterval(t); }, []);

  const set = (patch: Partial<typeof NO_FILTER>) => setF((x) => ({ ...x, ...patch }));
  const visible = store.leads;
  const active = visible.filter((l: any) => !isClosed(l));
  const leads = visible.filter((l: any) => matches(owner(l.ownerId) ? l : { ...l, ownerId: '' }, f, meId() || 'nobody')).sort(compareBy(sort));
  const selected = new Set<string>(leads.filter((l: any) => picked.has(l.id)).map((l: any) => l.id)); // never act on a hidden lead
  const ids = [...selected];
  const clear = () => setPicked(new Set());
  const toggle = (id: string) => setPicked((s) => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n; });
  const changeView = (v: string) => { setView(v); try { localStorage.setItem(VIEW_KEY, v); } catch { /* private mode */ } };

  const move = (moving: string[], stageName: string) => {
    const todo = moving.filter((id) => { const l = svc.lead(id); return l && l.stageName !== stageName; });
    if (!todo.length) return;
    const outcome = outcomeOf(stageName);
    if (outcome?.decision === 'archived') { setModal({ kind: 'archive', ids: todo }); return; }
    if (outcome && outcome.decision !== 'hired') { setModal({ kind: 'close', ids: todo, decision: outcome.decision }); return; }
    todo.forEach((id) => (outcome ? svc.close(id, 'hired', 'Hired', true) : svc.moveStage(id, stageName)));
    toast(todo.length > 1 ? `${todo.length} leads moved to ${stageName}` : `Moved to ${stageName}`, 'success'); clear();
  };
  const plan = (which: string[]) => setModal({ kind: 'nextAction', ids: which });
  const shared = { leads, selected, toggle, onOpen: setOpenId, move, toast };
  const count = (b: string) => active.filter((l: any) => bucketOf(l) === b).length;

  return <div style={{ position: 'relative', height: '100%', display: 'flex', flexDirection: 'column', background: '#EEF2F4', padding: '18px 20px 0', overflow: 'hidden' }}>
    <ToastHost toasts={toasts} />
    <div style={{ display: 'flex', alignItems: 'center', gap: 12, flex: 'none', flexWrap: 'wrap' }}>
      <h1 style={{ margin: 0, fontSize: 24, fontWeight: 700, letterSpacing: '-0.02em' }}>Hiring Pipeline</h1>
      <SegTabs value={page} onChange={setPage} tabs={PAGES} />
      <div style={{ flex: 1 }} />
      <Hover as="button" onClick={() => setModal({ kind: 'anna' })} style={ghostBtn} hover={{ background: 'rgba(0,0,0,0.04)' }}><Icon name="sparkles" size={15} style={{ color: '#007AFF' }} />Anna intake</Hover>
      <Hover as="button" onClick={() => setModal({ kind: 'settings' })} style={ghostBtn} hover={{ background: 'rgba(0,0,0,0.04)' }}><Icon name="settings" size={15} />Stages</Hover>
      <Hover as="button" onClick={() => setModal({ kind: 'new' })} style={primaryBtn} hover={{ background: '#0066D6' }}><Icon name="plus" size={16} />New Lead</Hover>
    </div>

    {store.syncError && <div role="alert" style={{ marginTop: 12, padding: '9px 12px', borderRadius: 10, background: '#FDE7E5', color: '#B3261E', fontSize: 12.5, fontWeight: 600, flex: 'none' }}>Some lead changes aren't saved to the server yet. Retrying — keep this page open.</div>}

    {store.stageNotice && <div role="status" style={{ marginTop: 12, padding: '9px 12px', borderRadius: 10, background: '#FFF4E0', color: '#7A4B00', fontSize: 12.5, fontWeight: 600, flex: 'none', display: 'flex', gap: 10 }}><span style={{ flex: 1 }}>{store.stageNotice}</span><button onClick={dismissStageNotice} style={{ border: 'none', background: 'none', color: 'inherit', font: 'inherit', textDecoration: 'underline', cursor: 'pointer' }}>OK</button></div>}

    {page !== 'board' ? <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '18px 2px 24px' }}>
      {page === 'dashboard' && <RecruitDashboard onOpen={setOpenId} />}
      {page === 'reports' && <RecruitReports />}
      {page === 'archive' && <RecruitArchive onOpen={setOpenId} toast={toast} />}
      {page === 'automations' && <RecruitAutomations toast={toast} />}
    </div> : <>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 14, flex: 'none', flexWrap: 'wrap' }}>
        <Select value={f.preset} onChange={(preset: string) => set({ preset })} options={PRESETS} style={{ width: 128, height: 36 }} />
        <div style={{ position: 'relative', width: 230 }}>
          <span style={{ position: 'absolute', left: 11, top: 10, color: T.faint }}><Icon name="search" size={16} /></span>
          <input aria-label="Search leads" value={f.q} onChange={(e) => set({ q: e.target.value })} placeholder="Name, phone, email, location" style={{ width: '100%', boxSizing: 'border-box', height: 36, borderRadius: 10, border: `1px solid ${T.border}`, padding: '0 12px 0 34px', fontSize: 13 }} />
        </div>
        <Select value={f.source} onChange={(source: string) => set({ source })} options={[{ value: 'all', label: 'All sources' }, ...SOURCES.map((s) => ({ value: s.key, label: s.label }))]} style={{ width: 142, height: 36 }} />
        <Select value={f.owner} onChange={(owner: string) => set({ owner })} options={[{ value: 'all', label: 'Everyone' }, ...memberOptions(f.owner)]} style={{ width: 124, height: 36 }} />
        <Select value={f.score} onChange={(score: string) => set({ score })} options={[{ value: 'all', label: 'Any quality' }, ...Object.keys(SCORE_META).map((s) => ({ value: s, label: s }))]} style={{ width: 132, height: 36 }} />
        {view !== 'list' && <Select value={sort.key} onChange={(k: string) => setSort(SORTS[k])} options={[{ value: 'created', label: 'Newest first' }, { value: 'activity', label: 'Next activity' }, { value: 'score', label: 'Best quality' }, { value: 'name', label: 'Name A–Z' }, ...(SORTS[sort.key] ? [] : [{ value: sort.key, label: 'List order' }])]} style={{ width: 136, height: 36 }} />}
        {JSON.stringify(f) !== JSON.stringify(NO_FILTER) && <button onClick={() => setF(NO_FILTER)} style={{ border: 'none', background: 'none', color: '#0066CC', fontSize: 12.5, fontWeight: 600, cursor: 'pointer' }}>Reset</button>}
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 8, margin: '12px 0', minHeight: 38, flex: 'none', flexWrap: 'wrap' }}>
        {ids.length ? <BulkBar ids={ids} total={leads.length} selectAll={() => setPicked(new Set(leads.map((l: any) => l.id)))} clear={clear} move={move} plan={plan} toast={toast} /> : <>
          <SegTabs value={view} onChange={changeView} tabs={VIEWS} />
          <div style={{ flex: 1 }} />
          <span style={{ fontSize: 12.5, color: T.muted }}>{leads.length} {leads.length === 1 ? 'lead' : 'leads'}</span>
          <Counter n={count('overdue')} label="Overdue" color="#E0352B" on={f.bucket === 'overdue'} onClick={() => set({ bucket: f.bucket === 'overdue' ? '' : 'overdue' })} />
          <Counter n={count('today')} label="Today" color="#3E8E00" on={f.bucket === 'today'} onClick={() => set({ bucket: f.bucket === 'today' ? '' : 'today' })} />
          <Counter n={count('none')} label="No activity" color="#5F6B76" on={f.bucket === 'none'} onClick={() => set({ bucket: f.bucket === 'none' ? '' : 'none' })} />
        </>}
      </div>

      {view === 'kanban' && (f.preset === 'closed'
        ? <div style={{ flex: 1, padding: 40, textAlign: 'center', color: T.muted, fontSize: 13.5 }}>Closed leads aren't on the board. <button onClick={() => changeView('list')} style={{ border: 'none', background: 'none', color: '#0066CC', font: 'inherit', fontWeight: 600, cursor: 'pointer' }}>See them in the list</button></div>
        : <Kanban {...shared} plan={plan} />)}
      {view === 'list' && <div style={{ flex: 1, minHeight: 0, display: 'flex', paddingBottom: 18 }}><LeadList {...shared} sort={sort} setSort={setSort} selectAll={(on) => setPicked(on ? new Set(leads.map((l: any) => l.id)) : new Set())} /></div>}
      {view === 'activities' && <ActivityBoard {...shared} />}
      {view === 'calendar' && <div style={{ flex: 1, minHeight: 0, display: 'flex', paddingBottom: 18 }}><LeadCalendar {...shared} /></div>}
    </>}

    {openId && svc.lead(openId) && <LeadProfile key={openId} id={openId} go={go} onClose={() => setOpenId(null)} toast={toast} setModal={setModal} move={move} modalOpen={!!modal} />}
    {modal && <RecruitModals key={modal.kind} modal={modal} onClose={() => setModal(null)} onDone={clear} toast={toast} onOpen={setOpenId} />}
  </div>;
}

function Counter({ n, label, color, on, onClick }: any) {
  return <button aria-pressed={on} onClick={onClick} style={{ height: 32, padding: '0 11px 0 6px', borderRadius: 999, border: `1px solid ${on ? color : T.border}`, background: on ? '#fff' : 'rgba(255,255,255,0.6)', fontSize: 12.5, fontWeight: 600, color: T.text, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 7 }}>
    <span style={{ minWidth: 20, height: 20, boxSizing: 'border-box', padding: '0 5px', borderRadius: 999, background: n ? color : '#D5DBE0', color: n ? '#fff' : '#535C69', fontSize: 11.5, fontWeight: 700, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>{n}</span>{label}
  </button>;
}

function BulkBar({ ids, total, selectAll, clear, move, plan, toast }: any) {
  const btn = { ...ghostBtn, height: 34, padding: '0 12px', fontSize: 12.5 };
  return <div role="toolbar" aria-label="Actions for selected leads" style={{ flex: 1, display: 'flex', alignItems: 'center', gap: 8, padding: '4px 10px', background: '#fff', borderRadius: 10, boxShadow: '0 1px 4px rgba(0,0,0,0.12)', flexWrap: 'wrap' }}>
    <b style={{ fontSize: 13 }}>{ids.length} selected</b>
    {ids.length < total && <button onClick={selectAll} style={{ border: 'none', background: 'none', color: '#0066CC', fontSize: 12.5, fontWeight: 600, cursor: 'pointer' }}>Select all {total}</button>}
    <Select value="" onChange={(s: string) => s && move(ids, s)} options={[{ value: '', label: 'Move to stage…' }, ...svc.stages().map((s: any) => ({ value: s.name, label: s.name }))]} style={{ width: 170, height: 34 }} />
    <Select value="" onChange={(u: string) => { if (!u) return; ids.forEach((id: string) => svc.assign(id, u)); toast(`${ids.length} reassigned`, 'success'); clear(); }} options={[{ value: '', label: 'Assign to…' }, ...activeMembers().map((u) => ({ value: u.id, label: u.name }))]} style={{ width: 140, height: 34 }} />
    <button onClick={() => plan(ids)} style={btn}>Plan activity</button>
    <button onClick={() => move(ids, 'Archived')} style={btn}>Archive</button>
    <div style={{ flex: 1 }} /><button onClick={clear} style={btn}>Cancel</button>
  </div>;
}
