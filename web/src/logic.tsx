import React from 'react';
import {
  CARRIERS, CARRIER_LIST, TRUCKS_TBL, STAGES, STAGE_TITLES,
  STAGE_DOT, TEMPLATES, PACKAGES, INTEGRATIONS,
  SETTINGS_NAV, AVATAR_COLORS, ICONS,
} from './data';
import { svc as hireSvc, store as hireStore } from './hire/store';
import { store as esignStore } from './esign/store';
import { fmtAgo, hydrateRemote, sourceMeta, store as recruitStore } from './recruit/store';

const waitingEnvelopes = () => esignStore.envelopes.filter((e: any) => ['sent', 'viewed', 'expiring_soon'].includes(e.status));
/** Every required document that is missing, pending or about to expire. */
function documentGaps(drivers: any[]) {
  return drivers.flatMap((d) => (d.documents || []).filter((x: any) => x.required).flatMap((x: any) => {
    const left = x.exp ? Math.ceil((+new Date(x.exp) - Date.now()) / 864e5) : null; const expiring = left !== null && left <= 30;
    if (x.status === 'collected' && !expiring) return [];
    return [{ driverId: d.id, driver: d.name, carrier: d.carrier, doc: x.name, status: x.status === 'missing' ? 'Missing' : 'Pending', expiry: x.exp ? new Date(x.exp).toLocaleDateString() : '—', daysLeft: expiring ? left : null, days: left === null ? '—' : `${left}d`, daysColor: expiring ? '#C62820' : '#6E6E73' }];
  }));
}

/**
 * Base class holding all QuickHire state, static data, helpers and the renderVals()
 * view-model builder — a faithful port of the design-code component. The concrete
 * QuickHire component subclasses this and supplies render().
 */
export class QuickHireLogic extends React.Component<any, any> {
  CARRIERS = CARRIERS;
  CARRIER_LIST = CARRIER_LIST;
  TRUCKS_TBL = TRUCKS_TBL;
  STAGES = STAGES;
  STAGE_TITLES = STAGE_TITLES;
  STAGE_DOT = STAGE_DOT;
  TEMPLATES = TEMPLATES;
  PACKAGES = PACKAGES;
  INTEGRATIONS = INTEGRATIONS;
  SETTINGS_NAV = SETTINGS_NAV;
  AVATAR_COLORS = AVATAR_COLORS;
  ICONS = ICONS;

  _key?: (e: KeyboardEvent) => void;
  _drag?: string | null;

  state: any = {
    page: 'dashboard',
    theme: null,
    collapsed: false,
    candidateId: '',
    profileTab: 'overview',
    dsTab: 'home',
    builderOpen: false,
    missingSheetOpen: false,
    paletteOpen: false,
    paletteQuery: '',
    pipelineFilter: 'all',
    compFilter: 'all',
    settingsSection: 'integrations',
    threadId: '',
    composerText: '',
    channel: 'email',
    activeTool: null,
    placedFields: [
      { id: 'pf1', label: 'Driver Name', kind: 'autofill', top: 196, left: 60, w: 150, color: 'green', required: true, editable: false, locked: false },
      { id: 'pf2', label: 'Signature', kind: 'signature', top: 470, left: 60, w: 170, color: 'red', required: true, editable: true, locked: false },
    ],
    selectedFieldId: null,
    toasts: [],
    carrierIdx: 0,
    integ: { docusign: true, ringcentral: true, gmail: false, fmcsa: true, tenstreet: false, drive: true, onedrive: false, slack: false },
    settingsToggles: { twofa: true, sso: false, audit: true, notify: true },
    driverView: 'drivers', carrierProfileId: null, carrierTab: 'overview', dotLookup: '', dotSheetOpen: false,
  };

