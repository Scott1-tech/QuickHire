/* Command palette catalogue: pages, actions, records and settings, built
   fresh from the stores each time the palette opens or the query changes. */
import { appNav } from './nav';
import { requestIntent } from './intents';
import { showUndo, showSnack } from './undo';
import { pushRecent } from './recent';
import { setPrefs, getPrefs } from './prefs';
import { store as shellStore } from './store';
import { listFiles, openFile } from './files';
import { store as hStore } from '../hire/store';
import { store as rStore } from '../recruit/store';
import { store as esignStore } from '../esign/store';
import { loadTasks } from '../tasks/persist';
import { dueInfo } from '../tasks/lib';

const dueText = (t: any) => { const d = dueInfo(t); return d.group === 'none' ? 'No due date' : d.overdue ? `Overdue · ${d.label}` : `Due ${d.label.toLowerCase() === 'today' || d.label.toLowerCase() === 'tomorrow' ? d.label.toLowerCase() : d.label}`; };
import { callNumber, simulateIncoming, openPanel } from '../phone/store';
import { normalizePhone } from '../phone/number';
import * as S from '../pipes/service';
import { stageOf, pipeOfDriver, planMove, lifecycleLabel } from '../pipes/lifecycle';
import { PIPE_META } from '../pipes/lifecycle';
import { PipeKey } from '../pipes/stages';
import { SETTINGS_NAV } from '../data';
import { GO_KEYS } from './shortcuts';

export type Group = 'Recent' | 'Actions' | 'Pages' | 'Drivers' | 'Leads' | 'Carriers' | 'Tasks' | 'Envelopes' | 'Documents' | 'Settings' | 'Move';
export const GROUP_ORDER: Group[] = ['Recent', 'Actions', 'Pages', 'Drivers', 'Leads', 'Tasks', 'Envelopes', 'Documents', 'Carriers', 'Settings', 'Move'];

export interface Cmd {
  id: string;
  title: string;
  subtitle?: string;
  keywords?: string[];
  group: Group;
  icon: string;
  hint?: string;          // right-aligned (shortcut, "Enter to choose…")
  boost?: number;
  run?: () => void;       // leaf command
  children?: () => Cmd[]; // opens a sub-list (e.g. "Move X to…")
  recentAs?: { title: string; subtitle?: string; icon?: string };
}

const settingsKey = (label: string) => label.toLowerCase().replace(/[^a-z]/g, '');
const PAGE_ICON: Record<string, string> = { dashboard: 'layout', pipelines: 'filter', drivers: 'truck', compliance: 'shield', docusign: 'sign', messages: 'message', calls: 'phone', anna: 'sparkles', tasks: 'listChecks', reports: 'barChart', integrations: 'zap', settings: 'settings', insights: 'trendingUp', carriers: 'building' };

/** Remember what was opened so it shows under "Recent" next time. */
export function remember(c: Cmd) { if (c.recentAs) pushRecent({ id: c.id, title: c.recentAs.title, subtitle: c.recentAs.subtitle, icon: c.recentAs.icon || c.icon }); }

