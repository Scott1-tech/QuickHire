/* Other ways to look at the same envelopes: a board by status, one block per
   driver, and a timeline of deadlines (pending) or signing months (finished). */
import React from 'react';
import { T } from '../tasks/lib';
import { Envelope, IN_FLIGHT, activeRecipients, isDone, isExpiringSoon, daysUntil, statusLine, fmtDate } from './model';
import { Icon, Btn, Card, StatusPill } from './ui';
import type { ManageApi } from './manage';
import { downloadBytes } from './pdf';

export type DocMode = 'list' | 'board' | 'driver' | 'timeline';
export const MODES: { value: DocMode; label: string; icon: string }[] = [
  { value: 'list', label: 'List', icon: 'table' }, { value: 'board', label: 'Board', icon: 'layout' }, { value: 'driver', label: 'By driver', icon: 'user' }, { value: 'timeline', label: 'Timeline', icon: 'calendar' },
];
const signers = (e: Envelope) => e.recipients.filter((r) => r.action !== 'cc');
const signed = (e: Envelope) => signers(e).filter(isDone).length;
const late = (e: Envelope) => IN_FLIGHT.includes(e.status) && isExpiringSoon(e, Date.now());

function Progress({ n, of }: { n: number; of: number }) {
  return <span title={`${n} of ${of} signed`} style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontSize: 12, color: T.muted }}><span style={{ width: 64, height: 4, borderRadius: 9, background: '#E9ECF0', overflow: 'hidden' }}><span style={{ display: 'block', height: 4, width: `${of ? (n / of) * 100 : 0}%`, background: n === of && of ? '#34C759' : '#007AFF' }} /></span>{n}/{of}</span>;
}
function MiniCard({ e, api }: { e: Envelope; api: ManageApi }) {
  const d = daysUntil(e.expiresAt);
  return <button type="button" data-envelope-card={e.id} onClick={() => api.openDetails(e.id)} style={{ display: 'block', width: '100%', textAlign: 'left', background: '#fff', border: `1px solid ${late(e) ? 'rgba(255,59,48,0.4)' : 'rgba(0,0,0,0.07)'}`, borderRadius: 11, padding: '11px 12px', cursor: 'pointer', fontFamily: 'inherit' }}>
    <span style={{ display: 'block', fontSize: 13, fontWeight: 650, overflowWrap: 'anywhere', color: T.text }}>{e.title}</span>
    <span style={{ display: 'block', fontSize: 12, color: T.muted, margin: '4px 0 8px' }}>{statusLine(e)}</span>
    <span style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}><Progress n={signed(e)} of={signers(e).length} />{IN_FLIGHT.includes(e.status) && d != null && <span style={{ fontSize: 11.5, color: late(e) ? '#C62820' : T.faint }}>{d <= 0 ? 'expires today' : `${d}d left`}</span>}</span>
  </button>;
}

const COLUMNS: { key: string; label: string; color: string; test: (e: Envelope) => boolean }[] = [
  { key: 'draft', label: 'Drafts', color: '#8E8E93', test: (e) => e.status === 'draft' },
  { key: 'waiting', label: 'Waiting for signature', color: '#007AFF', test: (e) => IN_FLIGHT.includes(e.status) && !signed(e) },
  { key: 'partial', label: 'Partly signed', color: '#5856D6', test: (e) => IN_FLIGHT.includes(e.status) && signed(e) > 0 },
  { key: 'completed', label: 'Completed', color: '#34C759', test: (e) => e.status === 'completed' },
  { key: 'closed', label: 'Declined, voided, expired', color: '#FF3B30', test: (e) => ['declined', 'voided', 'expired'].includes(e.status) },
];
export function BoardView({ rows, api }: { rows: Envelope[]; api: ManageApi }) {
  return <div data-testid="esign-board" style={{ display: 'grid', gridAutoFlow: 'column', gridAutoColumns: 'minmax(218px,1fr)', gap: 12, overflowX: 'auto', alignItems: 'start', paddingBottom: 8 }}>{COLUMNS.map((c) => { const list = rows.filter(c.test); return <section key={c.key} data-col={c.key} style={{ background: '#EEF0F3', borderRadius: 14, padding: 9 }}>
    <h3 style={{ display: 'flex', alignItems: 'center', gap: 7, margin: '3px 4px 10px', fontSize: 13 }}><span style={{ width: 9, height: 9, borderRadius: 3, background: c.color }} />{c.label}<span style={{ color: T.faint, fontWeight: 500 }}>{list.length}</span></h3>
    <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>{list.slice(0, 30).map((e) => <MiniCard key={e.id} e={e} api={api} />)}{list.length > 30 && <span style={{ fontSize: 12, color: T.muted, textAlign: 'center' }}>{list.length - 30} more in the list view</span>}{!list.length && <span style={{ fontSize: 12, color: T.faint, textAlign: 'center', padding: 14 }}>None</span>}</div>
  </section>; })}</div>;
}