  // ---------- icons ----------
  ic(name: string, size?: number) {
    return React.createElement('svg', { width: size || 18, height: size || 18, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', dangerouslySetInnerHTML: { __html: this.ICONS[name] } });
  }

  // ---------- helpers ----------
  drivers() { return hireStore.drivers.filter((d: any) => !d.archived); }
  effTheme() { return this.state.theme || this.props.sidebarTheme || 'light'; }
  avatarColor(name: string) { let h = 0; for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0; return this.AVATAR_COLORS[h % this.AVATAR_COLORS.length]; }
  initials(name: string) { return name.split(' ').map((w: string) => w[0]).slice(0, 2).join('').toUpperCase(); }
  riskColor(r: string) { return r === 'Low' ? '#34C759' : r === 'Medium' ? '#FF9F0A' : '#FF3B30'; }
  scoreColor(s: number) { return s >= 85 ? '#248A3D' : s >= 70 ? '#A05A00' : '#C62820'; }

  chip(kind: string): any {
    const map: Record<string, string[]> = {
      Complete: ['rgba(52,199,89,0.12)', '#248A3D', '#34C759'],
      complete: ['rgba(52,199,89,0.12)', '#248A3D', '#34C759'],
      Pending: ['rgba(255,159,10,0.14)', '#A05A00', '#FF9F0A'],
      pending: ['rgba(255,159,10,0.14)', '#A05A00', '#FF9F0A'],
      Missing: ['rgba(255,59,48,0.12)', '#C62820', '#FF3B30'],
      missing: ['rgba(255,59,48,0.12)', '#C62820', '#FF3B30'],
      'In Progress': ['rgba(0,122,255,0.12)', '#0066CC', '#007AFF'],
      Neutral: ['#F2F2F7', '#6E6E73', '#8E8E93'],
    };
    const m = map[kind] || map.Neutral;
    return { style: { display: 'inline-flex', alignItems: 'center', gap: '5px', fontSize: '11.5px', fontWeight: 600, padding: '3px 9px', borderRadius: '999px', background: m[0], color: m[1], whiteSpace: 'nowrap' }, dot: m[2] };
  }
  stageChip(stage: string): any {
    const k = stage === 'Hired' ? 'Complete' : stage === 'Offer' || stage === 'Onboarding' ? 'In Progress' : stage === 'Lead' ? 'Neutral' : 'Pending';
    const c = this.chip(k);
    return { style: c.style, dot: this.STAGE_DOT[stage] || c.dot };
  }
  channelChip(ch: string): any {
    const blue = ch === 'Email';
    return { display: 'inline-flex', alignItems: 'center', fontSize: '10px', fontWeight: 700, letterSpacing: '0.02em', padding: '1px 6px', borderRadius: '5px', background: blue ? 'rgba(0,122,255,0.12)' : 'rgba(52,199,89,0.12)', color: blue ? '#0066CC' : '#248A3D', flex: 'none' };
  }
  toggleStyle(on: boolean): any { return { width: '40px', height: '24px', flex: 'none', borderRadius: '999px', border: 'none', cursor: 'pointer', padding: '2px', background: on ? '#34C759' : '#E5E5EA', display: 'flex', justifyContent: on ? 'flex-end' : 'flex-start', transition: 'background .2s' }; }
  knobStyle(): any { return { width: '20px', height: '20px', borderRadius: '999px', background: '#fff', boxShadow: '0 1px 3px rgba(0,0,0,0.25)', display: 'block' }; }
  prioColor(p: string) { return ({ urgent: '#FF3B30', high: '#FF9F0A', normal: '#007AFF', low: '#8E8E93', done: '#34C759' } as Record<string, string>)[p] || '#8E8E93'; }
  statusChipFor(status: string): any {
    const m: Record<string, string> = {
      Active: 'Complete', Compliant: 'Complete', Available: 'Complete', Connected: 'Complete',
      'On-trip': 'In Progress', 'In-Transit': 'In Progress', Assigned: 'In Progress', Review: 'In Progress',
      Home: 'Neutral', Unassigned: 'Pending', Shop: 'Pending', Expiring: 'Pending',
      Inactive: 'Neutral', Missing: 'Missing', Expired: 'Missing',
    };
    return this.chip(m[status] || 'Neutral');
  }
  makeDonut(segments: any[], size?: number, stroke?: number) {
    size = size || 130; stroke = stroke || 20;
    const r = (size - stroke) / 2, c = 2 * Math.PI * r; let off = 0;
    const track = React.createElement('circle', { cx: size / 2, cy: size / 2, r, fill: 'none', stroke: '#F2F2F7', strokeWidth: stroke });
    const arcs = segments.map((s, i) => { const len = c * s.pct / 100; const el = React.createElement('circle', { key: i, cx: size! / 2, cy: size! / 2, r, fill: 'none', stroke: s.color, strokeWidth: stroke, strokeDasharray: len + ' ' + (c - len), strokeDashoffset: -off, strokeLinecap: 'butt' }); off += len; return el; });
    return React.createElement('svg', { width: size, height: size, viewBox: '0 0 ' + size + ' ' + size }, React.createElement('g', { transform: 'rotate(-90 ' + size / 2 + ' ' + size / 2 + ')' }, track, ...arcs));
  }
  integrationsVM() {
    const S = this.state;
    return this.INTEGRATIONS.map((i: any) => { const on = S.integ[i.key]; return { ...i, statusDot: on ? '#34C759' : '#C7C7CC', statusText: on ? (i.sync || 'Connected') : 'Not connected',
      primaryLabel: on ? 'Disconnect' : 'Connect', primaryStyle: { flex: 1, height: '32px', fontSize: '12.5px', fontWeight: 600, borderRadius: '9px', cursor: 'pointer', border: on ? '1px solid rgba(0,0,0,0.12)' : 'none', background: on ? '#fff' : '#007AFF', color: on ? '#C62820' : '#fff' },
      onPrimary: () => { this.setState((s: any) => ({ integ: { ...s.integ, [i.key]: !s.integ[i.key] } })); this.toast(on ? 'Disconnected' : 'Connected', i.name, on ? 'warning' : 'success'); },
      onTest: () => this.toast('Connection OK', i.name + ' responding', 'success') }; });
  }

  // ---------- actions ----------
  go(page: string) { this.setState({ page, paletteOpen: false }); }
  toast(title: string, body?: string, type?: string) {
    const id = 'to' + Date.now() + Math.random();
    const conf = (({ success: ['rgba(52,199,89,0.16)', '#248A3D', 'check'], warning: ['rgba(255,159,10,0.18)', '#A05A00', 'alert'], danger: ['rgba(255,59,48,0.14)', '#C62820', 'alert'], info: ['rgba(0,122,255,0.14)', '#0066CC', 'check'] } as Record<string, string[]>)[type || 'success']);
    const t = { id, title, body: body || '', type: type || 'success', iconBg: conf[0], iconFg: conf[1], iconName: conf[2] };
    this.setState((s: any) => ({ toasts: [...s.toasts, t] }));
    setTimeout(() => this.setState((s: any) => ({ toasts: s.toasts.filter((x: any) => x.id !== id) })), 3600);
  }
  openCand(id: string) { this.setState({ candidateId: id, page: 'profile', profileTab: 'overview', paletteOpen: false }); }
  componentDidMount() {
    this._key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && (e.key === 'k' || e.key === 'K')) { e.preventDefault(); this.setState((s: any) => ({ paletteOpen: !s.paletteOpen, paletteQuery: '' })); }
      if (e.key === 'Escape') this.setState({ paletteOpen: false, missingSheetOpen: false });
    };
    window.addEventListener('keydown', this._key);
    hydrateRemote().then(() => this.forceUpdate());
  }
  componentWillUnmount() { if (this._key) window.removeEventListener('keydown', this._key); }

