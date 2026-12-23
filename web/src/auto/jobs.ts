/* Documents an automation decided to send. Forms are drawn and filled in here,
   exactly as when a person sends them, so the server hands each packet to one
   open browser (the driver's own recruiter first). */
import { api, session } from '../shell/session';
import { findPerson } from '../esign/integrations';
import { store, svc } from '../esign/store';
import { send } from '../esign/remote';
import { addExternalTask, makeTask } from '../tasks/bus';
import { iso } from '../tasks/lib';

interface Job { id: string; record: string; kind: 'lead' | 'driver'; name: string; template: string; templateName: string }
const OPEN = ['sent', 'viewed', 'partially_signed', 'correcting', 'delivered'];

export async function sendPacket(j: Job): Promise<{ ok: boolean; detail: string; skipped?: boolean; byHand?: boolean }> {
  const person = findPerson(j.record); const t = svc.template(j.template);
  if (!t) return { ok: false, detail: 'That template was deleted' };
  if (!person) return { ok: false, detail: 'The person could not be found' };
  if (store.envelopes.some((e) => e.templateId === t.id && (e.driverId === j.record || e.leadId === j.record) && OPEN.includes(e.status) && !e.deletedAt)) return { ok: false, skipped: true, detail: 'The same documents are already out for signature' };
  if (!person.email) return { ok: false, detail: 'No email address' };
  const me = store.settings.sender; const driver = svc.driverRole(t);
  const others = Object.fromEntries(t.roles.filter((r: any) => r.id !== driver.id && !r.email).map((r: any) => [r.id, { name: me.name, email: me.email }]));
  const made = svc.envelopeFromTemplate(t.id, person, others);
  if (!made) return { ok: false, detail: 'The documents could not be prepared' };
  const r = await send(made.env.id);
  if (!r.ok) return { ok: false, detail: `${r.errors[0] || 'It could not be sent'}. A draft is waiting in e-Signature.` };
  return { ok: true, byHand: !!r.undelivered?.length, detail: r.undelivered?.length ? `Ready to sign, but the email was not delivered. Copy the signing link from e-Signature.` : `Sent to ${person.email}` };
}

let busy = false;
async function look() {
  if (busy || document.visibilityState !== 'visible') return;
  busy = true;
  try {
    for (let n = 0; n < 10; n++) {
      const { job } = await api<{ job: Job | null }>('POST', '/automations/jobs/next', {}); if (!job) break;
      const r = await sendPacket(job).catch(() => ({ ok: false, detail: 'Something went wrong while preparing the documents', skipped: false, byHand: false }));
      await api('POST', `/automations/jobs/${job.id}`, r);
      if ((!r.ok && !r.skipped) || r.byHand) addExternalTask(makeTask({ title: r.byHand ? `Give ${job.name} the signing link for ${job.templateName || 'their documents'}` : `Send ${job.templateName || 'documents'} to ${job.name} by hand`, description: r.detail, priority: 'high', due: iso(new Date()), relatedType: job.kind === 'lead' ? 'candidate' : 'driver', related: job.name, recordKind: job.kind, recordId: job.record }));
    }
  } catch { /* offline: the packet is handed out again later or shown as failed */ } finally { busy = false; }
}
export function startJobs() { if (!session) return; setTimeout(look, 4000); setInterval(look, 20_000); }
