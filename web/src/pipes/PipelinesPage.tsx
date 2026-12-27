import React from 'react';
import { Hover } from '../lib/dc';
import { T, Icon } from '../tasks/lib';
import { primaryBtn, Confirm, Modal, Field, Select } from '../esign/ui';
import { useRecruit } from '../recruit/store';
import { useHire, svc as hSvc } from '../hire/store';
import { RecruitDashboard, RecruitReports, RecruitArchive, RecruitAutomations } from '../recruit/views';
import { RecruitModals } from '../recruit/RecruitPipeline';
import { LeadProfile } from '../recruit/LeadProfile';
import { takePendingLead } from '../phone/nav';
import { useIntent } from '../shell/intents';
import {
  PipeKey, PIPE_ORDER, ME, RECRUITERS, recruiterName, LEAD_LOST_REASONS, HIRING_LOST_REASONS, DNR_REASONS, RISK_REASONS,
  HIRING_STAGE, ACTIVE_STAGE, INACTIVE_STAGE,
} from './stages';
import {
  PIPE_META, PipeDef, Filters, matchesFilters, pipeStats, columnMetrics, lifecycleFunnel, planMove, missingForMove, stageOf,
  nextStepOf, suggestedNextStep, JUMP_TESTS, CheckAction, stageDef, openStages, titleOf,
} from './lifecycle';
import * as S from './service';
import { Board } from './Board';
import { ListView, SortState } from './ListView';
import { RecordCard } from './RecordCard';
import { ActivityBoard, PlanCalendar } from './Planner';
import { Customize, CustomizeTab } from './Customize';
import { Automations } from '../auto/Automations';
import { FilterBar, FilterState, NO_CHIPS, NO_FILTER, Preset, Chips, isFiltered } from './FilterBar';
import { addStage, editStage, funnels, isFunnel, reorderStage, stageTitle, usePipeConfig } from './config';
import { COMPANY, isManager, MY_NAME } from '../shell/session';
import { svc as rSvc } from '../recruit/store';
import { ReasonModal, QuitModal, RequirementsModal, TaskModal, TextModal, NoteModal, AddDriverModal } from './Modals';
import { peopleIn, useLarge } from './large';
import { ensurePeople, ensureSame, isLarge } from '../shell/workset';
import { UndoBar, SnackItem, Popover, MenuRow, MenuLabel, MenuSep, IconButton, SmallBtn, useViewportWidth, BLUE } from './ui';

/* ───────── remembered UI preferences ───────── */
type View = 'board' | 'list' | 'activities' | 'calendar';
const VIEWS: { key: View; label: string }[] = [{ key: 'board', label: 'Kanban' }, { key: 'list', label: 'List' }, { key: 'activities', label: 'Activities' }, { key: 'calendar', label: 'Calendar' }];
interface Prefs {
  pipe: PipeKey; funnel: string | null; view: View; f: FilterState; presets: Preset[]; showStats: boolean;
  stat: Record<PipeKey, string | null>; collapsed: Record<string, string[]>; sort: SortState;
}
const PREFS_KEY = 'qh_pipes_ui_v2';
const DEFAULT_PREFS: Prefs = { pipe: 'leads', funnel: null, view: 'board', f: NO_FILTER, presets: [], showStats: false, stat: { leads: null, hiring: null, active: null, inactive: null }, collapsed: {}, sort: { key: 'days', dir: -1 } };
function loadPrefs(): Prefs {
  try {
    const raw = JSON.parse(localStorage.getItem(PREFS_KEY) || 'null');
    if (!raw || typeof raw !== 'object') return DEFAULT_PREFS;
    return { ...DEFAULT_PREFS, ...raw, pipe: PIPE_ORDER.includes(raw.pipe) ? raw.pipe : 'leads', view: VIEWS.some((v) => v.key === raw.view) ? raw.view : 'board', f: { ...NO_FILTER, ...(raw.f || {}), chips: { ...NO_CHIPS, ...(raw.f?.chips || {}) } }, stat: { ...DEFAULT_PREFS.stat, ...(raw.stat || {}) }, collapsed: raw.collapsed || {}, sort: raw.sort?.key ? raw.sort : DEFAULT_PREFS.sort };
  } catch { return DEFAULT_PREFS; }
}

type UndoItem = SnackItem & { undo?: () => void };
const KINDS = ['success', 'info', 'warning', 'danger'];