  addField(label: string, kind: string, color: string) { this.addFieldAt(label, kind, color, 196 + (this.state.placedFields.length * 6), 320); }
  addFieldAt(label: string, kind: string, color: string, top: number, left: number) {
    const id = 'pf' + Date.now();
    this.setState((s: any) => ({ placedFields: [...s.placedFields, { id, label, kind, top, left, w: kind === 'checkbox' ? 28 : 150, color, required: kind === 'signature', editable: kind === 'text' || kind === 'autofill', locked: false }], selectedFieldId: id, activeTool: null }));
    this.toast('Field added', label, 'success');
  }
  updField(id: string, prop: string) { this.setState((s: any) => ({ placedFields: s.placedFields.map((f: any) => f.id === id ? { ...f, [prop]: !f[prop] } : f) })); }

  renderVals(): any {
    const S = this.state;
    const theme = this.effTheme();
    const dark = theme === 'dark';
    const expanded = !S.collapsed;

    const sidebarStyle: any = {
      width: expanded ? '256px' : '72px', flex: 'none', display: 'flex', flexDirection: 'column', height: '100vh',
      transition: 'width .22s ease',
      background: dark ? '#111827' : 'rgba(255,255,255,0.78)',
      backdropFilter: dark ? 'none' : 'blur(20px)', WebkitBackdropFilter: dark ? 'none' : 'blur(20px)',
      borderRight: dark ? '1px solid rgba(255,255,255,0.06)' : '1px solid rgba(0,0,0,0.08)',
    };
    const sidebarStrong = dark ? '#F5F5F7' : '#1D1D1F';
    const sidebarFaint = dark ? 'rgba(255,255,255,0.45)' : '#8E8E93';
    const sidebarBorder = dark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.07)';

    const navDefs = [
      ['dashboard', 'Dashboard', 'dashboard'], ['kpis', 'KPIs', 'gauge'], ['recruiting', 'Recruiting', 'funnel'], ['pipeline', 'Hiring', 'hiring'], ['drivers', 'Drivers', 'drivers'],
      ['compliance', 'Compliance', 'compliance'], ['docusign', 'e-Signature', 'docusign'],
      ['calls', 'Calls', 'phone'], ['messages', 'Messages', 'messages'], ['anna', 'Anna', 'spark'], ['tasks', 'Tasks', 'tasks'], ['reports', 'Reports', 'reports'],
      ['integrations', 'Integrations', 'wand'], ['settings', 'Settings', 'settings'],
    ];
    const pageGroup = (S.page === 'profile') ? 'pipeline' : S.page;
    const drivers = this.drivers(); const waiting = waitingEnvelopes(); const gaps = documentGaps(drivers);
    const count = (n: number) => (n ? String(n) : '');
    const badges: Record<string, string> = { compliance: count(gaps.length), docusign: count(waiting.length) };
    const nav = navDefs.map(([key, label, icon]) => {
      const active = pageGroup === key;
      const base: any = { position: 'relative', display: 'flex', alignItems: 'center', gap: '11px', height: '40px', padding: expanded ? '0 12px' : '0', justifyContent: expanded ? 'flex-start' : 'center', borderRadius: '10px', border: 'none', cursor: 'pointer', width: '100%', textAlign: 'left', transition: 'background .14s' };
      let bg, color;
      if (active) { bg = dark ? 'rgba(0,122,255,0.22)' : 'rgba(0,122,255,0.10)'; color = dark ? '#5AA9FF' : '#007AFF'; }
      else { bg = 'transparent'; color = dark ? 'rgba(255,255,255,0.72)' : '#3a3a3c'; }
      const badge = badges[key];
      return {
        key, label, icon: this.ic(icon, 19),
        onClick: () => this.go(key),
        style: { ...base, background: bg, color },
        indicator: active ? '#007AFF' : 'transparent',
        weight: active ? 650 : 500,
        showBadge: !!badge && expanded,
        badge,
        badgeStyle: { marginLeft: 'auto', fontSize: '10.5px', fontWeight: 700, minWidth: '18px', height: '18px', padding: '0 5px', borderRadius: '999px', background: active ? 'rgba(0,122,255,0.18)' : (dark ? 'rgba(255,255,255,0.12)' : '#F2F2F7'), color: active ? '#007AFF' : (dark ? 'rgba(255,255,255,0.7)' : '#6E6E73'), display: 'inline-flex', alignItems: 'center', justifyContent: 'center' },
      };
    });

    const carrier = this.CARRIERS[S.carrierIdx];
    const carrierSwitchStyle: any = { display: 'flex', alignItems: 'center', gap: '9px', margin: '4px 12px 6px', padding: '8px 10px', borderRadius: '10px', cursor: 'pointer', width: 'calc(100% - 24px)', border: dark ? '1px solid rgba(255,255,255,0.08)' : '1px solid rgba(0,0,0,0.07)', background: dark ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.02)' };
    const themeBtnStyle: any = { width: '30px', height: '30px', flex: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: '8px', border: 'none', cursor: 'pointer', background: dark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.05)', color: dark ? '#F5F5F7' : '#6E6E73' };

    const isDashboard = S.page === 'dashboard';
    const isPipeline = S.page === 'pipeline';
    const isProfile = S.page === 'profile';
    const isDocusign = S.page === 'docusign';
    const isCompliance = S.page === 'compliance';
    const isCalls = S.page === 'calls';
    const isMessages = S.page === 'messages';
    const isSettings = S.page === 'settings';
    const isDrivers = S.page === 'drivers';
    const isCarriers = S.page === 'carriers';
    const isReports = S.page === 'reports';
    const isKpis = S.page === 'kpis';
    const isIntegrations = S.page === 'integrations';
    const isTasks = S.page === 'tasks';
    const isAnna = S.page === 'anna';
    const isRecruiting = S.page === 'recruiting';
    const titles: Record<string, string> = { dashboard: 'Dashboard', kpis: 'KPIs', recruiting: 'Recruiting', pipeline: 'Hiring Pipeline', profile: 'Candidate Profile', drivers: 'Drivers', carriers: 'Carriers', compliance: 'Compliance', docusign: 'e-Signature', calls: 'Calls', messages: 'Messages', anna: 'Anna', tasks: 'Tasks', reports: 'Reports', settings: 'Settings' };

