import React from 'react';
import { MY_ID, MY_NAME, COMPANY, MY_ROLE, session } from './session';
import { signOut, SyncBadge } from './SyncBadge';
import { Hover } from '../lib/dc';
import { T, Icon, useToasts, ToastHost } from '../tasks/lib';
import { Modal, Field, Input, Textarea, Select, primaryBtn, ghostBtn } from '../esign/ui';
import { useShell, svc } from './store';
import { addExternalTask, makeTask } from '../tasks/bus';
import { saveFile, fmtSize } from './files';
import { PhoneTopButton } from '../phone/PhoneDock';
import { usePhone, togglePanel } from '../phone/store';
import { useEscape } from './useEscape';
import { TimeAgo } from './TimeAgo';
import { GetStartedChip } from './GetStarted';
import { useTodayCount } from './TaskDrawer';
import { usePrefs, setPrefs } from './prefs';
import { modLabel } from './shortcuts';
import { Icon as EIcon } from '../esign/ui';

type Props = {
  go: (page: string) => void;
  openCandidate: (id: string) => void;
  openTasks: () => void;
  taskCount: number;
  drivers: any[];
  carriers: any[];
  toggleTheme: () => void;
  themeDark: boolean;
  /** Phone-width layout: search collapses to an icon, secondary buttons move into "⋯". */
  narrow?: boolean;
  onOpenPalette: () => void;
  onHelp: () => void;
};

const NID = MY_ID;

/* The global C shortcut opens the Create menu when the page has no create action of its own. */
let openCreateRef: (() => void) | null = null;
export function openCreateMenu() { openCreateRef?.(); return !!openCreateRef; }