function moveTargets(pipe: PipeKey, r: any): Cmd[] {
  const P = S.pipes(); const def = P[pipe]; const cur = stageOf(pipe, r);
  return def.stages.filter((s) => s.name !== cur).map((s) => {
    const plan = planMove(def, r, s.name);
    const label = s.label || s.name;
    const needsForm = plan.kind === 'reason' || plan.kind === 'quit' || plan.kind === 'risk';
    const missing = 'missing' in plan ? plan.missing : [];
    const sub = needsForm ? 'Needs a reason — opens the record' : missing.length ? `${missing.length} open requirement${missing.length === 1 ? '' : 's'} — will be noted on the timeline` : plan.kind === 'handoff' ? `Hand off to ${PIPE_META[(plan as any).to as PipeKey]?.label || 'next pipeline'}` : `${PIPE_META[pipe].label} pipeline`;
    return {
      id: `move:${r.id}:${s.name}`, title: `Move ${r.name} to ${label}`, subtitle: sub, group: 'Move' as Group, icon: needsForm ? 'alert' : 'arrowRight',
      run: () => {
        if (needsForm) { if (pipe === 'leads') appNav().openLead(r.id); else appNav().openDriver(r.id); showSnack('Choose the reason from the record’s stage menu', 'info'); return; }
        const res = plan.kind === 'handoff' ? S.handoff(pipe, r.id, missing.map((m) => m.label)) : S.moveRecord(pipe, r.id, s.name, { override: missing.map((m) => m.label) });
        if (!res.ok) { showSnack(res.message, res.kind === 'danger' ? 'danger' : 'warning'); return; }
        if (res.undo) showUndo(res.message, res.undo.undo); else showSnack(res.message);
      },
    };
  });
}

function recordPipe(kind: 'lead' | 'driver', r: any): PipeKey { return kind === 'lead' ? 'leads' : pipeOfDriver(r); }