    const out: any = {
      expanded, sidebarStyle, sidebarStrong, sidebarFaint, sidebarBorder, nav, carrierSwitchStyle, themeBtnStyle,
      carrierName: carrier.name, carrierDot: carrier.dot, carrierBadge: carrier.badge,
      cycleCarrier: () => this.setState((s: any) => ({ carrierIdx: (s.carrierIdx + 1) % this.CARRIERS.length })),
      toggleTheme: () => this.setState({ theme: dark ? 'light' : 'dark' }),
      toggleCollapse: () => this.setState((s: any) => ({ collapsed: !s.collapsed })),
      pageTitle: titles[S.page] || 'QuickHire',
      isDashboard, isPipeline, isProfile, isDocusign, isCompliance, isCalls, isMessages, isSettings,
      isDrivers, isCarriers, isReports, isKpis, isIntegrations, isTasks, isAnna, isRecruiting,
      icChevDown: this.ic('chevD', 15), icChevRight: this.ic('chevR', 15), icCollapse: this.ic('collapse', 18),
      icTaskTop: this.ic('list', 18), icRefresh: this.ic('refresh', 15), icCarrier: this.ic('carriers', 18), icCarrierLg: this.ic('carriers', 26), icBolt: this.ic('bolt', 11),
      icSearch: this.ic('search', 17), icPlus: this.ic('plus', 17), icBell: this.ic('bell', 18), icTheme: this.ic(dark ? 'dashboard' : 'settings', 16),
      icAlert: this.ic('alert', 18), icDoc: this.ic('docusign', 18), icBack: this.ic('back', 15), icSpark: this.ic('spark', 14),
      icSend: this.ic('send', 18), icDocSm: this.ic('fileText', 17), icPlusSm: this.ic('plus', 14), icAlertSm: this.ic('alert', 12),
      icAlertSm2: this.ic('alert', 16), icAlertSm3: this.ic('alert', 14), icAlertSm4: this.ic('alert', 15), icCheckSm: this.ic('check', 16),
      icCheckTiny: this.ic('check', 14), icBellSm: this.ic('bell', 16), icEye: this.ic('eye', 16), icXsm: this.ic('x', 17), icXtiny: this.ic('x', 14),
      icCheckTiny2: this.ic('check', 13),
      primaryCreate: () => this.toast('New record', 'Choose a type to create', 'info'),
      notify: () => this.toast('All caught up', 'No new notifications', 'info'),
      openPalette: () => this.setState({ paletteOpen: true, paletteQuery: '' }),
      goDashboard: () => this.go('dashboard'), goPipeline: () => this.go('pipeline'), goMessages: () => this.go('messages'),
      toasts: S.toasts.map((t: any) => ({ ...t, icon: this.ic(t.iconName, 14), hasBody: !!t.body, onClose: () => this.setState((s: any) => ({ toasts: s.toasts.filter((x: any) => x.id !== t.id) })) })),
    };

    if (isDashboard) {
      const hr = new Date().getHours();
      out.greeting = hr < 12 ? 'Good morning.' : hr < 18 ? 'Good afternoon.' : 'Good evening.';
      const soon = drivers.flatMap((d: any) => (d.documents || []).filter((x: any) => x.exp && +new Date(x.exp) < Date.now() + 30 * 864e5));
      const toReview = recruitStore.leads.filter((l: any) => l.review && !l.archived);
      const overdue = recruitStore.leads.filter((l: any) => !l.review && !l.archived && l.nextAction?.title && l.nextAction.status !== 'done' && +new Date(l.nextAction.due) < Date.now());
      out.attention = toReview.length + soon.length + waiting.length;
      out.metrics = [
        { value: toReview.length, label: 'New leads to review', icon: this.ic('eye', 18), iconBg: 'rgba(0,122,255,0.12)', iconFg: '#007AFF', page: 'recruiting' },
        { value: soon.length, label: 'Documents expiring in 30 days', icon: this.ic('clock', 18), iconBg: 'rgba(255,159,10,0.14)', iconFg: '#FF9F0A', page: 'compliance' },
        { value: waiting.length, label: 'Signatures waiting', icon: this.ic('docusign', 18), iconBg: 'rgba(88,86,214,0.12)', iconFg: '#5856D6', page: 'docusign' },
        { value: drivers.length, label: 'Drivers in hiring', icon: this.ic('hiring', 18), iconBg: 'rgba(0,122,255,0.08)', iconFg: '#007AFF', page: 'pipeline' },
      ].map((m: any) => ({ ...m, onClick: () => this.go(m.page) }));
      out.priorities = [
        ...toReview.map((l: any) => ({ title: `${l.name} — review lead`, sub: l.stageName, age: fmtAgo(l.createdAt), action: 'Review', dot: '#007AFF' })),
        ...overdue.map((l: any) => ({ title: `${l.name} — ${l.nextAction.title}`, sub: l.stageName, age: 'Overdue', action: 'Open', dot: '#FF3B30' })),
      ].slice(0, 5).map((x: any) => ({ ...x, onClick: () => this.go('recruiting') }));
      out.complianceAlerts = gaps.slice(0, 3).map((g: any) => { const c = this.chip(g.status); return { name: g.driver, doc: g.doc, chip: g.status, chipStyle: c.style, chipDot: c.dot, onClick: () => this.go('compliance') }; });
      out.docusignWaiting = waiting.slice(0, 3).map((e: any) => ({ doc: e.title, who: e.driverName, age: fmtAgo(e.lastActivity), onOpen: () => this.go('docusign') }));
      out.recentApps = drivers.slice(0, 4).map((c: any) => { const ch = this.stageChip(c.stage); return { name: c.name, carrier: c.carrier, stage: c.stage, initials: this.initials(c.name), avatarBg: this.avatarColor(c.name), chipStyle: { ...ch.style }, onClick: () => this.openCand(c.id) }; });
    }


