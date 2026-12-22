/* Things that reach the driver from their profile. Each one either really goes
   out or says why it did not. */
import { svc as hire, store as hireStore } from './store';
import { FileItem } from './file';
import { COMPANY, MY_NAME, api, session } from '../shell/session';
import { getStore as comms, svc as commsSvc } from '../comms/store';
import { svc as esign, store as esignStore } from '../esign/store';
import { CATALOG, catalogFields } from '../esign/catalog';
import { colorForIndex, fillMerge, uid } from '../esign/model';
import { personFromDriver } from '../esign/integrations';
import * as S from '../pipes/service';
import { pipeOfDriver } from '../pipes/lifecycle';
import { appNav } from '../shell/nav';
import { requestIntent } from '../shell/intents';

export interface Sent { ok: boolean; message: string }
const no = (message: string): Sent => ({ ok: false, message });
export const canText = () => !session || !!session.sms;
export const canEmail = () => !session || !!session.email;

export function sendText(id: string, body: string): Sent { const d = hire.driver(id); const r = S.text(pipeOfDriver(d), id, body); return { ok: r.ok, message: r.message }; }
export function sendEmail(id: string, subject: string, body: string): Sent {
  const d = hire.driver(id); if (!d) return no('Driver not found');
  if (!body.trim()) return no('Write a message first');
  if (!d.email) return no(`${d.name} has no email address`);
  if (!canEmail()) return no('Email isn’t connected yet. Add your email service on the server first.');
  if (session) commsSvc.sendEmail(id, comms().emailInboxes[0]?.id || 'company', subject || `Message from ${COMPANY}`, body);
  d.lastContactAt = new Date().toISOString(); hire.log(id, 'email', subject || 'Email', body);
  return { ok: true, message: `Email sent to ${d.name.split(' ')[0]}` };
}

export function requestText(d: any, names: string[]) {
  return `Hi ${d.name.split(' ')[0]}, this is ${MY_NAME.split(' ')[0]} with ${d.carrier || COMPANY}. To keep things moving we still need: ${names.join(', ')}. Please reply with a clear photo or PDF of each. Thank you!`;
}
export function requestItems(id: string, names: string[], how: 'text' | 'email', body: string): Sent {
  const d = hire.driver(id); if (!d || !names.length) return no('Pick at least one document');
  const r = how === 'text' ? sendText(id, body) : sendEmail(id, `Documents we need, ${COMPANY}`, body);
  if (!r.ok) return r;
  d.documents.forEach((x: any) => { if (names.includes(x.name)) { if (x.status === 'missing') x.status = 'pending'; x.requestedAt = new Date().toISOString(); } });
  hire.log(id, 'request', `Asked for ${names.join(', ')}`); return { ok: true, message: `Asked ${d.name.split(' ')[0]} for ${names.length === 1 ? names[0] : `${names.length} documents`}` };
}

/** One draft with every form that was picked, filled in and ready to check. */
export function prepareSigning(id: string, keys: string[]): Sent & { envelopeId?: string } {
  const d = hire.driver(id); if (!d) return no('Driver not found');
  const alone = keys.includes('psp_consent'); const use = [...new Set(alone ? ['psp_consent'] : keys)].filter((k) => CATALOG[k]); if (!use.length) return no('Pick at least one form');
  const p = personFromDriver(d); const carrier = p.carrierInfo?.name || d.carrier || COMPANY; const me = esignStore.settings.sender;
  const driver = { id: uid('r'), name: d.name, email: d.email || '', phone: d.phone, action: 'sign' as const, order: 1, color: colorForIndex(0), status: 'created' as const, driverId: d.id, roleName: 'Driver' };
  const rep = use.some((k) => CATALOG[k].signers.length > 1) ? { id: uid('r'), name: me.name, email: me.email, action: 'sign' as const, order: 2, color: colorForIndex(1), status: 'created' as const, roleName: 'Carrier Representative' } : null;
  const documents = use.map((k) => esign.catalogDoc(k, carrier));
  const fields = fillMerge(documents.flatMap((x) => catalogFields(x.catalogKey!, x.id, rep ? [driver.id, rep.id] : [driver.id])), esign.mergeFor(p)).fields;
  const title = `${use.length === 1 ? CATALOG[use[0]].name : 'Documents to sign'} — ${d.name}`;
  const e = esign.createEnvelope({ title, documents, recipients: rep ? [driver, rep] : [driver], fields, subject: `Please sign: ${use.length === 1 ? CATALOG[use[0]].name : 'your documents'}`, message: esignStore.settings.defaultMessage.replace('{first}', d.name.split(' ')[0]), signingOrder: !!rep, driverId: d.id, driverName: d.name, carrier });
  appNav().go('docusign'); requestIntent('prepareEnvelope', e.id);
  return { ok: true, message: alone && keys.length > 1 ? 'The PSP form has to go by itself. Send the others after it.' : 'Check it, then press Send', envelopeId: e.id };
}