/** All commands for the current query. `query` lets us expand "move …" combos lazily. */
export function buildCommands(query = ''): Cmd[] {
  const nav = appNav();
  const out: Cmd[] = [];
  const q = query.trim().toLowerCase();

  /* actions */
  const action = (id: string, title: string, icon: string, run: () => void, extra: Partial<Cmd> = {}) => out.push({ id: 'act:' + id, title, icon, group: 'Actions', run, ...extra });
  action('new-lead', 'New lead', 'userPlus', () => { nav.go('recruiting'); requestIntent('newLead'); }, { keywords: ['add lead', 'create lead', 'driver lead'], boost: 30 });
  action('new-task', 'New task', 'listChecks', () => { nav.go('tasks'); requestIntent('newTask'); }, { keywords: ['add task', 'create task', 'todo', 'follow up'], boost: 30 });
  action('send-signature', 'Send for signature', 'sign', () => { nav.go('docusign'); requestIntent('sendEnvelope'); }, { keywords: ['envelope', 'e-sign', 'docusign', 'offer', 'packet'], boost: 25 });
  action('simulate-call', 'Simulate incoming call', 'phoneIncoming', () => { simulateIncoming(); }, { keywords: ['ring', 'inbound', 'phone', 'demo'] });
  action('dialer', 'Open phone dialer', 'phone', () => openPanel('dialer'), { keywords: ['call', 'dial', 'ringcentral'] });
  action('invite', 'Invite a teammate', 'users', () => { nav.openSettings('usersroles'); requestIntent('invite'); }, { keywords: ['team', 'user', 'add user', 'recruiter'] });
  action('help', 'Keyboard shortcuts & help', 'help', () => nav.openHelp(), { keywords: ['shortcuts', 'keys', 'hotkeys', '?'] , hint: '?' });
  const role = getPrefs().role;
  action('role', role === 'recruiter' ? 'Switch to Manager view' : 'Switch to Recruiter view (My day)', 'users', () => { setPrefs({ role: role === 'recruiter' ? 'manager' : 'recruiter' }); nav.go('dashboard'); }, { keywords: ['role', 'home', 'my day', 'dashboard', 'manager', 'recruiter'] });
  const dens = getPrefs().density;
  action('density', dens === 'compact' ? 'Use comfortable density' : 'Use compact density', 'layout', () => { setPrefs({ density: dens === 'compact' ? 'comfortable' : 'compact' }); showSnack(`Density: ${dens === 'compact' ? 'Comfortable' : 'Compact'}`, 'info'); }, { keywords: ['rows', 'spacing', 'dense', 'padding'] });

  /* pages */
  const goKey: Record<string, string> = {}; Object.entries(GO_KEYS).forEach(([k, v]) => { goKey[v.page] = 'G ' + k.toUpperCase(); });
  nav.pages().forEach((p) => out.push({ id: 'page:' + p.key, title: p.label, subtitle: 'Go to page', icon: PAGE_ICON[p.key] || 'arrowRight', group: 'Pages', hint: goKey[p.key], keywords: ['go to', 'open', p.key], run: () => nav.go(p.key), recentAs: { title: p.label, subtitle: 'Page' } }));
  out.push({ id: 'page:carriers', title: 'Carriers', subtitle: 'Carrier folders', icon: 'building', group: 'Pages', keywords: ['go to', 'carrier folders', 'dot', 'mc'], run: () => nav.go('carriers'), recentAs: { title: 'Carriers', subtitle: 'Page' } });

  /* settings sections */
  SETTINGS_NAV.forEach((label: string) => { const key = settingsKey(label); out.push({ id: 'set:' + key, title: `Settings → ${label}`, icon: 'settings', group: 'Settings', keywords: ['settings', 'configure', label], run: () => nav.openSettings(key), recentAs: { title: `Settings → ${label}` } }); });

  /* drivers (hiring / active / inactive) */
  (hStore.drivers || []).filter((d: any) => !d.archived).forEach((d: any) => {
    const pipe = pipeOfDriver(d);
    const sub = `${lifecycleLabel(d)}${d.carrier ? ' · ' + d.carrier : ''}`;
    out.push({ id: 'drv:' + d.id, title: d.name, subtitle: sub, icon: 'truck', group: 'Drivers', keywords: [d.phone, d.email, d.carrier, d.truckNo, 'driver'].filter(Boolean), run: () => nav.openDriver(d.id), recentAs: { title: d.name, subtitle: sub, icon: 'truck' } });
    if (normalizePhone(d.phone).dialable && d.phone !== '(555) 010-0000') out.push({ id: 'call:' + d.id, title: `Call ${d.name}`, subtitle: d.phone, icon: 'phone', group: 'Actions', keywords: ['phone', 'dial', 'ring'], run: () => { callNumber(d.phone, { name: d.name, recordId: d.id, kind: 'driver' }); } });
    out.push({ id: 'moveto:' + d.id, title: `Move ${d.name} to…`, subtitle: `Now: ${stageOf(pipe, d)}`, icon: 'arrowRight', group: 'Actions', hint: '↵ choose stage', keywords: ['stage', 'move', 'advance'], children: () => moveTargets(pipe, d) });
  });

  /* leads (open, not yet handed to Hiring) */
  S.records('leads').forEach((l: any) => {
    const sub = `Lead · ${l.stageName}${l.location ? ' · ' + l.location : ''}`;
    out.push({ id: 'lead:' + l.id, title: l.name, subtitle: sub, icon: 'userPlus', group: 'Leads', keywords: [l.phone, l.email, l.source, 'lead'].filter(Boolean), run: () => nav.openLead(l.id), recentAs: { title: l.name, subtitle: sub, icon: 'userPlus' } });
    if (normalizePhone(l.phone).dialable && !l.consent?.doNotContact) out.push({ id: 'call:' + l.id, title: `Call ${l.name}`, subtitle: l.phone, icon: 'phone', group: 'Actions', keywords: ['phone', 'dial', 'ring'], run: () => { callNumber(l.phone, { name: l.name, recordId: l.id, kind: 'lead' }); } });
    out.push({ id: 'moveto:' + l.id, title: `Move ${l.name} to…`, subtitle: `Now: ${l.stageName}`, icon: 'arrowRight', group: 'Actions', hint: '↵ choose stage', keywords: ['stage', 'move', 'advance', 'hiring'], children: () => moveTargets(recordPipe('lead', l), l) });
  });

  /* "move robert docs" — expand record × stage combos only when asked */
  if (/^mo(v(e)?)?\b/.test(q) && q.length > 5) {
    (hStore.drivers || []).filter((d: any) => !d.archived).forEach((d: any) => out.push(...moveTargets(pipeOfDriver(d), d)));
    S.records('leads').forEach((l: any) => out.push(...moveTargets('leads', l)));
  }

  /* carriers */
  (hStore.carriers || []).forEach((c: any) => out.push({ id: 'car:' + c.id, title: c.name, subtitle: `Carrier · DOT ${c.dot || '—'}${c.mc ? ' · ' + c.mc : ''}`, icon: 'building', group: 'Carriers', keywords: [c.dot, c.mc, c.dba, 'carrier'].filter(Boolean), run: () => nav.go('carriers'), recentAs: { title: c.name, subtitle: 'Carrier', icon: 'building' } }));

  /* tasks */
  loadTasks().slice(0, 400).forEach((t: any) => out.push({ id: 'task:' + t.id, title: t.title, subtitle: `Task · ${t.status === 'complete' ? 'Done' : dueText(t)}${t.related ? ' · ' + t.related : ''}`, icon: t.status === 'complete' ? 'checkCircle' : 'listChecks', group: 'Tasks', keywords: [t.related, t.carrier, ...(t.tags || []), 'task'].filter(Boolean), boost: t.status === 'complete' ? -40 : 0, run: () => { nav.go('tasks'); requestIntent('openTask', t.id); }, recentAs: { title: t.title, subtitle: 'Task', icon: 'listChecks' } }));

  /* envelopes */
  (esignStore.envelopes || []).filter((e: any) => !e.deletedAt).forEach((e: any) => out.push({ id: 'env:' + e.id, title: e.title, subtitle: `Envelope · ${e.status}${e.driverName ? ' · ' + e.driverName : ''}`, icon: 'sign', group: 'Envelopes', keywords: [e.driverName, e.carrier, e.status, 'envelope', 'signature'].filter(Boolean), run: () => { nav.go('docusign'); requestIntent('openEnvelope', e.id); }, recentAs: { title: e.title, subtitle: 'Envelope', icon: 'sign' } }));

  /* documents: uploaded files, driver documents with files, envelope documents */
  const seenFiles = new Set<string>();
  (hStore.drivers || []).forEach((d: any) => (d.documents || []).filter((x: any) => x.fileId).forEach((x: any) => { seenFiles.add(x.fileId); out.push({ id: 'doc:' + x.fileId, title: x.fileName || x.name, subtitle: `Document · ${x.name} · ${d.name}`, icon: 'fileText', group: 'Documents', keywords: [d.name, x.name, 'document', 'file'], run: () => { if (!openFile(x.fileId)) nav.openDriver(d.id); } }); }));
  listFiles().filter((f) => !seenFiles.has(f.id)).slice(0, 80).forEach((f) => out.push({ id: 'doc:' + f.id, title: f.name, subtitle: 'Uploaded file', icon: 'fileText', group: 'Documents', keywords: ['document', 'file', 'upload'], run: () => { if (!openFile(f.id)) showSnack('That file is no longer available', 'warning'); } }));
  (esignStore.envelopes || []).filter((e: any) => !e.deletedAt).forEach((e: any) => (e.documents || []).forEach((doc: any, i: number) => out.push({ id: `edoc:${e.id}:${i}`, title: doc.name, subtitle: `Envelope document · ${e.title}`, icon: 'fileText', group: 'Documents', keywords: [e.driverName, 'document', 'pdf'].filter(Boolean), boost: -10, run: () => { nav.go('docusign'); requestIntent('openEnvelope', e.id); } })));
  (shellStore.records || []).filter((r: any) => r.type === 'document' && r.data?.fileId && !seenFiles.has(r.data.fileId)).forEach((r: any) => out.push({ id: 'rec:' + r.id, title: r.title, subtitle: r.subtitle || 'Document', icon: 'fileText', group: 'Documents', run: () => { if (!openFile(r.data.fileId)) showSnack('That file is no longer available', 'warning'); } }));

  return out;
}