    if (isCompliance) {
      const docs = drivers.flatMap((d: any) => (d.documents || []).filter((x: any) => x.required)); const have = docs.filter((x: any) => x.status === 'collected').length;
      const ready = drivers.filter((d: any) => !gaps.some((g: any) => g.driverId === d.id)).length;
      out.compStats = [
        { label: 'Documents on file', value: docs.length ? Math.round(have / docs.length * 100) + '%' : '—', color: '#248A3D' },
        { label: 'Missing', value: gaps.filter((g: any) => g.status === 'Missing').length, color: '#C62820' },
        { label: 'Pending', value: gaps.filter((g: any) => g.status === 'Pending').length, color: '#A05A00' },
        { label: 'Expiring in 30 days', value: gaps.filter((g: any) => g.daysLeft !== null).length, color: '#A05A00' },
        { label: 'Ready drivers', value: ready, color: '#248A3D' },
      ];
      const cf = S.compFilter;
      out.compFilters = [['all', 'All'], ['missingcdl', 'Missing CDL'], ['missingmed', 'Missing Medical Card'], ['exp30', 'Expiring in 30 Days'], ['approval', 'Pending']].map(([k, l]: any) => ({ label: l, onClick: () => this.setState({ compFilter: k }), style: { height: '32px', padding: '0 13px', fontSize: '12.5px', fontWeight: 600, borderRadius: '999px', cursor: 'pointer', border: cf === k ? '1px solid #007AFF' : '1px solid rgba(0,0,0,0.10)', background: cf === k ? 'rgba(0,122,255,0.08)' : '#fff', color: cf === k ? '#007AFF' : '#3a3a3c' } }));
      const rows = gaps.filter((r: any) => cf === 'missingcdl' ? r.doc.startsWith('CDL') && r.status === 'Missing'
        : cf === 'missingmed' ? r.doc === 'Medical Card' && r.status === 'Missing' : cf === 'approval' ? r.status === 'Pending' : cf === 'exp30' ? r.daysLeft !== null : true);
      out.compRows = rows.map((r: any) => { const c = this.chip(r.status); return { ...r, chipStyle: c.style, chipDot: c.dot,
        onAction: () => this.openCand(r.driverId) }; });
    }

    if (isSettings) {
      out.settingsNav = this.SETTINGS_NAV.map((l: string) => { const k = l.toLowerCase().replace(/[^a-z]/g, ''); const active = S.settingsSection === k; return { label: l, onClick: () => this.setState({ settingsSection: k }), style: { display: 'block', width: '100%', textAlign: 'left', padding: '9px 10px', marginBottom: '2px', fontSize: '13.5px', fontWeight: active ? 600 : 500, borderRadius: '8px', border: 'none', cursor: 'pointer', background: active ? 'rgba(0,122,255,0.10)' : 'transparent', color: active ? '#007AFF' : '#3a3a3c' } }; });
      const sec = S.settingsSection;
      out.setIntegrations = sec === 'integrations';
      out.setGeneric = sec !== 'integrations';
      out.integrations = this.integrationsVM();
      const titleMap: Record<string, string[]> = { company: ['Company', 'Your organization profile and branding.'], usersroles: ['Users & Roles', 'Manage team members and permissions.'], docusign: ['DocuSign', 'E-signature account and sending defaults.'], ringcentral: ['RingCentral', 'Voice and SMS configuration.'], email: ['Email', 'Inbound and outbound email settings.'], fmcsa: ['FMCSA', 'DOT/MC lookup and authority sync.'], security: ['Security', 'Authentication and access controls.'], dataexport: ['Data Export', 'Export your records and audit logs.'] };
      const tm = titleMap[sec] || ['Settings', ''];
      out.settingsTitle = tm[0]; out.settingsDesc = tm[1];
      out.settingsForm = [
        { label: 'Two-factor authentication', desc: 'Require 2FA for all team members', isToggle: true, k: 'twofa' },
        { label: 'Single sign-on (SSO)', desc: 'Allow SAML / Google Workspace login', isToggle: true, k: 'sso' },
        { label: 'Audit logging', desc: 'Record all record changes', isToggle: true, k: 'audit' },
        { label: 'Default carrier', desc: 'Applied to new candidates', isValue: true, value: 'GRAND ONE LLC' },
      ].map((f: any) => f.isToggle ? { ...f, onToggle: () => this.setState((s: any) => ({ settingsToggles: { ...s.settingsToggles, [f.k]: !s.settingsToggles[f.k] } })), toggleTrack: this.toggleStyle(S.settingsToggles[f.k]), toggleKnob: this.knobStyle() } : f);
      out.saveSettings = () => this.toast('Settings saved', '', 'success');
    }

