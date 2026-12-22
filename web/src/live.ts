/* Dashboard, Drivers, Compliance and Reports figures, worked out from the
   shared data. (Without a server the pages keep their example numbers.) */
import { store as hire, svc as hireSvc } from './hire/store';
import { SOURCES, store as recruit } from './recruit/store';
import { store as esign } from './esign/store';
import { activeRecipients } from './esign/model';
import { docsProgress, fmtDay, fmtShortAgo, isConverted, pipeOfDriver, lifecycleLabel } from './pipes/lifecycle';
import { EVERYONE } from './shell/session';

const DAY = 864e5;
const drivers = () => (hire.drivers as any[]).filter((d) => !d.archived);
const working = () => drivers().filter((d) => pipeOfDriver(d) !== 'inactive' && d.stage !== 'Withdrawn / Rejected');
const leads = () => (recruit.leads as any[]).filter((l) => !l.archived);
const inFlight = () => esign.envelopes.filter((e) => ['sent', 'viewed', 'delivered', 'partially_signed', 'correcting'].includes(e.status) && !e.deletedAt);
const pct = (n: number, d: number) => (d ? Math.round((n / d) * 100) : 0);
const month = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: 'short', year: 'numeric' });

export interface DocRow { id: string; driverId: string; key: string; driver: string; carrier: string; doc: string; status: string; expiry: string; days: string; left: number | null; daysColor: string; action: string }
export function docRows(): DocRow[] {
  return working().flatMap((d) => (d.documents || []).filter((x: any) => x.required || x.status === 'collected').map((x: any): DocRow => {
    const left = x.exp ? Math.ceil((+new Date(x.exp) - Date.now()) / DAY) : null; const expired = left != null && left < 0;
    const status = x.status === 'missing' || expired ? 'Missing' : x.status === 'pending' || (left != null && left <= 30) ? 'Pending' : 'Complete';
    return { id: d.id + ':' + x.key, driverId: d.id, key: x.key, driver: d.name, carrier: d.carrier || '—', doc: x.name, status, expiry: x.exp ? fmtDay(x.exp) + ', ' + new Date(x.exp).getFullYear() : '—', left, days: left == null ? '—' : expired ? 'Expired' : left + 'd', daysColor: left == null ? '#6E6E73' : left <= 7 ? '#C62820' : left <= 30 ? '#A05A00' : '#6E6E73', action: x.status === 'missing' || expired ? 'Request' : x.status === 'pending' ? 'Approve' : 'View' };
  }));
}
export function filterDocs(rows: DocRow[], f: string) {
  if (f === 'missingcdl') return rows.filter((r) => /CDL/.test(r.doc) && r.status === 'Missing');
  if (f === 'missingmed') return rows.filter((r) => r.doc === 'Medical Card' && r.status === 'Missing');
  if (f === 'expcdl') return rows.filter((r) => /CDL/.test(r.doc) && r.left != null && r.left < 0);
  if (f === 'exp30') return rows.filter((r) => r.left != null && r.left >= 0 && r.left <= 30);
  if (f === 'approval') return rows.filter((r) => r.action === 'Approve');
  if (f === 'ready') { const ok = new Set(working().filter(ready).map((d) => d.id)); return rows.filter((r) => ok.has(r.driverId)); }
  return rows;
}
const ready = (d: any) => { const p = docsProgress(d); return p.total > 0 && p.have === p.total; };
export const requestDocs = (rows: DocRow[]) => { const by = new Map<string, string[]>(); rows.forEach((r) => by.set(r.driverId, [...(by.get(r.driverId) || []), r.doc])); by.forEach((docs, id) => hireSvc.log(id, 'request', 'Documents to request: ' + docs.join(', '))); return by.size; };
export const approveDocs = (rows: DocRow[]) => rows.filter((r) => r.action === 'Approve').map((r) => { const d = hireSvc.driver(r.driverId); const x = d?.documents.find((y: any) => y.key === r.key); if (x) { x.status = 'collected'; hireSvc.log(d.id, 'document', x.name + ' approved'); } }).length;

export function complianceStats() {
  const rows = docRows(); const w = working();
  return { score: pct(rows.filter((r) => r.status !== 'Missing').length, rows.length), missing: rows.filter((r) => r.status === 'Missing').length, expiring: rows.filter((r) => r.left != null && r.left >= 0 && r.left <= 30).length, approval: rows.filter((r) => r.action === 'Approve').length, ready: w.filter(ready).length, people: w.length };
}
export function badges(): Record<string, string> { const c = complianceStats(); const s = inFlight().length; return { ...(c.missing ? { compliance: String(c.missing) } : {}), ...(s ? { docusign: String(s) } : {}) }; }