export function DriverView({ rows, api }: { rows: Envelope[]; api: ManageApi }) {
  const [open, setOpen] = React.useState<string>('');
  const groups = React.useMemo(() => { const m = new Map<string, Envelope[]>(); rows.forEach((e) => { const k = e.driverName || signers(e)[0]?.name || 'No driver'; m.set(k, [...(m.get(k) || []), e]); }); return [...m].map(([name, list]) => ({ name, list, done: list.filter((e) => e.status === 'completed').length, wait: list.filter((e) => IN_FLIGHT.includes(e.status)).length, late: list.filter(late).length })).sort((a, b) => b.late - a.late || b.wait - a.wait || a.name.localeCompare(b.name)); }, [rows]);
  if (!groups.length) return <Card style={{ padding: 30, textAlign: 'center', color: T.muted, fontSize: 13.5 }}>No documents match.</Card>;
  return <Card style={{ overflow: 'hidden' }} data-testid="esign-drivers">{groups.slice(0, 100).map((g, i) => <div key={g.name} style={{ borderTop: i ? `1px solid ${T.hair}` : 0 }}>
    <button type="button" aria-expanded={open === g.name} onClick={() => setOpen(open === g.name ? '' : g.name)} style={{ display: 'flex', width: '100%', alignItems: 'center', gap: 12, padding: '13px 16px', border: 0, background: 'transparent', textAlign: 'left', cursor: 'pointer', fontFamily: 'inherit', flexWrap: 'wrap' }}>
      <span style={{ color: T.faint, display: 'inline-flex' }}><Icon name={open === g.name ? 'chevronDown' : 'chevronRight'} size={15} /></span><b style={{ flex: '1 1 150px', fontSize: 14, color: T.text }}>{g.name}</b>
      {g.late > 0 && <span style={{ fontSize: 12, fontWeight: 600, color: '#C62820' }}>{g.late} expiring</span>}{g.wait > 0 && <span style={{ fontSize: 12, color: '#0066CC', fontWeight: 600 }}>{g.wait} pending</span>}<Progress n={g.done} of={g.list.filter((e) => !['voided', 'draft'].includes(e.status)).length} />
    </button>
    {open === g.name && <div style={{ padding: '0 16px 12px 43px' }}>{g.list.map((e) => <button key={e.id} type="button" onClick={() => api.openDetails(e.id)} style={{ display: 'flex', width: '100%', alignItems: 'center', gap: 10, padding: '8px 0', border: 0, borderTop: `1px solid ${T.hair}`, background: 'transparent', textAlign: 'left', cursor: 'pointer', fontFamily: 'inherit' }}><span style={{ flex: 1, minWidth: 0 }}><span style={{ fontSize: 13, fontWeight: 600, color: T.text }}>{e.title}</span><span style={{ display: 'block', fontSize: 12, color: T.muted }}>{statusLine(e)}</span></span><StatusPill status={e.status} size="sm" /></button>)}</div>}
  </div>)}</Card>;
}