    if (isDrivers) {
      const v = S.driverView;
      out.showDrivers = v === 'drivers'; out.showTrucks = v === 'trucks';
      const roster = drivers.filter((d: any) => d.stage === 'Onboarding' || d.stage === 'Hired');
      out.driverSubtitle = v === 'drivers' ? `${roster.length} ${roster.length === 1 ? 'driver' : 'drivers'} onboarding or hired` : `${this.TRUCKS_TBL.length} units · ${this.TRUCKS_TBL.filter((t: any) => t.status === 'Shop').length} in shop`;
      out.addDriverLabel = v === 'drivers' ? 'Add Driver' : 'Add Truck';
      out.addDriver = () => {
        if (v === 'drivers') { this.go('pipeline'); this.toast('Add a driver', 'Use “Invite Driver” on the Hiring Pipeline', 'info'); }
        else { const t = hireSvc.addTruck('GRAND ONE LLC'); this.toast('Truck added', `Unit ${t.unit} · GRAND ONE LLC — visible in the carrier folder and truck pickers`, 'success'); }
      };
      out.driverSeg = [['drivers', 'Drivers'], ['trucks', 'Trucks']].map(([k, l]: any) => ({ label: l, onClick: () => this.setState({ driverView: k }), style: { height: '30px', padding: '0 16px', fontSize: '13px', fontWeight: 600, borderRadius: '8px', border: 'none', cursor: 'pointer', background: v === k ? '#fff' : 'transparent', color: v === k ? '#1D1D1F' : '#6E6E73', boxShadow: v === k ? '0 1px 2px rgba(0,0,0,0.10)' : 'none' } }));
      out.driverRows = roster.map((d: any) => {
        const status = d.stage === 'Hired' ? 'Active' : 'Onboarding'; const comp = gaps.some((g: any) => g.driverId === d.id) ? 'Missing' : 'Compliant';
        const sc = this.statusChipFor(d.stage === 'Hired' ? 'Active' : 'Assigned'); const cc = this.statusChipFor(comp);
        const med = (d.documents || []).find((x: any) => x.name === 'Medical Card'); const truck = hireStore.trucks.find((t: any) => t.id === d.assignedTruckId);
        return { name: d.name, carrier: d.carrier, cdl: d.cdlClass ? `Class ${d.cdlClass}` : '—', med: med?.exp ? new Date(med.exp).toLocaleDateString([], { month: 'short', year: 'numeric' }) : '—', truck: truck ? `#${truck.unit}` : '—', status, comp,
          initials: this.initials(d.name), avatarBg: this.avatarColor(d.name), medColor: '#6E6E73', statusChip: sc.style, statusDot: sc.dot, compChip: cc.style, compDot: cc.dot, icon: this.ic('eye', 16), onView: () => this.openCand(d.id) };
      });
      out.truckRows = this.TRUCKS_TBL.map((t: any) => { const sc = this.statusChipFor(t.status); return { ...t, statusChip: sc.style, statusDot: sc.dot, regColor: t.regOk ? '#6E6E73' : '#C62820', inspColor: t.inspOk ? '#6E6E73' : '#C62820', insColor: t.insOk ? '#6E6E73' : '#C62820', onView: () => { this.setState({ page: 'carriers' }); this.toast('Unit #' + t.unit, 'Truck records live in the carrier folder', 'info'); } }; });
    }

    if (isCarriers) {
      out.carrierList = !S.carrierProfileId;
      out.carrierProfile = !!S.carrierProfileId;
      out.dotLookup = S.dotLookup;
      out.onDotLookup = (e: any) => this.setState({ dotLookup: e.target.value });
      out.inviteCarrier = () => this.toast('Invite sent', 'Carrier onboarding link generated', 'success');
      out.lookupDot = () => { if (!S.dotLookup.trim()) { this.toast('Enter a DOT number', '', 'warning'); return; } this.setState({ dotSheetOpen: true }); };
      const authChip = (a: string) => { const k = a === 'active' ? 'Complete' : a === 'pending' ? 'Pending' : 'Missing'; const c = this.chip(k); return { style: c.style, dot: c.dot, label: a === 'active' ? 'Active' : a === 'pending' ? 'Pending' : 'Inactive' }; };
      out.carrierCards = this.CARRIER_LIST.map((c: any) => { const a = authChip(c.auth); return { name: c.name, dot: c.dot, mc: c.mc, auth: a.label, authChip: a.style, authDot: a.dot, complete: c.complete, completeColor: c.complete >= 75 ? '#34C759' : c.complete >= 55 ? '#FF9F0A' : '#FF3B30', onClick: () => this.setState({ carrierProfileId: c.id, carrierTab: 'overview' }) }; });
      if (S.carrierProfileId) {
        const c = this.CARRIER_LIST.find((x: any) => x.id === S.carrierProfileId) || this.CARRIER_LIST[0];
        const a = authChip(c.auth);
        out.backToCarriers = () => this.setState({ carrierProfileId: null });
        out.cpEdit = () => this.toast('Edit carrier', c.name, 'info');
        out.cpAddContact = () => this.toast('Add contact', c.name, 'info');
        const tabs = ['Overview', 'Requirements', 'Drivers', 'Candidates', 'Documents', 'Contacts', 'Activity'];
        out.carrierTabs = tabs.map((t: string) => ({ label: t, onClick: () => this.setState({ carrierTab: t.toLowerCase() }), style: { height: '40px', padding: '0 14px', fontSize: '13px', fontWeight: S.carrierTab === t.toLowerCase() ? 650 : 500, color: S.carrierTab === t.toLowerCase() ? '#1D1D1F' : '#8E8E93', background: 'transparent', border: 'none', borderBottom: S.carrierTab === t.toLowerCase() ? '2px solid #007AFF' : '2px solid transparent', cursor: 'pointer', whiteSpace: 'nowrap' } }));
        const reqChip = (s: string) => ({ display: 'inline-flex', alignItems: 'center', fontSize: '11px', fontWeight: 600, padding: '2px 9px', borderRadius: '999px', ...this.chip(s).style });
        out.cp = {
          name: c.name, dot: c.dot, mc: c.mc, auth: a.label, authChip: a.style, authDot: a.dot, complete: c.complete,
          details: [ { label: 'Legal Name', value: c.name }, { label: 'DBA', value: c.dba }, { label: 'DOT', value: c.dot }, { label: 'MC', value: c.mc }, { label: 'Address', value: c.address }, { label: 'Phone', value: c.phone } ],
          requirements: [
            { name: 'Operating Authority', status: 'Complete', chip: reqChip('Complete'), icon: this.ic('check', 16), color: '#248A3D' },
            { name: 'Insurance on File', status: 'Complete', chip: reqChip('Complete'), icon: this.ic('check', 16), color: '#248A3D' },
            { name: 'W-9 Tax Form', status: 'Complete', chip: reqChip('Complete'), icon: this.ic('check', 16), color: '#248A3D' },
            { name: 'Safety Rating', status: 'Pending', chip: reqChip('Pending'), icon: this.ic('clock', 16), color: '#A05A00' },
          ],
          contacts: [ { name: 'Dana Reed', role: 'Operations Manager', initials: 'DR', color: this.avatarColor('Dana Reed') }, { name: 'Omar Flores', role: 'Accounting', initials: 'OF', color: this.avatarColor('Omar Flores') } ],
        };
      }
    }

