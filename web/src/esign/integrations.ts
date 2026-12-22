/* QuickHire hooks for e-Sign: driver directory + merge data, activity log,
   notifications (incl. 48h unsigned alerts), filing completed PDFs into the
   driver's documents and the `qh:esign-completed` pipeline hand-off.
   Kept out of store.ts so the e-sign store has no import cycle with the
   hire/recruit/shell stores (shell/store imports esign/store). */
import { onEsignEvent, svc, store as esignStore, migrateLegacyBlobs, EsignEvent } from './store';
import { Person, STATUS_META, Envelope, customMerge } from './model';
import { allCustomFields } from '../pipes/config';
import { store as hireStore, svc as hireSvc } from '../hire/store';
import { store as recruitStore, svc as recruitSvc } from '../recruit/store';
import { svc as shellSvc } from '../shell/store';
import { addRemoteFile, saveFile } from '../shell/files';
import { MY_EMAIL, session, signerPage } from '../shell/session';
import { flattenEnvelope } from './pdfgen';
import { sha256Hex } from './blobs';

/* ── people directory ── */
/** Company details as they go into a contract. Live workspaces need an exact name: a near match could name the wrong company. */
export function carrierDetails(name: string) {
  const same = (hireStore.carriers || []).find((c: any) => c.name.trim().toLowerCase() === String(name || '').trim().toLowerCase());
  const c = same || (session || !name ? null : hireSvc.carrierByName(name));
  return c ? { name: c.name, dot: c.dot, mc: c.mc, address: c.address } : { name: name || '' };
}
/** Custom pipeline fields as document data, in step with what the team set up. */
export function syncCustomMerge() { customMerge.splice(0, customMerge.length, ...allCustomFields().map((c) => ({ key: `custom.${c.id}`, label: c.label }))); }
function customData(r: any): Record<string, string> {
  return Object.fromEntries(allCustomFields().map((c) => { const x = r.custom?.[c.id]; return [c.id, x == null || x === '' ? '' : c.type === 'date' ? new Date(`${x}T12:00:00`).toLocaleDateString('en-US') : c.type === 'yesno' ? (x === 'yes' ? 'Yes' : 'No') : String(x)]; }));
}
export function personFromDriver(d: any): Person {
  return {
    kind: 'driver', id: d.id, name: d.name, email: d.email, phone: d.phone, address: d.address || d.location || '',
    cdlNumber: d.cdlNumber || d.application?.cdlNumber || '', cdlState: d.cdlState || '', cdlClass: d.cdlClass || '',
    position: d.position || '', payRate: d.application?.payRate || '', startDate: d.application?.startDate || '',
    experience: d.experienceYears == null ? '' : String(d.experienceYears), truck: d.truckNo || '', custom: customData(d),
    carrier: d.carrier || '', carrierInfo: carrierDetails(d.carrier),
  };
}
export function personFromLead(l: any): Person {
  return { kind: 'lead', id: l.id, name: l.name, email: l.email, phone: l.phone, address: l.location || '', cdlClass: String(l.licenseType || '').replace(/^Class\s*/i, ''), experience: l.experienceYears == null ? '' : String(l.experienceYears), custom: customData(l), carrier: l.carrier || '', carrierInfo: carrierDetails(l.carrier) };
}
export function listPeople(): Person[] {
  const drivers = (hireStore.drivers || []).filter((d: any) => !d.archived).map(personFromDriver);
  const names = new Set(drivers.map((d: Person) => d.name.toLowerCase()));
  const leads = (recruitStore.leads || []).filter((l: any) => !l.archived && !names.has(String(l.name).toLowerCase())).map(personFromLead);
  return [...drivers, ...leads];
}
export function findPerson(id?: string): Person | null {
  if (!id) return null;
  const d = hireSvc.driver(id); if (d) return personFromDriver(d);
  const l = recruitSvc.lead(id); return l ? personFromLead(l) : null;
}
export function personForEnvelope(env: Pick<Envelope, 'driverId' | 'leadId'>): Person | null { return findPerson(env.driverId || env.leadId); }