export function TimelineView({ rows, api }: { rows: Envelope[]; api: ManageApi }) {
  const groups: { label: string; tone?: string; list: Envelope[] }[] = []; const put = (label: string, e: Envelope, tone?: string) => { const g = groups.find((x) => x.label === label); if (g) g.list.push(e); else groups.push({ label, tone, list: [e] }); };
  const pending = rows.filter((e) => IN_FLIGHT.includes(e.status)).sort((a, b) => +new Date(a.expiresAt) - +new Date(b.expiresAt));
  pending.forEach((e) => { const d = daysUntil(e.expiresAt) ?? 0; if (d <= 3) put('Must be signed within 3 days', e, '#C62820'); else if (d <= 7) put('Due this week', e, '#A05A00'); else if (d <= 30) put('Due within 30 days', e); else put('Due later', e); });
  rows.filter((e) => e.status === 'completed').sort((a, b) => String(b.completedAt).localeCompare(String(a.completedAt))).forEach((e) => put('Signed in ' + new Date(e.completedAt || e.lastActivity).toLocaleDateString(undefined, { month: 'long', year: 'numeric' }), e, '#248A3D'));
  if (!groups.length) return <Card style={{ padding: 30, textAlign: 'center', color: T.muted, fontSize: 13.5 }}>No pending or completed documents match.</Card>;
  return <div data-testid="esign-timeline">{groups.map((g) => <section key={g.label} style={{ marginBottom: 20 }}><h3 style={{ margin: '0 2px 9px', fontSize: 13.5, color: g.tone || T.text }}>{g.label} <span style={{ color: T.faint, fontWeight: 500 }}>{g.list.length}</span></h3><div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(230px,1fr))', gap: 10 }}>{g.list.slice(0, 60).map((e) => <MiniCard key={e.id} e={e} api={api} />)}</div></section>)}</div>;
}

export function exportReport(rows: Envelope[]) {
  const q = (v: any) => { const s = String(v ?? ''); return `"${(/^[=+\-@]/.test(s) ? "'" + s : s).replace(/"/g, '""')}"`; };
  const head = ['Document', 'Driver', 'Carrier', 'Status', 'Waiting for', 'Sent', 'Completed', 'Days to sign', 'Expires', 'Envelope ID'];
  const body = rows.map((e) => [e.title, e.driverName, e.carrier, e.status, IN_FLIGHT.includes(e.status) ? activeRecipients(e).map((r) => r.name).join('; ') : '', e.sentAt ? fmtDate(e.sentAt) : '', e.completedAt ? fmtDate(e.completedAt) : '', e.sentAt && e.completedAt ? ((+new Date(e.completedAt) - +new Date(e.sentAt)) / 864e5).toFixed(1) : '', fmtDate(e.expiresAt), e.id].map(q).join(','));
  downloadBytes('﻿' + [head.map(q).join(','), ...body].join('\r\n'), 'documents report.csv', 'text/csv;charset=utf-8');
}
export function BulkActions({ n, onRemind, onMove, onDownload, onExport, onClear, folders }: { n: number; onRemind: () => void; onMove: (f: string | null) => void; onDownload: () => void; onExport: () => void; onClear: () => void; folders: { id: string; name: string }[] }) {
  return <div role="toolbar" aria-label="Selected documents" data-testid="esign-bulk" style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', padding: '9px 12px', marginBottom: 10, background: '#EAF4FF', borderRadius: 12 }}><b style={{ fontSize: 13 }}>{n} selected</b><Btn size="sm" icon="bell" onClick={onRemind}>Remind</Btn><Btn size="sm" icon="download" onClick={onDownload}>Download signed</Btn><Btn size="sm" icon="table" onClick={onExport}>Export list</Btn>
    <select aria-label="Move to folder" value="" onChange={(e) => e.target.value && onMove(e.target.value === '-' ? null : e.target.value)} style={{ height: 30, borderRadius: 8, border: '1px solid rgba(0,0,0,0.14)', background: '#fff', fontSize: 12.5, fontFamily: 'inherit' }}><option value="">Move to folder</option><option value="-">No folder</option>{folders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select><span style={{ flex: 1 }} /><Btn size="sm" kind="plain" onClick={onClear}>Clear</Btn></div>;
}