    if (isReports) {
      out.funnel = this.STAGES.map((label: string) => { const n = drivers.filter((d: any) => d.stage === label).length; return { label, count: n, pct: drivers.length ? Math.round(n / drivers.length * 100) : 0, color: '#007AFF' }; });
      const tally = (names: string[]) => Object.entries(names.reduce((m: Record<string, number>, n) => ({ ...m, [n]: (m[n] || 0) + 1 }), {})).sort((a, b) => b[1] - a[1]);
      const hires = tally(drivers.filter((d: any) => d.stage === 'Hired').map((d: any) => d.ownerName));
      out.recruiters = hires.map(([name, n]) => ({ name, hires: n, pct: Math.round(n / hires[0][1] * 100) }));
      out.leadCount = recruitStore.leads.length;
      out.sources = tally(recruitStore.leads.map((l: any) => sourceMeta(l.source).label)).map(([label, n], i) => ({ label, pct: Math.round(n / recruitStore.leads.length * 100), color: this.AVATAR_COLORS[i % this.AVATAR_COLORS.length] }));
      out.sourcesDonut = this.makeDonut(out.sources, 130, 20);
      const sent = esignStore.envelopes.filter((e: any) => e.status !== 'draft'); const signed = sent.filter((e: any) => e.status === 'completed').length;
      out.signed = { pct: sent.length ? Math.round(signed / sent.length * 100) : 0, text: sent.length ? `${signed} of ${sent.length}` : 'None sent yet' };
      const ready = drivers.filter((d: any) => !gaps.some((g: any) => g.driverId === d.id)).length;
      out.ready = { pct: drivers.length ? Math.round(ready / drivers.length * 100) : 0, text: drivers.length ? `${ready} of ${drivers.length} drivers have every required document.` : 'No drivers in hiring yet.' };
      out.complianceDonut = this.makeDonut([{ pct: out.ready.pct, color: '#34C759' }], 130, 20);
    }

    if (isIntegrations) { out.integrations = this.integrationsVM(); }

    // ---- FMCSA review sheet ----
    out.dotSheetOpen = S.dotSheetOpen;
    out.dotLookupShown = S.dotLookup || '1234567';
    out.dotResult = [
      { label: 'Legal Name', isText: true, value: 'MIDWEST FREIGHT LINES LLC' },
      { label: 'DBA', isText: true, value: 'Midwest Freight' },
      { label: 'DOT', isText: true, value: S.dotLookup || '1234567' },
      { label: 'MC', isText: true, value: 'MC-998812' },
      { label: 'Authority', isChip: true, value: 'Active', chip: { display: 'inline-flex', alignItems: 'center', gap: '5px', fontSize: '11px', fontWeight: 600, padding: '2px 9px', borderRadius: '999px', ...this.chip('Complete').style } },
      { label: 'Address', isText: true, value: '410 Industrial Pkwy, Columbus, OH' },
      { label: 'Phone', isText: true, value: '(614) 555-0710' },
    ];
    out.closeDotSheet = () => this.setState({ dotSheetOpen: false });
    out.saveDot = () => { this.setState({ dotSheetOpen: false, dotLookup: '' }); this.toast('Carrier saved', 'MIDWEST FREIGHT LINES LLC added', 'success'); };