/* ── activity + notifications ── */
const LABEL: Record<string, string> = { sent: 'sent for signature', viewed: 'delivered', partially_signed: 'partially signed', completed: 'completed', declined: 'declined', voided: 'voided', expired: 'expired', correcting: 'being corrected' };
function log(env: Envelope, title: string, detail = '') {
  const entity = { type: 'envelope', id: env.id };
  if (env.driverId && hireSvc.driver(env.driverId)) hireSvc.log(env.driverId, 'docusign', title, detail);
  else shellSvc.logActivity('docusign', env.driverName ? `${env.driverName}: ${title}` : title, detail, entity);
}

function handle(e: EsignEvent) {
  const env = e.env;
  switch (e.type) {
    case 'status':
      if (e.to && LABEL[e.to]) log(env, `e-Sign "${env.title}" ${LABEL[e.to]}`, `${STATUS_META[e.from || '']?.label || e.from} → ${STATUS_META[e.to]?.label || e.to}`);
      if (e.to === 'declined') shellSvc.notify('action', `${env.title} was declined`, env.declineReason || 'A recipient declined to sign.');
      if (e.to === 'expired') shellSvc.notify('action', `${env.title} expired`, 'Resend or clone it to collect signatures.');
      break;
    case 'signed': if (e.recipient) log(env, `${e.recipient.name} ${e.recipient.action === 'view' ? 'reviewed' : e.recipient.action === 'approve' ? 'approved' : 'signed'} "${env.title}"`); break;
    case 'reminded': log(env, `e-Sign reminder sent for "${env.title}"`, e.detail === 'auto' ? 'Automatic reminder' : 'Manual reminder'); break;
    case 'delegated': if (e.recipient) log(env, `"${env.title}" reassigned to ${e.recipient.name}`); break;
    case 'corrected': log(env, `"${env.title}" corrected and re-sent`); break;
    case 'stale': shellSvc.notify('sign', `${env.title} unsigned for 48h`, `Still waiting for ${e.detail || 'a recipient'} — send a reminder or call the driver.`); break;
    case 'completed': shellSvc.notify('sign', `${env.title} completed`, env.driverName ? `Signed PDF filed to ${env.driverName}'s documents.` : 'All recipients signed.'); fileCompleted(env.id).catch((err) => console.warn('[esign] filing failed', err)); break;
  }
}

/* ── filing the completed PDF ── */
const DOC_MATCH: Record<string, string[]> = {
  offer_letter: ['Offer Letter'], company_driver_agreement: ['Driver Agreement'], owner_operator_agreement: ['Driver Agreement'],
  w9: ['W-9'], drug_testing_consent: ['Drug Test Consent'], clearinghouse_consent: ['Clearinghouse Consent'],
  equipment_lease: ['Truck Assignment Form'],
};
const norm = (s: string) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
function matchingDocNames(env: Envelope, available: string[]): string[] {
  const hits = new Set<string>();
  for (const d of env.documents) {
    for (const n of (d.catalogKey && DOC_MATCH[d.catalogKey]) || []) if (available.includes(n)) hits.add(n);
    const dn = norm(d.name);
    for (const n of available) { const an = norm(n); if (an.length > 2 && (dn.includes(an) || an.includes(dn))) hits.add(n); }
  }
  return [...hits];
}