/** Record where a paper or check stands, on everything that keeps track of it. */
export function setItem(id: string, i: FileItem, to: 'done' | 'waiting' | 'problem' | 'todo', exp?: string) {
  const d = hire.driver(id); if (!d) return;
  const doc = i.doc && d.documents.find((x: any) => x.key === i.doc.key), step = i.step && d.steps.find((x: any) => x.id === i.step.id);
  if (doc) { doc.status = to === 'done' ? 'collected' : to === 'waiting' ? 'pending' : 'missing'; if (exp !== undefined) doc.exp = exp || null; }
  if (step) step.status = { done: 'complete', waiting: 'in_progress', problem: 'failed', todo: 'not_started' }[to];
  const set = (k: string, v: Record<string, string>) => { d[k] = v[to]; };
  if (i.name === 'Drug Test') set('drugTest', { done: 'passed', waiting: 'pending', problem: 'failed', todo: 'missing' });
  if (i.name === 'Clearinghouse Query') set('clearinghouse', { done: 'clear', waiting: 'pending', problem: 'violation', todo: 'pending' });
  if (i.name === 'Background Check') set('backgroundCheck', { done: 'clear', waiting: 'pending', problem: 'failed', todo: 'pending' });
  if (i.name === 'Medical Card') set('medicalCard', { done: 'valid', waiting: 'missing', problem: 'expired', todo: 'missing' });
  if (i.name === 'Driver Application') d.application = { ...d.application, submitted: to === 'done' };
  hire.log(id, i.group === 'check' ? 'compliance' : 'document', `${i.name}: ${{ done: i.group === 'check' ? 'clear' : 'received', waiting: i.group === 'check' ? 'ordered' : 'waiting', problem: 'did not pass', todo: 'reopened' }[to]}`);
}
export function setExpiry(id: string, i: FileItem, exp: string) { const x = hire.driver(id)?.documents.find((y: any) => y.key === i.doc?.key); if (x) { x.exp = exp ? new Date(`${exp}T12:00:00`).toISOString() : null; hire.touch(); } }
export function unassignTruck(id: string) { const d = hire.driver(id); if (!d) return; const t = hireStore.trucks.find((x: any) => x.id === d.assignedTruckId); if (t) t.status = 'Available'; d.assignedTruckId = null; d.truckNo = ''; hire.log(id, 'truck', 'Truck unassigned'); }

/** Ask a previous employer for safety history. Goes to them, not to the driver. */
export async function askEmployer(id: string, employerId: string, to: string): Promise<Sent> {
  const d = hire.driver(id); const e = (d?.employers || []).find((x: any) => x.id === employerId); if (!d || !e) return no('Employer not found');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(to)) return no('Enter the employer’s email');
  if (!canEmail()) return no('Email isn’t connected yet. Add your email service on the server first.');
  const body = `Hello,\n\n${d.name} has applied to drive for ${d.carrier || COMPANY} and listed ${e.name} as an employer${e.startDate ? ` from ${e.startDate} to ${e.endDate || 'present'}` : ''}.\n\nUnder 49 CFR 391.23 we are asking you to confirm:\n1. Dates of employment and position held\n2. Any accidents in the three years before the application\n3. Drug and alcohol testing history under 49 CFR 40.25, if the driver was subject to testing.\n\nPlease reply to this email within 30 days.\n\n${MY_NAME}\n${COMPANY}`;
  if (session) { try { const r = await api('POST', '/api/messages/email', { to, subject: `Safety performance history request: ${d.name}`, body }); if (r?.sent === false || r?.simulated) return no(r.reason || 'The email was not sent'); } catch (err: any) { return no(err?.message || 'The email was not sent'); } }
  Object.assign(e, { email: to, status: 'requested', requestedAt: new Date().toISOString() }); hire.log(id, 'compliance', `Safety history requested from ${e.name}`, to);
  return { ok: true, message: `Request sent to ${e.name}` };
}