export default function PipelinesPage({ go, openDriver, initialPipe, nonce = 0 }: { go: (p: string) => void; openDriver: (id: string) => void; initialPipe?: PipeKey; nonce?: number }) {
  useRecruit(); useHire(); usePipeConfig();
  const vw = useViewportWidth();
  const compact = vw < 760;
  const [undo, setUndo] = React.useState<UndoItem | null>(null);
  // one calm snackbar for all feedback (also handed to the recruiting modals/views)
  const toast = React.useCallback((text: string, kind = 'success') => setUndo({ id: Math.random().toString(36).slice(2), text, canUndo: false, kind: (KINDS.includes(kind) ? kind : kind === 'error' ? 'danger' : 'info') as SnackItem['kind'] }), []);
  const [prefs, setPrefs] = React.useState<Prefs>(() => { const p = loadPrefs(); return initialPipe ? { ...p, pipe: initialPipe, funnel: null } : p; });
  const [q, setQ] = React.useState('');
  const [peekId, setPeekId] = React.useState<string | null>(null);
  const [openLeadId, setOpenLeadId] = React.useState<string | null>(null);
  const [subView, setSubView] = React.useState<null | 'dashboard' | 'reports' | 'archive' | 'automations'>(null);
  const [modal, setModal] = React.useState<any>(null);
  const [recruitModal, setRecruitModal] = React.useState<any>(null);
  const [selected, setSelected] = React.useState<Set<string>>(new Set());
  const [menuOpen, setMenuOpen] = React.useState(false);
  const [auto, setAuto] = React.useState(false);
  const [customize, setCustomize] = React.useState<CustomizeTab | null>(null);

  React.useEffect(() => { try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch { /* private mode */ } }, [prefs]);
  React.useEffect(() => {
    if (initialPipe) { setPrefs((p) => ({ ...p, pipe: initialPipe, funnel: null })); setPeekId(null); setSubView(null); setOpenLeadId(null); }
    // The phone's "Open profile" for a lead: picked up after the reset above.
    const fromPhone = takePendingLead();
    if (fromPhone) { setPrefs((p) => ({ ...p, pipe: 'leads', funnel: null })); setPeekId(null); setSubView(null); setOpenLeadId(fromPhone); void ensurePeople([fromPhone]).catch(() => toast('This lead could not be opened. Try again.', 'warning')); }
  }, [nonce]); // eslint-disable-line

  const pipe = prefs.pipe;
  const funnel = pipe === 'leads' && prefs.funnel && funnels().some((f) => f.id === prefs.funnel) ? prefs.funnel : null;
  const def = S.pipeDef(pipe, funnel);
  const all = S.recordsIn(pipe, funnel);
  const now = Date.now();
  const allLeads = S.allLeads(); const allDrivers = S.allDrivers();
  const stats = pipeStats(def, all, { allLeads, allDrivers, now });
  const statKey = isLarge() ? null : prefs.stat[pipe];
  const statTest = statKey ? (stats.find((s) => s.key === statKey)?.test || JUMP_TESTS[statKey]) : undefined;
  const filters: Filters = { ...prefs.f, ...prefs.f.chips, q };
  const visible = all.filter((r) => matchesFilters(def, r, filters, now) && (!statTest || statTest(r)));
  const large = useLarge(def, filters, prefs.view, prefs.sort);
  const metrics = large ? large.metrics || {} : columnMetrics(def, all, funnel ? 0 : S.handedOff(pipe), now);
  const flow = lifecycleFunnel(allLeads, allDrivers);
  const peekRec = peekId ? all.find((r) => r.id === peekId) || null : null;
  const anyFilter = isFiltered(prefs.f) || !!q || !!statKey;
  const canEdit = isManager;

  const set = (patch: Partial<Prefs>) => setPrefs((p) => ({ ...p, ...patch }));
  const switchPipe = (p: PipeKey, stat?: string | null, fn: string | null = null) => { setPrefs((x) => ({ ...x, pipe: p, funnel: fn, f: x.pipe === p && x.funnel === fn ? x.f : { ...x.f, stage: 'all', source: 'all', quality: 'all', chips: { ...x.f.chips, review: false } }, stat: stat !== undefined ? { ...x.stat, [p]: stat } : x.stat })); setPeekId(null); setSelected(new Set()); setSubView(null); };
  const toggleChip = (k: keyof Chips) => set({ f: { ...prefs.f, chips: { ...prefs.f.chips, [k]: !prefs.f.chips[k] } } });
  const clearFilters = () => { set({ f: NO_FILTER, stat: { ...prefs.stat, [pipe]: null } }); setQ(''); };
  // deep links from the command palette / Get started / My day, and the global C shortcut
  useIntent('newLead', () => { setOpenLeadId(null); if (pipe !== 'leads') switchPipe('leads'); setRecruitModal({ kind: 'new' }); });
  useIntent('openPipe', (p: PipeKey) => { setOpenLeadId(null); switchPipe(p, null); });
  useIntent('create', () => { setOpenLeadId(null); if (pipe === 'leads') setRecruitModal({ kind: 'new', funnel, stageName: openStages(def)[0]?.name }); else setModal({ kind: 'add' }); });

  /* ───────── results → toast / undo bar ───────── */
  const commit = (res: S.ActionResult, view?: boolean) => {
    if (!res.ok) { toast(res.message, res.kind || 'warning'); return; }
    if (res.undo) {
      const extra = view && res.openPipe ? { label: `View in ${S.pipes()[res.openPipe].label}`, onClick: () => { switchPipe(res.openPipe!); if (res.id) setPeekId(res.id); setUndo(null); } } : undefined;
      setUndo({ id: Math.random().toString(36).slice(2), text: res.message, canUndo: true, kind: 'success', undo: res.undo.undo, extra });
    } else toast(res.message, res.kind || 'success');
  };
  const rec = (id: string) => S.record(pipe, id);

  /* ───────── moves ───────── */
  const requestMove = (id: string, stage: string) => {
    const r = rec(id); if (!r) return;
    const plan = planMove(def, r, stage, Date.now());
    if (plan.kind === 'noop') return;
    if (plan.kind === 'reason') return setModal({ kind: 'reason', id, stage });
    if (plan.kind === 'risk') return setModal({ kind: 'risk', id, stage });
    if (plan.kind === 'quit') return setModal({ kind: 'quit', id });
    if (plan.missing.length) return setModal({ kind: 'req', id, stage, handoff: plan.kind === 'handoff' });
    if (plan.kind === 'handoff') return doHandoff(id, []);
    commit(S.moveRecord(pipe, id, stage));
  };
  const doHandoff = (id: string, override: string[]) => { const res = S.handoff(pipe, id, override); if (res.ok && peekId === id) setPeekId(null); commit(res, true); };
  const handoffStage = def.stages.find((s) => s.final === 'handoff')?.name;
  const onHandoff = (id: string) => handoffStage && requestMove(id, handoffStage);

  const runAction = (id: string, a: CheckAction) => {
    if (a.kind === 'openProfile') return openProfile(id);
    if (a.kind === 'actionPlan') return setModal({ kind: 'plan', id });
    commit(S.runAction(pipe, id, a));
  };
  const openProfile = (id: string) => { if (pipe === 'leads') { setPeekId(null); setOpenLeadId(id); } else openDriver(id); };
  const textDefault = (r: any) => {
    const first = String(r.name).split(' ')[0]; const me = recruiterName(ME).split(' ')[0]; const carrier = String(r.carrier || COMPANY).replace(/ (LLC|INC).*/i, '');
    if (pipe === 'leads') return `Hi ${first}, this is ${me} with ${carrier}. Thanks for your interest in our ${r.lane || 'CDL-A'} opening — do you have a few minutes to talk today?`;
    if (pipe === 'hiring') return `Hi ${first}, quick update on your application with ${carrier}: ${nextStepOf(pipe, r)?.title || 'we just need a couple of documents'}. Reply here with any questions.`;
    if (pipe === 'active') return `Hi ${first}, checking in — how are the truck, dispatch and home time going this week?`;
    return `Hi ${first}, it's ${me} from ${carrier}. We've improved pay and home time — would you be open to talking about coming back?`;
  };

  /* ───────── bulk ───────── */
  const selIds = visible.filter((r) => selected.has(r.id)).map((r) => r.id);
  const bulkMove = (stage: string) => {
    const st = stageDef(def, stage); if (!st || !selIds.length) return;
    if (st.final === 'lost') return setModal({ kind: 'reason', ids: selIds, stage });
    if (pipe === 'active' && stage === ACTIVE_STAGE.AT_RISK) return setModal({ kind: 'risk', ids: selIds, stage });
    const blocked = selIds.filter((id) => { const r = rec(id); return r && missingForMove(def, r, stage).length > 0; });
    if (blocked.length && st.strict) { const free = selIds.filter((id) => !blocked.includes(id)); if (free.length) commit(S.bulkMove(pipe, free, stage)); else toast(`${titleOf(st)} needs required steps to be finished first`, 'warning'); setSelected(new Set(blocked)); if (free.length) toast(`${free.length} moved. ${blocked.length} still ${blocked.length === 1 ? 'has' : 'have'} required steps open and stayed selected.`, 'warning'); return; }
    if (blocked.length) return setModal({ kind: 'bulkReq', ids: selIds, stage, blocked: blocked.length });
    commit(S.bulkMove(pipe, selIds, stage)); setSelected(new Set());
  };
  const toggleSelect = (id: string) => setSelected((s) => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n; });

  /* ───────── shaping the pipeline ───────── */
  const shapeable = def.stages.filter((s) => !s.final && (funnel || !funnels().some((f) => f.stages?.some((x) => x.key === s.name))));
  const removeStage = async (key: string) => { if (large) { try { const n = await peopleIn(def.id, key); if (n) { toast(`Move the ${n.toLocaleString()} people out of this stage first`, 'warning'); return; } } catch { toast('The server can’t be reached. Try again.', 'warning'); return; } } if (all.some((r) => stageOf(pipe, r) === key)) setModal({ kind: 'removeStage', stage: key }); else commit(S.deleteStage(def, key)); };
  const quickAdd = (stage: string, v: { name: string; phone: string; custom?: any; [k: string]: any }): boolean => {
    if (!isLarge()) return addNow(stage, v);
    void ensureSame(v.phone, v.email).catch(() => {}).then(() => addNow(stage, v)); return true;
  };
  const addNow = (stage: string, all: { name: string; phone: string; custom?: any; [k: string]: any }): boolean => {
    const { name, phone, ...more } = all; const v = { name, phone };
    if (pipe === 'leads') {
      const res: any = rSvc.addLead({ ...v, ...more, stageName: stage, funnel: funnel || undefined });
      if (res.blocked) { toast(`${v.name} is Do-Not-Contact`, 'danger'); return false; }
      if (res.duplicate || res.boomerang) { toast(`${res.dupe.lead.name} already has this phone. Open their record instead.`, 'warning'); return false; }
    } else {
      const t = new Date().toISOString(); const d = hSvc.addDriver({ name: v.name, phone: v.phone, email: '', position: 'Company Driver', ...more, ownerName: MY_NAME, ...(pipe === 'active' ? { lifecycle: 'active', activeStage: stage, activeSince: t, hireDate: t } : pipe === 'inactive' ? { lifecycle: 'inactive', inactiveStage: stage, inactiveStageSince: t, inactiveSince: t } : {}) }, pipe === 'hiring' ? stage : HIRING_STAGE.HIRED);
      if (pipe === 'active' && stage === ACTIVE_STAGE.FIRST90) S.startOnboarding(d.id);
    }
    toast(`${v.name} added to ${stageTitle(stage)}`); return true;
  };

  /* ───────── primary action ───────── */
  const primary = pipe === 'leads' ? { label: 'New lead', onClick: () => setRecruitModal({ kind: 'new', funnel, stageName: openStages(def)[0]?.name }) } : { label: pipe === 'hiring' ? 'Add candidate' : pipe === 'active' ? 'Add driver' : 'Add former driver', onClick: () => setModal({ kind: 'add' }) };
  const createDriver = (v: any) => {
    const base = { name: v.name.trim(), phone: v.phone || '', email: v.email || '', carrier: v.carrier, cdlClass: v.cdlClass, ownerName: recruiterName(v.owner), lane: v.lane, position: 'Company Driver' };
    let d: any;
    if (pipe === 'hiring') d = hSvc.addDriver({ ...base, nextStep: { title: suggestedNextStep(HIRING_STAGE.APPLICATION), due: new Date(Date.now() + 864e5).toISOString(), status: 'open' } }, HIRING_STAGE.APPLICATION);
    else if (pipe === 'active') { d = hSvc.addDriver({ ...base, truckNo: v.truckNo || '' }, HIRING_STAGE.HIRED); S.startOnboarding(d.id); }
    else { const t = new Date().toISOString(); d = hSvc.addDriver({ ...base, lifecycle: 'inactive', inactiveStage: v.eligible ? INACTIVE_STAGE.INACTIVE : INACTIVE_STAGE.DNR, inactiveStageSince: t, inactiveSince: t, quitReason: v.reason, quitType: 'Quit', rehireEligible: !!v.eligible }, HIRING_STAGE.HIRED); }
    setModal(null); toast(`${d.name} added to ${def.label}`, 'success'); setPeekId(d.id);
  };

  /* ───────── full-page lead profile ───────── */
  if (openLeadId && S.record('leads', openLeadId)) {
    return <div style={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
      <LeadProfile id={openLeadId} go={go} onClose={() => setOpenLeadId(null)} toast={toast} setModal={setRecruitModal} openDriver={openDriver} backLabel="Pipelines" />
      {recruitModal && <RecruitModals key={recruitModal.kind} modal={recruitModal} onClose={() => setRecruitModal(null)} toast={toast} onOpen={(id: string) => setOpenLeadId(id)} />}
      <UndoBar item={undo} onClose={() => setUndo(null)} onUndo={() => { undo?.undo?.(); setUndo(null); }} />
    </div>;
  }

  const pad = compact ? 12 : 20;
  const count = (k: keyof Chips) => (large && k in large.counts ? large.counts[k] : all.filter((r) => matchesFilters(def, r, { ...prefs.f, ...NO_CHIPS, mine: prefs.f.chips.mine, [k]: true, q } as Filters, now)).length);
  const COUNTERS: { key: keyof Chips; label: string; color: string }[] = [...(pipe === 'leads' ? [{ key: 'review' as const, label: 'to review', color: '#AF52DE' }] : []), { key: 'overdue', label: 'overdue', color: '#FF5752' }, { key: 'today', label: 'due today', color: '#6FBF00' }, { key: 'noNext', label: 'nothing planned', color: '#E89A00' }, { key: 'pastSla', label: 'too long in stage', color: '#FF5752' }, { key: 'ready', label: 'ready to move', color: '#007AFF' }];
  const bulkBar = selIds.length > 0 && prefs.view === 'board' && <BulkBar n={selIds.length} def={def} onMove={bulkMove} onAssign={(o) => { commit(S.bulkAssign(pipe, selIds, o)); setSelected(new Set()); }} onTask={() => setModal({ kind: 'task', ids: selIds })} onAll={() => setSelected(new Set(visible.map((r) => r.id)))} onClear={() => setSelected(new Set())} />;
  return <div data-testid="pipelines" style={{ height: '100%', display: 'flex', flexDirection: 'column', background: '#E9EEF2', padding: `${compact ? 12 : 16}px ${pad}px 0`, minWidth: 0 }}>
    <PipeTabs pipe={pipe} funnel={funnel} counts={flow.counts} server={large?.tabs} canEdit={canEdit} onPick={(p, fn) => switchPipe(p, undefined, fn)} onAdd={() => setCustomize('pipelines')}
      onDropCard={(id, p, fn) => { if (p === pipe && p === 'leads') commit(S.moveToFunnel(id, fn), true); else { const to = def.stages.find((s) => s.final === 'handoff' && s.to === p); if (to) requestMove(id, to.name); else toast(`People can’t go straight from ${def.label} to ${S.pipes()[p].label}`, 'warning'); } }} />
    {/* header: pipeline · create · filter · tools */}
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, flex: 'none', flexWrap: 'wrap' }}>
      <h1 style={{ margin: 0, fontSize: 21, fontWeight: 700, letterSpacing: '-0.02em' }}>{def.label}</h1>
      {!subView && <Hover as="button" type="button" onClick={primary.onClick} data-create style={{ ...primaryBtn, height: 38, padding: '0 16px', order: compact ? 1 : 0 }} hover={{ background: '#0066D6' }}><Icon name="plus" size={16} />{compact ? 'Add' : primary.label}</Hover>}
      {!subView && <FilterBar def={def} f={prefs.f} q={q} onQ={setQ} onChange={(f) => set({ f, stat: { ...prefs.stat, [pipe]: null } })} presets={prefs.presets} onPresets={(presets) => set({ presets })} compact={compact} />}
      {!compact && <span style={{ flex: 1 }} />}
      {!subView && <Hover as="button" type="button" onClick={() => setAuto(true)} data-automation aria-label="Automation" style={toolBtn} hover={{ background: '#F2F5F8' }}><Icon name="zap" size={16} />{!compact && 'Automation'}</Hover>}
      {canEdit && !subView && <Hover as="button" type="button" onClick={() => setCustomize('stages')} data-customize aria-label="Customize pipeline" style={toolBtn} hover={{ background: '#F2F5F8' }}><Icon name="settings" size={16} />{!compact && 'Customize'}</Hover>}
      <span style={{ position: 'relative', display: 'inline-flex' }}>
        <Hover as="button" type="button" aria-label="More pipeline tools" aria-haspopup="menu" onClick={() => setMenuOpen((o) => !o)} style={{ ...toolBtn, width: 38, padding: 0, justifyContent: 'center' }} hover={{ background: '#F2F5F8' }}><Icon name="more" size={17} /></Hover>
        <Popover open={menuOpen} onClose={() => setMenuOpen(false)} width={250}>
          {!large && <MenuRow icon="gauge" label="Show statistics" active={prefs.showStats} onClick={() => { setMenuOpen(false); set({ showStats: !prefs.showStats, stat: { ...prefs.stat, [pipe]: null } }); }} />}
          <MenuSep /><MenuLabel>Recruiting</MenuLabel>
          {!large && <MenuRow icon="layout" label="Recruiter dashboard" onClick={() => { setMenuOpen(false); setSubView('dashboard'); }} />}
          {!large && <MenuRow icon="barChart" label="Reports" onClick={() => { setMenuOpen(false); setSubView('reports'); }} />}
          <MenuRow icon="ban" label="Lead archive" onClick={() => { setMenuOpen(false); setSubView('archive'); }} />
          <MenuRow icon="zap" label="Automations" onClick={() => { setMenuOpen(false); setSubView('automations'); }} />
          <MenuRow icon="sparkles" label="Anna lead intake" onClick={() => { setMenuOpen(false); setRecruitModal({ kind: 'anna' }); }} />
          {S.exampleCount() > 0 && <><MenuSep /><MenuRow icon="trash" danger label={`Remove example data (${S.exampleCount()})`} onClick={() => { setMenuOpen(false); setModal({ kind: 'examples' }); }} /></>}
        </Popover>
      </span>
    </div>

    {subView ? <SubView view={subView} onBack={() => setSubView(null)} onOpenLead={(id: string) => { switchPipe('leads'); setOpenLeadId(id); }} toast={toast} /> : <>
      {/* views + counters */}
      <div style={{ display: 'flex', alignItems: 'center', gap: compact ? 10 : 18, margin: '12px 0 10px', flex: 'none', overflowX: 'auto', scrollbarWidth: 'none' }}>
        <div role="group" aria-label="View" style={{ display: 'inline-flex', gap: 2, flex: 'none' }}>
          {VIEWS.map((v) => { const on = prefs.view === v.key; return <button key={v.key} type="button" aria-pressed={on} data-view={v.key} onClick={() => { set({ view: v.key }); setSelected(new Set()); }} style={{ height: 30, padding: '0 12px', border: 0, borderRadius: 99, background: on ? '#fff' : 'transparent', boxShadow: on ? '0 1px 3px rgba(0,0,0,0.1)' : 'none', color: on ? T.text : '#525C69', fontSize: 13, fontWeight: on ? 650 : 550, cursor: 'pointer', fontFamily: 'inherit' }}>{v.label}</button>; })}
        </div>
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4, flex: 'none' }}>
          <button type="button" aria-pressed={prefs.f.chips.mine} data-chip="mine" onClick={() => toggleChip('mine')} style={{ ...counter, fontWeight: 650, background: prefs.f.chips.mine ? '#fff' : 'transparent' }}>{prefs.f.chips.mine ? 'My items:' : 'All items:'}</button>
          {COUNTERS.map((c) => { const n = count(c.key); const on = prefs.f.chips[c.key]; return <button key={c.key} type="button" aria-pressed={on} data-chip={c.key} disabled={!n && !on} onClick={() => toggleChip(c.key)} style={{ ...counter, background: on ? '#fff' : 'transparent', opacity: n || on ? 1 : 0.5, cursor: n || on ? 'pointer' : 'default' }}><b style={{ minWidth: 20, height: 20, padding: '0 6px', borderRadius: 99, background: n ? c.color : '#C6CDD3', color: c.key === 'noNext' || c.key === 'today' ? '#1D1D1F' : '#fff', fontSize: 11.5, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>{n}</b>{c.label}</button>; })}
        </div>
      </div>
      {prefs.showStats && !large && <div role="group" aria-label={`${def.label} stats`} style={{ display: 'flex', gap: 8, marginBottom: 10, flex: 'none', overflowX: 'auto' }}>
        {stats.map((s) => { const on = statKey === s.key; const clickable = !!(s.test || s.jump); const tone = { good: '#248A3D', warn: '#A05A00', bad: '#C62820', neutral: T.text }[s.tone || 'neutral'];
          return <button key={s.key} type="button" data-stat={s.key} aria-pressed={on} disabled={!clickable} title={s.hint} onClick={() => { if (s.jump) switchPipe(s.jump.pipe, s.jump.stat); else if (s.test) set({ stat: { ...prefs.stat, [pipe]: on ? null : s.key } }); }} style={{ flex: '1 0 128px', textAlign: 'left', padding: '9px 12px', borderRadius: 10, cursor: clickable ? 'pointer' : 'default', border: `1px solid ${on ? BLUE : 'transparent'}`, background: '#fff', fontFamily: 'inherit' }}>
            <div style={{ fontSize: s.value.length > 8 ? 14.5 : 19, fontWeight: 700, color: on ? BLUE : tone, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{s.value}</div><div style={{ fontSize: 11.5, color: T.muted }}>{s.label}</div></button>; })}
      </div>}
      {anyFilter && visible.length === 0 && (large ? !large.busy && large.total === 0 : all.length > 0) && <div role="status" style={{ flex: 'none', display: 'flex', alignItems: 'center', gap: 10, padding: '9px 13px', marginBottom: 8, background: '#fff', borderRadius: 10, fontSize: 13 }}>No one matches this filter.<button type="button" onClick={clearFilters} style={{ border: 0, background: 'transparent', color: BLUE, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', fontSize: 13 }}>Show all {all.length}</button></div>}

      <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
        {bulkBar}
        {large?.error && <div role="alert" style={{ padding: '6px 0', fontSize: 13, color: '#B3261E' }}>{large.error}</div>}{large?.busy && <div role="status" style={{ padding: '2px 0 6px', fontSize: 12.5, color: T.muted }}>Loading…</div>}
        {prefs.view === 'board' && <Board onMore={large ? large.more : undefined} def={def} records={visible} metrics={metrics} collapsed={prefs.collapsed[def.id] || []} selected={selected} canEdit={canEdit} compact={compact}
          onToggleCollapse={(st) => { const cur = prefs.collapsed[def.id] || []; set({ collapsed: { ...prefs.collapsed, [def.id]: cur.includes(st) ? cur.filter((x) => x !== st) : [...cur, st] } }); }}
          onOpen={setPeekId} onMove={requestMove} onCall={(id) => commit(S.call(pipe, id))} onText={(id) => setModal({ kind: 'text', id })} onTask={(id) => setModal({ kind: 'task', id })}
          onPlan={(id, t, d) => commit(S.planNext(pipe, id, t, d))} onDone={(id) => commit(S.completeNextStep(pipe, id))} onHandoff={onHandoff} onDelete={(id) => commit(S.removeRecord(pipe, id))} onFunnel={(id, fn) => commit(S.moveToFunnel(id, fn))}
          onQuickAdd={quickAdd} onSelect={toggleSelect} removeStage={removeStage} editStage={(k, patch) => editStage(def.id, shapeable, k, patch)} addStageAfter={(k, t, c) => { addStage(def.id, shapeable, k, t, c); toast(`Stage “${t.trim()}” added`); }} reorder={(k, before) => reorderStage(def.id, shapeable, k, before)} />}
        {prefs.view === 'list' && <ListView def={def} rows={visible} sort={prefs.sort} onSort={(sort) => set({ sort })} selected={selected} peekId={peekId}
          onSelect={(ids, on) => setSelected((s) => { const n = new Set(s); ids.forEach((id) => (on ? n.add(id) : n.delete(id))); return n; })}
          onOpen={setPeekId} onBulkMove={bulkMove} onBulkAssign={(owner) => { commit(S.bulkAssign(pipe, selIds, owner)); setSelected(new Set()); }} onBulkTask={() => setModal({ kind: 'task', ids: selIds })} />}
        {prefs.view === 'activities' && <ActivityBoard def={def} rows={visible} onOpen={setPeekId} onPlan={(id, t, d) => commit(S.planNext(pipe, id, t, d))} />}
        {large && prefs.view === 'list' && large.total != null && visible.length < large.total && <div style={{ flex: 'none', display: 'flex', alignItems: 'center', gap: 10, padding: '10px 0 14px', fontSize: 13, color: T.muted }}>{visible.length.toLocaleString()} of {large.total.toLocaleString()} shown<SmallBtn label="Show 50 more" onClick={() => large.more()} /></div>}
        {prefs.view === 'calendar' && <PlanCalendar def={def} rows={visible} onOpen={setPeekId} onPlan={(id, t, d) => commit(S.planNext(pipe, id, t, d))} />}
      </div>
    </>}

    {peekRec && !subView && <RecordCard def={def} r={peekRec} compact={compact} h={{
      onClose: () => setPeekId(null), toast,
      onCall: () => commit(S.call(pipe, peekRec.id)),
      onText: () => setModal({ kind: 'text', id: peekRec.id }),
      onTask: () => setModal({ kind: 'task', id: peekRec.id }),
      onOpenProfile: () => openProfile(peekRec.id),
      onMove: (stage) => requestMove(peekRec.id, stage),
      onAction: (a) => runAction(peekRec.id, a),
      onPlan: (t, d) => commit(S.planNext(pipe, peekRec.id, t, d)),
      onCompleteNext: () => commit(S.completeNextStep(pipe, peekRec.id)),
      onCompleteTask: (tid) => commit(S.completeTask(pipe, peekRec.id, tid)),
      onUpdate: (patch) => S.updateRecord(pipe, peekRec.id, patch),
      onAssign: (o) => { S.assign(pipe, peekRec.id, o); toast(`Responsible: ${recruiterName(o)}`); },
      onNote: (t) => commit(S.addNote(pipe, peekRec.id, t)),
      onSms: (t) => commit(S.text(pipe, peekRec.id, t)),
      onFunnel: (f) => { commit(S.moveToFunnel(peekRec.id, f)); setPeekId(null); },
      onDelete: () => { commit(S.removeRecord(pipe, peekRec.id)); setPeekId(null); },
      onCustomize: canEdit ? () => setCustomize('fields') : undefined,
    }} />}
    {auto && <div data-modal-open><Modal title={`Automation in ${def.label}`} subtitle="What should happen by itself in this pipeline." width={760} onClose={() => setAuto(false)}><Automations pipe={def.id} /></Modal></div>}
    {customize && <Customize def={def} tab={customize} commit={commit} onRemoveStage={removeStage} onClose={() => setCustomize(null)} onOpenPipe={(f) => { switchPipe('leads', undefined, f); setCustomize('stages'); }} />}
    {modal?.kind === 'removeStage' && <RemoveStage def={def} stage={modal.stage} n={all.filter((r) => stageOf(pipe, r) === modal.stage).length} onClose={() => setModal(null)} onOk={(to) => { setModal(null); commit(S.deleteStage(def, modal.stage, to)); }} />}

    <Modals modal={modal} setModal={setModal} pipe={pipe} def={def} commit={commit} doHandoff={doHandoff} runAction={runAction} createDriver={createDriver} textDefault={textDefault} clearSel={() => setSelected(new Set())} />
    {recruitModal && <RecruitModals key={recruitModal.kind} modal={recruitModal} onClose={() => setRecruitModal(null)} toast={toast} onOpen={(id: string) => { switchPipe('leads'); setPeekId(id); }} />}
    <UndoBar item={undo} onClose={() => setUndo(null)} onUndo={() => { undo?.undo?.(); toast('Undone', 'info'); }} />
  </div>;
}

/* ───────── modal router ───────── */
function Modals({ modal, setModal, pipe, def, commit, doHandoff, runAction, createDriver, textDefault, clearSel }: any) {
  if (!modal) return null;
  const close = () => setModal(null);
  const r = modal.id ? S.record(pipe, modal.id) : null;
  const many: string[] | undefined = modal.ids;
  const who = r?.name || (many ? `${many.length} records` : '');
  if (modal.kind === 'reason') {
    const reasons = pipe === 'leads' ? LEAD_LOST_REASONS : pipe === 'hiring' ? HIRING_LOST_REASONS : DNR_REASONS;
    return <ReasonModal title={`Move ${who} to ${stageTitle(modal.stage)}`} subtitle="A reason is required for closed records" reasons={reasons} okLabel={`Move to ${stageTitle(modal.stage)}`}
      onClose={close} onConfirm={(reason, note) => { close(); if (many) { commit(S.bulkMove(pipe, many, modal.stage, { reason, note })); clearSel(); } else commit(S.moveRecord(pipe, modal.id, modal.stage, { reason, note })); }} />;
  }
  if (modal.kind === 'risk') return <ReasonModal title={`Flag ${who} as at risk`} subtitle="What's driving the risk? This shows on the card." reasons={RISK_REASONS} okLabel="Flag at risk" danger={false}
    onClose={close} onConfirm={(reason, note) => { close(); if (many) { commit(S.bulkMove(pipe, many, modal.stage, { reason, note })); clearSel(); } else commit(S.moveRecord(pipe, modal.id, modal.stage, { reason, note })); }} />;
  if (modal.kind === 'quit' && r) return <QuitModal name={r.name} onClose={close} onConfirm={(qi) => { close(); commit(S.markQuit(r.id, qi), true); }} />;
  if (modal.kind === 'req' && r) {
    const missing = missingForMove(def, r, modal.stage);
    const st = stageDef(def, modal.stage);
    return <RequirementsModal strict={!!stageDef(def, modal.stage)?.strict} name={r.name} target={titleOf(st) || modal.stage} missing={missing} onClose={close} onAction={(a) => runAction(r.id, a)}
      onConfirm={(override) => { close(); if (modal.handoff) doHandoff(r.id, override); else commit(S.moveRecord(pipe, r.id, modal.stage, { override })); }} />;
  }
  if (modal.kind === 'bulkReq') return <Confirm title={`Move ${many?.length} to ${stageTitle(modal.stage)}?`} body={`${modal.blocked} of ${many?.length} selected still have open requirements for ${stageTitle(modal.stage)}. Move them anyway? Open items are logged on each timeline, and you can undo.`} confirmLabel="Move anyway"
    onClose={close} onConfirm={() => { commit(S.bulkMove(pipe, many || [], modal.stage, { override: ['bulk move'] })); clearSel(); }} />;
  if (modal.kind === 'task') return <TaskModal name={who} count={many?.length} defaultTitle={r ? (nextStepOf(pipe, r)?.title || suggestedNextStep(stageOf(pipe, r))) : 'Follow up'} onClose={close}
    onConfirm={(p) => { close(); if (many) { commit(S.bulkTask(pipe, many, p.title, p.due)); clearSel(); } else commit(S.addTask(pipe, modal.id, p)); }} />;
  if (modal.kind === 'text' && r) return <TextModal name={r.name} phone={r.phone} defaultBody={textDefault(r)} onClose={close} onSend={(body) => { close(); commit(S.text(pipe, r.id, body)); }} />;
  if (modal.kind === 'plan' && r) return <NoteModal title={`Retention plan — ${r.name}`} label="What did you agree on?" placeholder="e.g. Home every other weekend; dispatcher change to Mark; CPM review in 30 days" onClose={close} onConfirm={(t) => { close(); commit(S.runAction(pipe, r.id, { kind: 'actionPlan', label: '', arg: t })); }} />;
  if (modal.kind === 'add') return <AddDriverModal pipe={pipe} onClose={close} onCreate={createDriver} />;
  if (modal.kind === 'examples') return <Confirm title="Remove example data?" body={`Removes the ${S.exampleCount()} records marked “Example” from Leads, Hiring, Active and Inactive. Your own records are untouched, and you can undo right after.`} confirmLabel="Remove" danger onClose={close} onConfirm={() => commit(S.removeExamples())} />;
  return null;
}

/* ───────── small pieces ───────── */
const toolBtn: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: 7, height: 38, padding: '0 13px', borderRadius: 10, border: `1px solid ${T.border}`, background: '#fff', color: T.text, fontSize: 13, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' };
const counter: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: 6, height: 30, padding: '0 10px', border: 0, borderRadius: 99, fontSize: 12.5, color: '#525C69', cursor: 'pointer', whiteSpace: 'nowrap', fontFamily: 'inherit' };

/** Every pipeline side by side. Drop a card on a tab to send that person there. */
function PipeTabs({ pipe, funnel, counts, server, canEdit, onPick, onAdd, onDropCard }: { pipe: PipeKey; funnel: string | null; counts: Record<PipeKey, number>; server?: Record<string, number>; canEdit: boolean; onPick: (p: PipeKey, funnel: string | null) => void; onAdd: () => void; onDropCard: (id: string, p: PipeKey, funnel: string | null) => void }) {
  const P = S.pipes(); const [over, setOver] = React.useState(''); const ref = React.useRef<HTMLDivElement>(null);
  const open = (r: any) => r.stageName !== 'Not qualified';
  const tabs = [...PIPE_ORDER.map((k) => ({ id: k as string, pipe: k, fn: null as string | null, label: P[k].label, color: P[k].color, n: k === 'leads' ? S.recordsIn('leads').filter(open).length : counts[k] })), ...funnels().map((f) => ({ id: f.id, pipe: 'leads' as PipeKey, fn: f.id as string | null, label: f.label || 'Pipeline', color: f.color || '#007AFF', n: S.recordsIn('leads', f.id).filter(open).length }))].map((t) => (server ? { ...t, n: server[t.id] || 0 } : t));
  const now = funnel || pipe;
  React.useEffect(() => { ref.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }, [now]);
  return <div ref={ref} role="tablist" aria-label="Pipelines" data-testid="pipe-tabs" style={{ display: 'flex', gap: 4, flex: 'none', overflowX: 'auto', scrollbarWidth: 'none', marginBottom: 12, padding: 4, background: 'rgba(255,255,255,0.55)', borderRadius: 13 }}>
    {tabs.map((t) => { const on = t.id === now; return <button key={t.id} type="button" role="tab" aria-selected={on} data-pipe={t.id} onClick={() => onPick(t.pipe, t.fn)}
      onDragOver={(e) => { if (on || e.dataTransfer.types.includes('text/x-qh-stage')) return; e.preventDefault(); setOver(t.id); }} onDragLeave={() => setOver('')} onDrop={(e) => { e.preventDefault(); setOver(''); const id = e.dataTransfer.getData('text/plain'); if (id) onDropCard(id, t.pipe, t.fn); }}
      style={{ flex: 'none', display: 'inline-flex', alignItems: 'center', gap: 8, height: 36, padding: '0 14px', border: 0, borderRadius: 10, background: over === t.id ? '#CFE6FF' : on ? '#fff' : 'transparent', boxShadow: on ? '0 1px 3px rgba(0,0,0,0.12)' : 'none', color: T.text, fontSize: 13.5, fontWeight: on ? 700 : 550, cursor: 'pointer', fontFamily: 'inherit', whiteSpace: 'nowrap' }}><span style={{ width: 9, height: 9, borderRadius: 3, background: t.color }} />{t.label}<span style={{ fontSize: 12, color: T.muted, fontWeight: 600 }}>{t.n}</span></button>; })}
    {canEdit && <button type="button" data-add-pipe onClick={onAdd} style={{ flex: 'none', display: 'inline-flex', alignItems: 'center', gap: 5, height: 36, padding: '0 12px', border: 0, borderRadius: 10, background: 'transparent', color: BLUE, fontSize: 13, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', whiteSpace: 'nowrap' }}><Icon name="plus" size={14} />Add pipeline</button>}
  </div>;
}

function BulkBar({ n, def, onMove, onAssign, onTask, onAll, onClear }: { n: number; def: PipeDef; onMove: (s: string) => void; onAssign: (o: string) => void; onTask: () => void; onAll: () => void; onClear: () => void }) {
  const sel: React.CSSProperties = { height: 32, borderRadius: 8, border: '1px solid #C6CDD3', background: '#fff', padding: '0 8px', fontSize: 12.5, fontWeight: 600, fontFamily: 'inherit', color: T.text };
  return <div role="toolbar" aria-label="Bulk actions" style={{ flex: 'none', display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', padding: '8px 12px', marginBottom: 8, borderRadius: 10, background: '#fff', boxShadow: '0 2px 10px rgba(0,0,0,0.08)' }}>
    <b style={{ fontSize: 13 }}>{n} selected</b><SmallBtn label="Select all" onClick={onAll} />
    <select aria-label="Move selected to stage" value="" onChange={(e) => e.target.value && onMove(e.target.value)} style={sel}><option value="">Move to stage</option>{def.stages.filter((s) => !s.hidden && s.final !== 'handoff').map((s) => <option key={s.name} value={s.name}>{titleOf(s)}</option>)}</select>
    <select aria-label="Reassign selected" value="" onChange={(e) => e.target.value && onAssign(e.target.value)} style={sel}><option value="">Give to</option>{RECRUITERS.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select>
    <SmallBtn icon="listChecks" label="Add task" onClick={onTask} /><span style={{ flex: 1 }} /><SmallBtn label="Clear" onClick={onClear} />
  </div>;
}

function RemoveStage({ def, stage, n, onClose, onOk }: { def: PipeDef; stage: string; n: number; onClose: () => void; onOk: (to: string) => void }) {
  const opts = openStages(def).filter((s) => s.name !== stage); const [to, setTo] = React.useState(opts[0]?.name || '');
  return <div data-modal-open><Modal title={`Remove “${stageTitle(stage)}”?`} subtitle={`${n} ${n === 1 ? 'person is' : 'people are'} in this stage.`} width={420} zIndex={130} onClose={onClose} footer={<><SmallBtn label="Cancel" onClick={onClose} style={{ height: 36 }} /><SmallBtn tone="primary" label="Move and remove" onClick={() => to && onOk(to)} style={{ height: 36 }} /></>}>
    <Field label="Move them to"><Select value={to} onChange={setTo} options={opts.map((s) => ({ value: s.name, label: titleOf(s) }))} /></Field>
  </Modal></div>;
}

/* ───────── secondary recruiting views (overflow menu) ───────── */
function SubView({ view, onBack, onOpenLead, toast }: any) {
  const title = ({ dashboard: 'Recruiter dashboard', reports: 'Recruiting reports', archive: 'Lead archive', automations: 'Lead automations' } as any)[view];
  return <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, margin: '14px 0 4px', flex: 'none' }}>
      <IconButton icon="chevronLeft" label="Back to pipelines" onClick={onBack} size={32} />
      <span style={{ fontSize: 16, fontWeight: 700 }}>{title}</span>
    </div>
    <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '10px 2px 24px' }}>
      {view === 'dashboard' && <RecruitDashboard onOpen={onOpenLead} />}
      {view === 'reports' && <RecruitReports />}
      {view === 'archive' && <RecruitArchive onOpen={onOpenLead} toast={toast} />}
      {view === 'automations' && <RecruitAutomations toast={toast} />}
    </div>
  </div>;
}