export function TopBar({ go, openTasks, drivers, carriers, toggleTheme, themeDark, narrow, onOpenPalette, onHelp }: Props) {
  const store = useShell();
  const phone = usePhone();
  const prefs = usePrefs();
  const { toasts, toast } = useToasts();
  const [menu, setMenu] = React.useState<'' | 'create' | 'notif' | 'account' | 'more'>('');
  const [modal, setModal] = React.useState<string>('');
  const fileRef = React.useRef<HTMLInputElement>(null);
  const unread = store.notifications.filter((n: any) => !n.read).length;
  React.useEffect(() => { openCreateRef = () => setMenu('create'); return () => { openCreateRef = null; }; }, []);
  const live = phone.calls.length > 0;
  const taskCount = useTodayCount(); // my open tasks due today or overdue (same list as the Tasks page)
  const moreBadge = unread > 0 || phone.missedUnseen > 0 || live;

  const carrierOpts = carriers.map((c) => ({ value: c.name, label: c.name }));
  const driverOpts = drivers.map((d) => ({ value: d.id, label: `${d.name} · ${d.carrier}` }));

  const CREATE_ITEMS = [
    { key: 'candidate', label: 'Create Candidate', icon: 'userPlus' },
    { key: 'driver', label: 'Create Driver', icon: 'user' },
    { key: 'task', label: 'Create Task', icon: 'listChecks' },
    { key: 'note', label: 'Create Note', icon: 'message' },
    { key: 'document', label: 'Upload Document', icon: 'upload' },
    { key: 'application_sent', label: 'Send Application', icon: 'send' },
    { key: 'offer', label: 'Send Offer Package', icon: 'briefcase' },
    { key: 'envelope', label: 'Start DocuSign Envelope', icon: 'sign' },
    { key: 'truck_assignment', label: 'Add Truck Assignment', icon: 'truck' },
    { key: 'carrier_form', label: 'Add Carrier Form', icon: 'building' },
    { key: 'insurance_requirement', label: 'Add Insurance Requirement', icon: 'shield' },
  ];

  const onCreate = (key: string) => {
    setMenu('');
    if (key === 'document') { fileRef.current?.click(); return; }
    if (key === 'offer') { go('docusign'); toast('Choose a package to send', 'info'); return; }
    if (key === 'envelope') { go('docusign'); toast('Start an envelope in e-Signature', 'info'); return; }
    setModal(key);
  };

  const onFile = async (f?: File) => {
    if (!f) return;
    try {
      const stored = await saveFile(f);
      svc.addRecord('document', { name: f.name, subtitle: `${fmtSize(f.size)} · uploaded`, fileId: stored.id });
      toast(`Uploaded ${f.name}${stored.persisted ? '' : ' (too large to persist — kept for this session)'}`, 'success');
    } catch { toast('Could not read that file', 'error'); }
    if (fileRef.current) fileRef.current.value = '';
  };

  return <>
    <ToastHost toasts={toasts} />
    <input ref={fileRef} type="file" style={{ display: 'none' }} onChange={(e) => onFile(e.target.files?.[0])} />

    {/* search → the command palette (an icon on phones, a field on wider screens) */}
    {narrow
      ? <Hover as="button" onClick={onOpenPalette} title={`Search (${modLabel()} K)`} aria-label="Search" data-qh-search-open style={iconBtnBox} hover={{ background: 'rgba(0,0,0,0.03)' }}><Icon name="search" size={18} /></Hover>
      : <Hover as="button" onClick={onOpenPalette} aria-label="Search" data-qh-search-open style={{ display: 'flex', alignItems: 'center', gap: 9, width: 340, maxWidth: '30vw', minWidth: 150, height: 38, padding: '0 12px', background: '#fff', border: `1px solid ${T.border}`, borderRadius: 12, cursor: 'text', color: T.faint, fontFamily: 'inherit' }} hover={{ borderColor: 'rgba(0,0,0,0.16)' }}>
        <Icon name="search" size={17} />
        <span style={{ flex: 1, textAlign: 'left', fontSize: 13, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>Search or jump to…</span>
        <span style={{ fontSize: 11, fontWeight: 600, color: T.faint, background: '#F2F2F7', border: `1px solid ${T.hair}`, borderRadius: 6, padding: '2px 6px', flex: 'none' }}>{modLabel()}K</span>
      </Hover>}
    {!narrow && <div style={{ flex: 1 }} />}

    <GetStartedChip compact={narrow} />

    {/* Create */}
    <div style={{ position: 'relative', flex: 'none' }}>
      <Hover as="button" onClick={() => setMenu(menu === 'create' ? '' : 'create')} title="Create (C)" aria-label="Create" aria-expanded={menu === 'create'} style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 7, height: narrow ? 36 : 38, width: narrow ? 36 : undefined, padding: narrow ? 0 : '0 14px', background: '#007AFF', border: 'none', borderRadius: 10, color: '#fff', fontSize: 13.5, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }} hover={{ background: '#0066D6' }}><Icon name="plus" size={17} />{!narrow && <span>Create</span>}</Hover>
      {menu === 'create' && <Dropdown onClose={() => setMenu('')} width={250} align={narrow ? 'right' : 'left'}>
        {CREATE_ITEMS.map((it) => <MenuRow key={it.key} icon={it.icon} label={it.label} onClick={() => onCreate(it.key)} />)}
      </Dropdown>}
    </div>

    {!narrow && <>
      {/* Phone */}
      <PhoneTopButton />

      {/* Tasks */}
      <Hover as="button" onClick={openTasks} title="Today’s tasks" aria-label="Today’s tasks" style={iconBtnBox} hover={{ background: 'rgba(0,0,0,0.03)' }}>
        <Icon name="list" size={18} />
        {taskCount > 0 && <span style={badge}>{taskCount}</span>}
      </Hover>

      {/* Notifications */}
      <div style={{ position: 'relative', flex: 'none' }}>
        <Hover as="button" onClick={() => setMenu(menu === 'notif' ? '' : 'notif')} title="Notifications" aria-label="Notifications" aria-expanded={menu === 'notif'} style={iconBtnBox} hover={{ background: 'rgba(0,0,0,0.03)' }}>
          <Icon name="bell" size={18} />
          {unread > 0 && <span style={{ position: 'absolute', top: 7, right: 8, width: 7, height: 7, borderRadius: 999, background: '#FF3B30', border: '1.5px solid #fff' }} />}
        </Hover>
        {menu === 'notif' && <NotificationsMenu store={store} unread={unread} onClose={() => setMenu('')} />}
      </div>

      <SyncBadge />
      {/* Help */}
      <Hover as="button" onClick={onHelp} title="Help & keyboard shortcuts (?)" aria-label="Help and keyboard shortcuts" data-qh-help style={iconBtnBox} hover={{ background: 'rgba(0,0,0,0.03)' }}><EIcon name="help" size={18} /></Hover>
    </>}

    {/* phones: everything secondary lives in "⋯" */}
    {narrow && <div style={{ position: 'relative', flex: 'none' }}>
      <Hover as="button" onClick={() => setMenu(menu === 'more' || menu === 'notif' ? '' : 'more')} title="More" aria-label="More" aria-expanded={menu === 'more'} data-qh-more style={iconBtnBox} hover={{ background: 'rgba(0,0,0,0.03)' }}>
        <Icon name="more" size={18} />
        {moreBadge && <span style={{ position: 'absolute', top: 7, right: 7, width: 7, height: 7, borderRadius: 999, background: live ? '#34C759' : '#FF3B30', border: '1.5px solid #fff' }} />}
      </Hover>
      {menu === 'more' && <Dropdown onClose={() => setMenu('')} width={250} align="right">
        <MenuRow icon="phone" label={live ? 'Current call' : 'Phone'} trailing={phone.missedUnseen > 0 && !live ? <Count n={phone.missedUnseen} red /> : null} onClick={() => { setMenu(''); togglePanel(); }} />
        <MenuRow icon="list" label="Today’s tasks" trailing={taskCount > 0 ? <Count n={taskCount} /> : null} onClick={() => { setMenu(''); openTasks(); }} />
        <MenuRow icon="bell" label="Notifications" trailing={unread > 0 ? <Count n={unread} red /> : null} onClick={() => setMenu('notif')} />
        <div style={{ borderTop: `1px solid ${T.hair}`, margin: '6px 0' }} />
        <MenuRow icon="message" label="Help & keyboard shortcuts" onClick={() => { setMenu(''); onHelp(); }} />
      </Dropdown>}
      {menu === 'notif' && <NotificationsMenu store={store} unread={unread} onClose={() => setMenu('')} />}
    </div>}

    {/* Account */}
    <div style={{ position: 'relative', flex: 'none' }}>
      <Hover as="button" onClick={() => setMenu(menu === 'account' ? '' : 'account')} aria-label="Account menu" aria-expanded={menu === 'account'} data-qh-account style={{ width: 36, height: 36, flex: 'none', borderRadius: 999, border: 'none', background: 'linear-gradient(135deg,#007AFF,#4DA2FF)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, fontWeight: 650, cursor: 'pointer' }} hover={{ opacity: 0.9 }}>{NID}</Hover>
      {menu === 'account' && <Dropdown onClose={() => setMenu('')} width={250} align="right">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '6px 8px 12px', borderBottom: `1px solid ${T.hair}`, marginBottom: 6 }}>
          <span style={{ width: 38, height: 38, borderRadius: 999, background: 'linear-gradient(135deg,#007AFF,#4DA2FF)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 13, fontWeight: 700 }}>{NID}</span>
          <div><div style={{ fontSize: 13.5, fontWeight: 650 }}>{MY_NAME}</div><div style={{ fontSize: 11.5, color: T.faint }}>{session ? `${MY_ROLE[0].toUpperCase()}${MY_ROLE.slice(1)}` : prefs.role === 'manager' ? 'Manager' : 'Recruiter'} · {COMPANY}</div></div>
        </div>
        <div style={{ padding: '4px 10px 2px', fontSize: 10.5, fontWeight: 700, letterSpacing: '0.05em', textTransform: 'uppercase', color: T.faint }}>Role · home page</div>
        <MenuRow icon="user" label="Recruiter — My day" data-role="recruiter" trailing={prefs.role === 'recruiter' ? <Icon name="check" size={14} style={{ color: '#007AFF' }} /> : null} onClick={() => { setMenu(''); setPrefs({ role: 'recruiter' }); go('dashboard'); }} />
        <MenuRow icon="users" label="Manager — Team dashboard" data-role="manager" trailing={prefs.role === 'manager' ? <Icon name="check" size={14} style={{ color: '#007AFF' }} /> : null} onClick={() => { setMenu(''); setPrefs({ role: 'manager' }); go('dashboard'); }} />
        <div style={{ borderTop: `1px solid ${T.hair}`, margin: '6px 0' }} />
        <MenuRow icon="settings" label="Settings" onClick={() => { setMenu(''); go('settings'); }} />
        <MenuRow icon="layout" label="Preferences" onClick={() => { setMenu(''); go('settings:preferences'); }} />
        <MenuRow icon={themeDark ? 'eye' : 'layout'} label={themeDark ? 'Light sidebar' : 'Dark sidebar'} onClick={() => { setMenu(''); toggleTheme(); }} />
        <MenuRow icon="message" label="Help & keyboard shortcuts" trailing={<span style={{ fontSize: 11, color: T.faint, fontWeight: 600 }}>?</span>} onClick={() => { setMenu(''); onHelp(); }} />
        <div style={{ borderTop: `1px solid ${T.hair}`, margin: '6px 0' }} />
        <MenuRow icon="ban" label="Log out" danger onClick={() => { setMenu(''); if (session) void signOut(); else toast('This is the example workspace. There is no account to sign out of.', 'info'); }} />
      </Dropdown>}
    </div>

    {/* create modals */}
    {modal && <CreateModal type={modal} carrierOpts={carrierOpts} driverOpts={driverOpts} drivers={drivers} go={go} toast={toast} onClose={() => setModal('')} />}
  </>;
}

const NOTIF: Record<string, any> = {
  action: { icon: 'alert', bg: 'rgba(255,159,10,0.16)', color: '#A05A00' },
  sign: { icon: 'sign', bg: 'rgba(0,122,255,0.12)', color: '#0066CC' },
  info: { icon: 'checkCircle', bg: 'rgba(52,199,89,0.14)', color: '#248A3D' },
};
const iconBtnBox: React.CSSProperties = { position: 'relative', width: 36, height: 36, flex: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#fff', border: `1px solid ${T.border}`, borderRadius: 10, color: '#3a3a3c', cursor: 'pointer' };
const badge: React.CSSProperties = { position: 'absolute', top: -5, right: -5, minWidth: 17, height: 17, padding: '0 4px', borderRadius: 999, background: '#007AFF', color: '#fff', fontSize: 10, fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center', border: '1.5px solid #fff' };

function Dropdown({ children, onClose, width = 240, align = 'right' }: any) {
  // registered once on the shared Escape stack — Esc closes the menu on top
  useEscape(onClose);
  return <><div onClick={onClose} style={{ position: 'fixed', inset: 0, zIndex: 40 }} />
    <div role="menu" data-qh-dropdown style={{ position: 'absolute', top: 46, [align]: 0, zIndex: 41, width, maxWidth: 'calc(100vw - 16px)', maxHeight: 'calc(100vh - 80px)', overflowY: 'auto', background: '#fff', border: `1px solid ${T.border}`, borderRadius: 14, boxShadow: '0 16px 40px rgba(0,0,0,0.16)', padding: 6 } as React.CSSProperties}>{children}</div></>;
}
function MenuRow({ icon, label, onClick, danger, trailing, ...rest }: any) {
  return <Hover as="button" role="menuitem" onClick={onClick} {...rest} style={{ display: 'flex', alignItems: 'center', gap: 11, width: '100%', textAlign: 'left', padding: '9px 10px', border: 'none', background: 'transparent', borderRadius: 9, fontSize: 13, cursor: 'pointer', color: danger ? '#C62820' : T.text, fontFamily: 'inherit' }} hover={{ background: danger ? 'rgba(255,59,48,0.08)' : 'rgba(0,0,0,0.05)' }}><Icon name={icon} size={16} style={{ color: danger ? '#C62820' : T.muted }} /><span style={{ flex: 1, minWidth: 0 }}>{label}</span>{trailing}</Hover>;
}
function Count({ n, red }: { n: number; red?: boolean }) {
  return <span style={{ minWidth: 18, height: 18, padding: '0 5px', borderRadius: 999, background: red ? '#FF3B30' : '#007AFF', color: '#fff', fontSize: 10.5, fontWeight: 700, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>{n}</span>;
}
function NotificationsMenu({ store, unread, onClose }: any) {
  return <Dropdown onClose={onClose} width={340} align="right">
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '4px 8px 8px' }}>
      <span style={{ fontSize: 14, fontWeight: 700 }}>Notifications</span>
      {unread > 0 && <button onClick={() => svc.markAllRead()} style={{ border: 'none', background: 'transparent', color: '#007AFF', fontSize: 12, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}>Mark all read</button>}
    </div>
    <div style={{ maxHeight: 360, overflowY: 'auto' }}>
      {store.notifications.length === 0 && <div style={{ fontSize: 12.5, color: T.faint, padding: 16, textAlign: 'center' }}>You're all caught up.</div>}
      {store.notifications.map((n: any) => <button key={n.id} onClick={() => svc.markRead(n.id)} style={{ display: 'flex', gap: 10, width: '100%', textAlign: 'left', padding: '9px 8px', border: 'none', borderTop: `1px solid ${T.hair}`, background: n.read ? 'transparent' : 'rgba(0,122,255,0.04)', cursor: 'pointer', borderRadius: 8, fontFamily: 'inherit' }}>
        <span style={{ width: 28, height: 28, flex: 'none', borderRadius: 999, background: NOTIF[n.kind]?.bg || '#F2F2F7', color: NOTIF[n.kind]?.color || T.muted, display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Icon name={NOTIF[n.kind]?.icon || 'bell'} size={14} /></span>
        <div style={{ flex: 1, minWidth: 0 }}><div style={{ fontSize: 12.5, fontWeight: 600 }}>{n.title}</div>{n.body && <div style={{ fontSize: 11.5, color: T.muted, marginTop: 1 }}>{n.body}</div>}<div style={{ fontSize: 10.5, color: T.faint, marginTop: 2 }}><TimeAgo iso={n.at} /></div></div>
        {!n.read && <span style={{ width: 7, height: 7, flex: 'none', borderRadius: 999, background: '#007AFF', marginTop: 6 }} />}
      </button>)}
    </div>
  </Dropdown>;
}

/* ───────────── create modals ───────────── */
function CreateModal({ type, carrierOpts, driverOpts, drivers, go, toast, onClose }: any) {
  const CFG: Record<string, any> = {
    candidate: { title: 'Create candidate', sub: 'Add a new applicant to the hiring pipeline.', fields: [['name', 'Full name', 'text'], ['phone', 'Phone', 'text'], ['email', 'Email', 'text'], ['carrier', 'Hiring carrier', 'select', carrierOpts], ['position', 'Position', 'select', [{ value: 'Company Driver', label: 'Company Driver' }, { value: 'Owner Operator', label: 'Owner Operator' }]]], after: () => go('pipeline') },
    driver: { title: 'Create driver', sub: 'Add a driver record.', fields: [['name', 'Full name', 'text'], ['phone', 'Phone', 'text'], ['email', 'Email', 'text'], ['carrier', 'Carrier', 'select', carrierOpts], ['cdl', 'CDL class', 'select', [{ value: 'A', label: 'Class A' }, { value: 'B', label: 'Class B' }, { value: 'C', label: 'Class C' }]]] },
    task: { title: 'Create task', sub: 'Add a task to the workdeck.', fields: [['title', 'Task title', 'text'], ['due', 'Due date', 'date'], ['priority', 'Priority', 'select', [{ value: 'normal', label: 'Normal' }, { value: 'high', label: 'High' }, { value: 'urgent', label: 'Urgent' }, { value: 'low', label: 'Low' }]], ['assignee', 'Assignee', 'text']] },
    note: { title: 'Create note', sub: 'Save a note to the activity log.', fields: [['title', 'Title', 'text'], ['detail', 'Note', 'area']] },
    application_sent: { title: 'Send application', sub: 'Email a driver application link.', fields: [['driver', 'Candidate', 'select', driverOpts], ['template', 'Template', 'select', [{ value: 'standard', label: 'Standard Application' }, { value: 'oo', label: 'Owner-Operator Application' }]]] },
    truck_assignment: { title: 'Add truck assignment', sub: 'Assign equipment to a driver.', fields: [['carrier', 'Carrier', 'select', carrierOpts], ['unit', 'Unit number', 'text'], ['vin', 'VIN', 'text'], ['plate', 'Plate', 'text'], ['trailer', 'Trailer (optional)', 'text']] },
    carrier_form: { title: 'Add carrier form', sub: 'Create a carrier folder entry.', fields: [['name', 'Carrier name', 'text'], ['dot', 'DOT number', 'text'], ['mc', 'MC number', 'text'], ['contact', 'Contact person', 'text'], ['email', 'Contact email', 'text']] },
    insurance_requirement: { title: 'Add insurance requirement', sub: 'Define a coverage rule for carrier eligibility.', fields: [['coverageType', 'Coverage type', 'select', [{ value: 'Auto Liability', label: 'Auto Liability' }, { value: 'Cargo', label: 'Cargo' }, { value: 'General Liability', label: 'General Liability' }, { value: 'Occupational Accident', label: 'Occupational Accident' }, { value: 'Physical Damage', label: 'Physical Damage' }, { value: 'Workers Comp', label: 'Workers Compensation' }]], ['provider', 'Provider', 'text'], ['amount', 'Coverage amount', 'text'], ['expiration', 'Expiration date', 'date']] },
  };
  const cfg = CFG[type];
  const [vals, setVals] = React.useState<any>(() => { const o: any = {}; cfg.fields.forEach((f: any) => { o[f[0]] = f[2] === 'select' ? (f[3]?.[0]?.value ?? '') : ''; }); return o; });
  const set = (k: string, v: any) => setVals((s: any) => ({ ...s, [k]: v }));

  const save = () => {
    if (type === 'task') {
      if (!vals.title?.trim()) { toast('Add a task title', 'error'); return; }
      addExternalTask(makeTask({ title: vals.title, due: vals.due || null, priority: vals.priority || 'normal', assignee: (vals.assignee || MY_ID).slice(0, 2).toUpperCase(), createdBy: MY_NAME }));
      svc.logActivity('task', `Task created — ${vals.title}`, vals.assignee ? `Assigned to ${vals.assignee}` : '');
      svc.notify('info', 'Task created', vals.title);
      toast('Task created', 'success'); onClose(); return;
    }
    if (type === 'note') {
      if (!vals.title?.trim() && !vals.detail?.trim()) { toast('Write a note', 'error'); return; }
      svc.logActivity('note', vals.title || 'Note', vals.detail || '');
      svc.notify('info', 'Note saved', vals.title || vals.detail?.slice(0, 40));
      toast('Note saved', 'success'); onClose(); return;
    }
    if (type === 'application_sent') {
      const d = drivers.find((x: any) => x.id === vals.driver);
      svc.addRecord('application_sent', { title: `Application — ${d?.name || 'driver'}`, subtitle: `${vals.template || 'standard'} template`, ...vals });
      toast('Application sent', 'success'); onClose(); return;
    }
    // generic record types
    const req = cfg.fields[0][0];
    if (!String(vals[req] || '').trim()) { toast(`${cfg.fields[0][1]} is required`, 'error'); return; }
    const title = vals.name || vals.title || vals.coverageType || vals.unit || cfg.title;
    svc.addRecord(type, { ...vals, title, subtitle: vals.carrier || vals.provider || vals.dot || '' });
    toast(`${cfg.title.replace(/^(Create|Add) /, '')} saved`, 'success');
    cfg.after?.();
    onClose();
  };

  return <Modal title={cfg.title} subtitle={cfg.sub} width={520} onClose={onClose}
    footer={<><Hover as="button" onClick={onClose} style={ghostBtn} hover={{ background: 'rgba(0,0,0,0.04)' }}>Cancel</Hover><Hover as="button" onClick={save} style={primaryBtn} hover={{ background: '#0066D6' }}>Save</Hover></>}>
    {cfg.fields.map((f: any) => <Field key={f[0]} label={f[1]}>
      {f[2] === 'select' ? <Select value={vals[f[0]]} onChange={(v: string) => set(f[0], v)} options={f[3]} />
        : f[2] === 'area' ? <Textarea rows={3} value={vals[f[0]]} onChange={(e: any) => set(f[0], e.target.value)} />
        : <Input type={f[2] === 'date' ? 'date' : 'text'} value={vals[f[0]]} onChange={(e: any) => set(f[0], e.target.value)} />}
    </Field>)}
  </Modal>;
}