const filing = new Set<string>();
export async function fileCompleted(envId: string) {
  const env = svc.envelope(envId);
  if (!env || env.status !== 'completed' || env.signedFileId || filing.has(envId)) return;
  filing.add(envId);
  try {
    if ((env as any).server) { fileFromServer(env); return; }
    const signed = await flattenEnvelope(env);
    const hash = await sha256Hex(signed);
    if (env.certificate) env.certificate.docHash = hash;
    const full = await flattenEnvelope(env, { includeCertificate: true });
    const name = `${env.title.replace(/[\\/:*?"<>|]+/g, '')} (signed).pdf`;
    const rec = await saveFile(new File([full as BlobPart], name, { type: 'application/pdf' }));
    svc.setSignedFile(env.id, rec.id, hash);
    attachTo(env, rec);
  } finally { filing.delete(envId); }
}
function attachTo(env: Envelope, rec: { id: string; name: string }) {
    if (env.driverId) {
      const d = hireSvc.driver(env.driverId);
      if (d) {
        const names = matchingDocNames(env, (d.documents || []).map((x: any) => x.name));
        if (names.length) names.forEach((n) => { const doc = d.documents.find((x: any) => x.name === n); if (doc) hireSvc.setDocFile(d.id, doc.key, rec.id, rec.name); });
        else hireSvc.addDocument(d.id, `${env.title} (signed)`, 'collected', rec.id, rec.name);
      }
    }
    if (env.leadId) {
      const l = recruitSvc.lead(env.leadId);
      if (l) matchingDocNames(env, (l.documents || []).map((x: any) => x.name)).forEach((n) => recruitSvc.setDocFile(l.id, n, rec.id, rec.name));
    }
    window.dispatchEvent(new CustomEvent('qh:esign-completed', { detail: { driverName: env.driverName, driverId: env.driverId || env.leadId || null, envelopeId: env.id, title: env.title, fileId: rec.id } }));
}

/** The server made the sealed PDF; list it on the driver. Ids are fixed, so
    two teammates doing this at once end up with one entry. */
function fileFromServer(env: any) {
  if (!env.signedBlobId) return;
  const rec = addRemoteFile({ id: `signed_${env.id}`, blobId: env.signedBlobId, name: `${env.title.replace(/[\\/:*?"<>|]+/g, '')} (signed).pdf`, type: 'application/pdf', size: 0 });
  svc.setSignedFile(env.id, rec.id);
  attachTo(env, rec);
}
/** Tell this person about changes to their envelopes, and file finished ones. */
const lastSeen = new Map<string, string>();
function watchServer() {
  for (const e of esignStore.envelopes as any[]) {
    if (!e.server) continue;
    const before = lastSeen.get(e.id); lastSeen.set(e.id, e.status); const mine = String(e.sender?.email).toLowerCase() === MY_EMAIL.toLowerCase();
    if (before && before !== e.status && mine) {
      if (e.status === 'completed') shellSvc.notify('sign', `${e.title} is signed`, e.driverName ? `The signed PDF is in ${e.driverName}’s documents.` : 'Everyone has signed.');
      if (e.status === 'declined') shellSvc.notify('action', `${e.title} was declined`, e.declineReason || '');
      if (e.status === 'expired') shellSvc.notify('action', `${e.title} expired`, 'Clone it to send again.');
    }
    // the sender's browser files it; teammates step in if the sender is away
    if (e.status === 'completed' && e.signedBlobId && !e.signedFileId && (mine || Date.now() - +new Date(e.completedAt) > 10 * 60_000)) fileCompleted(e.id).catch(() => {});
  }
}

/* ── boot ── */
let booted = false;
export function bootEsignIntegrations() {
  if (booted || typeof window === 'undefined' || signerPage) return;
  booted = true;
  onEsignEvent(handle);
  setTimeout(() => {
    try { svc.tick(); } catch (err) { console.warn('[esign] tick failed', err); }
    migrateLegacyBlobs().catch(() => {});
    // completed envelopes from before this build (or a closed tab) still get filed
    esignStore.envelopes.filter((x) => x.status === 'completed' && !x.signedFileId && x.driverId && x.recipients.some((r) => r.signature?.sigUrl)).slice(0, 5).forEach((x) => fileCompleted(x.id).catch(() => {}));
  }, 1200);
  if (session) { watchServer(); setInterval(watchServer, 2000); }
  setInterval(() => { try { svc.tick(); } catch { /* ignore */ } }, 60_000);
}
bootEsignIntegrations();