    // ---- Builder ----
    if (S.builderOpen) {
      const toolDefs = [['signature', 'Signature', 'sign'], ['initial', 'Initial', 'type'], ['date', 'Date', 'calendar'], ['text', 'Text', 'type'], ['checkbox', 'Checkbox', 'checkbox'], ['autofill', 'Auto-Fill', 'wand']];
      out.builderTools = toolDefs.map(([k, l, ic]: any) => ({ label: l, icon: this.ic(ic, 16), onClick: () => this.setState({ activeTool: k }), style: { display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '5px', padding: '11px 4px', borderRadius: '10px', cursor: 'pointer', border: S.activeTool === k ? '1px solid #007AFF' : '1px solid rgba(0,0,0,0.08)', background: S.activeTool === k ? 'rgba(0,122,255,0.06)' : '#fff', color: S.activeTool === k ? '#007AFF' : '#3a3a3c' } }));
      const groups = [
        ['Driver Info', [['Driver Name', 'green'], ['CDL Number', 'green'], ['Phone', 'yellow']]],
        ['Carrier Info', [['Carrier Name', 'green'], ['DOT Number', 'green']]],
        ['Employment Info', [['Start Date', 'yellow'], ['Position', 'blue']]],
        ['Truck Info', [['Unit Number', 'gray'], ['VIN', 'gray']]],
      ];
      const colorMap: Record<string, string> = { green: '#34C759', yellow: '#FF9F0A', blue: '#007AFF', gray: '#8E8E93', red: '#FF3B30' };
      out.autofillGroups = groups.map(([name, fields]: any) => ({ name, fields: fields.map(([label, color]: any) => ({ label, dot: colorMap[color], onClick: () => this.addField(label, 'autofill', color) })) }));
      out.docCursor = S.activeTool ? 'crosshair' : 'default';
      out.builderHint = !!S.activeTool;
      out.activeToolLabel = S.activeTool || 'field';
      out.placeField = (e: any) => {
        if (!S.activeTool) return;
        const r = e.currentTarget.getBoundingClientRect();
        const top = e.clientY - r.top - 14, left = e.clientX - r.left - 60;
        const labels: Record<string, string> = { signature: 'Signature', initial: 'Initial', date: 'Date', text: 'Text', checkbox: '✓', autofill: 'Auto-Fill' };
        const colors: Record<string, string> = { signature: 'red', initial: 'blue', date: 'blue', text: 'blue', checkbox: 'gray', autofill: 'green' };
        this.addFieldAt(labels[S.activeTool], S.activeTool, colors[S.activeTool], top, left);
      };
      out.placedFields = S.placedFields.map((f: any) => {
        const colorMap2: Record<string, string[]> = { green: ['rgba(52,199,89,0.16)', '#248A3D', '#34C759'], yellow: ['rgba(255,159,10,0.18)', '#A05A00', '#FF9F0A'], blue: ['rgba(0,122,255,0.14)', '#0066CC', '#007AFF'], gray: ['rgba(142,142,147,0.16)', '#48484A', '#8E8E93'], red: ['rgba(255,59,48,0.14)', '#C62820', '#FF3B30'] };
        const cm = colorMap2[f.color] || colorMap2.blue;
        const selected = S.selectedFieldId === f.id;
        return { label: f.label, onSelect: (e: any) => { if (e && e.stopPropagation) e.stopPropagation(); this.setState({ selectedFieldId: f.id }); },
          style: { position: 'absolute', top: f.top + 'px', left: f.left + 'px', minWidth: f.w + 'px', height: '28px', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '11.5px', fontWeight: 600, padding: '0 8px', borderRadius: '6px', cursor: 'pointer', background: cm[0], color: cm[1], border: selected ? '2px solid ' + cm[2] : '1px dashed ' + cm[2], boxShadow: selected ? '0 2px 10px rgba(0,0,0,0.12)' : 'none' } };
      });
      out.recipients = [
        { name: 'Driver', role: 'Driver — Signer', initials: 'DR', color: this.avatarColor('Driver') },
        { name: 'Nina Patel', role: 'Recruiter — CC', initials: 'NP', color: this.avatarColor('Nina Patel') },
      ];
      const sf = S.placedFields.find((f: any) => f.id === S.selectedFieldId);
      out.hasSelectedField = !!sf; out.noSelectedField = !sf;
      if (sf) {
        out.selectedField = { label: sf.label };
        out.reqToggle = this.toggleStyle(sf.required); out.reqKnob = this.knobStyle();
        out.editToggle = this.toggleStyle(sf.editable); out.editKnob = this.knobStyle();
        out.lockToggle = this.toggleStyle(sf.locked); out.lockKnob = this.knobStyle();
        out.toggleReq = () => this.updField(sf.id, 'required'); out.toggleEdit = () => this.updField(sf.id, 'editable'); out.toggleLock = () => this.updField(sf.id, 'locked');
      }
      out.legend = [
        { label: 'Auto-filled', color: '#34C759' }, { label: 'Missing value', color: '#FF9F0A' },
        { label: 'Editable by signer', color: '#007AFF' }, { label: 'Locked', color: '#8E8E93' }, { label: 'Required missing', color: '#FF3B30' },
      ];
      out.closeBuilder = () => this.setState({ builderOpen: false, activeTool: null, selectedFieldId: null });
      out.builderPreview = () => this.toast('Preview', 'Rendering envelope…', 'info');
      out.builderSaveDraft = () => this.toast('Draft saved', 'Company Driver Agreement', 'success');
      out.builderSend = () => this.setState({ missingSheetOpen: true });
    }
    out.builderOpen = S.builderOpen;

    // ---- Missing sheet ----
    out.missingSheetOpen = S.missingSheetOpen;
    out.missingFields = [{ name: 'Phone — driver info' }, { name: 'Start Date — employment info' }];
    out.closeMissing = () => this.setState({ missingSheetOpen: false });
    out.fillNow = () => { this.setState({ missingSheetOpen: false }); this.toast('Fill fields', 'Returning to builder', 'info'); };
    out.letDriver = () => { this.setState({ missingSheetOpen: false, builderOpen: false }); this.toast('Envelope sent', 'The driver will complete the remaining fields', 'success'); };
    out.stop = (e: any) => { if (e && e.stopPropagation) e.stopPropagation(); };

    // ---- Palette ----
    out.paletteOpen = S.paletteOpen; out.paletteQuery = S.paletteQuery;
    out.onPaletteQuery = (e: any) => this.setState({ paletteQuery: e.target.value });
    const q = S.paletteQuery.toLowerCase();
    const navResults: any[] = [['dashboard', 'Dashboard', 'Overview of what needs attention', 'dashboard'], ['pipeline', 'Hiring Pipeline', 'Kanban of candidates', 'hiring'], ['compliance', 'Compliance', 'Document readiness', 'compliance'], ['docusign', 'DocuSign', 'E-signature center', 'docusign'], ['calls', 'Calls', 'Phone, voicemail and recordings', 'phone'], ['messages', 'Messages', 'Inbox', 'messages'], ['settings', 'Settings', 'Configuration', 'settings']];
    const candResults: any[] = drivers.map((c: any) => ['cand', c.name, c.stage + ' · ' + c.carrier, 'hiring', c.id]);
    const results: any[] = [];
    navResults.forEach(([page, title, sub, icon]: any) => { if (!q || title.toLowerCase().includes(q)) results.push({ title, sub, icon: this.ic(icon, 15), bg: 'rgba(0,122,255,0.08)', fg: '#007AFF', onClick: () => this.go(page) }); });
    candResults.forEach(([_t, title, sub, _icon, id]: any) => { if (q && title.toLowerCase().includes(q)) results.push({ title, sub, icon: this.ic('hiring', 15), bg: 'rgba(0,122,255,0.10)', fg: '#007AFF', onClick: () => this.openCand(id) }); });
    out.paletteResults = results.slice(0, 7);
    out.closePalette = () => this.setState({ paletteOpen: false });

    return out;
  }
}