export function dashboard() {
  const c = complianceStats(); const due = (r: any, n: any) => n && n.status !== 'done' && n.due && new Date(n.due).setHours(0, 0, 0, 0) <= new Date().setHours(0, 0, 0, 0);
  const todo = [...leads().filter((l) => !isConverted(l) && due(l, l.nextAction)).map((l) => ({ kind: 'lead', id: l.id, name: l.name, title: l.nextAction.title, due: l.nextAction.due, sub: 'Leads · ' + l.stageName })), ...drivers().filter((d) => due(d, d.nextStep)).map((d) => ({ kind: 'driver', id: d.id, name: d.name, title: d.nextStep.title, due: d.nextStep.due, sub: lifecycleLabel(d) }))].sort((a, b) => +new Date(a.due) - +new Date(b.due));
  return {
    c, todo, waiting: inFlight(),
    newLeads: leads().filter((l) => Date.now() - +new Date(l.createdAt) < 7 * DAY).length,
    alerts: docRows().filter((r) => r.status === 'Missing' || (r.left != null && r.left <= 30)).slice(0, 5),
    recent: drivers().filter((d) => pipeOfDriver(d) === 'hiring').sort((a, b) => String(b.appliedAt).localeCompare(String(a.appliedAt))).slice(0, 4),
    signers: inFlight().slice(0, 4).map((e) => ({ id: e.id, doc: e.title, who: activeRecipients(e).map((r) => r.name).join(', ') || '—', age: fmtShortAgo(e.sentAt) })),
  };
}
export function driverRows() {
  return drivers().filter((d) => pipeOfDriver(d) === 'active').map((d) => {
    const med = (d.documents || []).find((x: any) => x.name === 'Medical Card'); const miss = (d.documents || []).some((x: any) => x.required && x.status === 'missing');
    return { id: d.id, name: d.name, carrier: d.carrier || '—', cdl: d.cdlNumber || (d.cdlClass ? 'Class ' + d.cdlClass : '—'), med: med?.exp ? month(med.exp) : med?.status === 'collected' ? 'On file' : 'Missing', medOk: med?.status === 'collected' && (!med.exp || +new Date(med.exp) > Date.now()), truck: d.truckNo ? '#' + d.truckNo : '—', status: d.activeStage || 'Active', comp: miss ? 'Missing docs' : 'Compliant' };
  });
}
export const truckRows = () => (hire.trucks as any[]).map((t) => ({ unit: t.unit, carrier: t.carrier, driver: drivers().find((d) => d.assignedTruckId === t.id || (d.truckNo && String(d.truckNo) === String(t.unit)))?.name || '—', status: t.status, reg: '—', regOk: true, insp: '—', inspOk: true, ins: '—', insOk: true }));

export function report(days = 90) {
  const since = Date.now() - days * DAY; const inWin = (x: any) => !!x && +new Date(x) >= since; const D = drivers(); const L = leads().filter((l) => inWin(l.createdAt)); const applied = D.filter((d) => inWin(d.appliedAt)); const hired = D.filter((d) => inWin(d.hireDate));
  const offered = applied.filter((d) => ['Offer & e-sign', 'Orientation', 'Hired'].includes(d.stage) || pipeOfDriver(d) !== 'hiring').length;
  const steps: [string, number][] = [['Leads', L.length], ['Qualified', L.filter((l) => l.stageName === 'Qualified' || isConverted(l)).length], ['Applications', applied.length], ['Offers', offered], ['Hired', hired.length]]; const top = Math.max(1, ...steps.map((s) => s[1]));
  const time = (list: any[]) => { const t = list.filter((d) => d.appliedAt && +new Date(d.hireDate) >= +new Date(d.appliedAt)).map((d) => (+new Date(d.hireDate) - +new Date(d.appliedAt)) / DAY); return t.length ? Math.round(t.reduce((a, b) => a + b, 0) / t.length) : null; };
  const months = Array.from({ length: 6 }, (_, i) => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 5 + i); return time(D.filter((x) => x.hireDate && new Date(x.hireDate).getMonth() === d.getMonth() && new Date(x.hireDate).getFullYear() === d.getFullYear())); }); const tall = Math.max(1, ...months.map((m) => m || 0));
  const sent = esign.envelopes.filter((e) => inWin(e.sentAt) && +new Date(e.sentAt!) < Date.now() - 2 * DAY); const fast = sent.filter((e) => e.completedAt && +new Date(e.completedAt) - +new Date(e.sentAt!) <= 2 * DAY).length;
  const by = EVERYONE.map((m) => ({ name: m.name, hires: hired.filter((d) => d.ownerName === m.name).length })).sort((a, b) => b.hires - a.hires).slice(0, 6); const most = Math.max(1, ...by.map((x) => x.hires));
  const src = new Map<string, number>(); L.forEach((l) => src.set(l.source, (src.get(l.source) || 0) + 1)); const COLORS = ['#007AFF', '#5856D6', '#34C759', '#FF9F0A', '#AF52DE'];
  const c = complianceStats();
  return {
    funnel: steps.map(([label, count]) => ({ label, count, pct: pct(count, top), color: '#007AFF' })), tth: time(hired), tthBars: months.map((m, i) => ({ h: m ? Math.max(6, (m / tall) * 100) : 2, color: i === 5 ? '#34C759' : '#9EC5FF' })),
    fast: sent.length ? pct(fast, sent.length) : null, recruiters: by.map((x) => ({ ...x, pct: pct(x.hires, most) })), leads: L.length,
    sources: [...src].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k, n], i) => ({ label: SOURCES.find((s) => s.key === k)?.label || k, pct: pct(n, L.length), color: COLORS[i] })), c,
  };
}
