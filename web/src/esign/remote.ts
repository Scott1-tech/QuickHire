/* E-sign with a server: sending, reminding, voiding and correcting happen
   there, and every recipient signs on their own link. The store only mirrors
   the result. Without a server the store's own simulation is used instead. */
import { api, ApiError, session } from '../shell/session';
import { store, svc, Envelope, uid, nowIso } from './store';
import { getDocBytes } from './pdfgen';
import { downloadBytes, safeFilename } from './pdf';
import { getBlob, uploadBlob } from './blobs';
import { activeRecipients, validateForSend } from './model';

export interface Undelivered { recipientId: string; name: string; link: string; reason: string }
export interface SendResult { ok: boolean; errors: string[]; undelivered?: Undelivered[]; message?: string }
const isRemote = (e?: Envelope | null) => !!session && !!(e as any)?.server;
const failed = (e: any): SendResult => ({ ok: false, errors: e instanceof ApiError ? e.body?.errors || [e.message] : ['The server could not be reached. Try again.'] });

/** Put the server's copy in the store and let sync treat it as current. */
export function adopt(env: any) { const i = store.envelopes.findIndex((x) => x.id === env.id); if (i >= 0) store.envelopes[i] = env; else store.envelopes.unshift(env); svc.touch(); }

async function payload(e: Envelope) {
  const documents = [];
  for (const d of e.documents) {
    // built-in forms are drawn here, so the server gets the exact pages the sender saw
    let blobId = d.source === 'pdf' ? d.blobId : undefined; let bytes = blobId ? (await getBlob(blobId))?.bytes : undefined;
    if (!blobId || !bytes) { bytes = await getDocBytes(d); blobId = uid('blob'); }
    await uploadBlob(blobId, bytes);
    documents.push({ id: d.id, name: d.name, blobId, catalogKey: d.catalogKey, carrier: d.carrier });
  }
  return { ...e, documents, maxReminders: store.settings.reminders.maxCount, disclosureExtra: (store.settings as any).disclosureExtra || '' };
}

export async function send(id: string): Promise<SendResult> {
  if (!session) return svc.send(id);
  const e = svc.envelope(id); if (!e) return { ok: false, errors: ['Envelope not found'] };
  const errors = validateForSend(e); if (errors.length) return { ok: false, errors };
  try { const r = await api('POST', '/esign/envelopes', await payload(e)); adopt(r.envelope); return { ok: true, errors: [], undelivered: r.undelivered }; } catch (x) { return failed(x); }
}
async function act(id: string, path: string, body: any, local: () => SendResult): Promise<SendResult> {
  if (!isRemote(svc.envelope(id))) return local();
  try { const r = await api('POST', `/esign/envelopes/${id}/${path}`, body || {}); adopt(r.envelope); return { ok: true, errors: [], undelivered: r.undelivered }; } catch (x) { return failed(x); }
}
export const remind = (id: string) => act(id, 'remind', null, () => { const r = svc.remind(id); return { ok: r.ok, errors: r.ok ? [] : [r.message || 'Could not remind'] }; });
export const resend = (id: string) => act(id, 'remind', null, () => { svc.resend(id); return { ok: true, errors: [] }; });
export const voidIt = (id: string, reason: string) => act(id, 'void', { reason }, () => { svc.void(id, reason); return { ok: true, errors: [] }; });
export const beginCorrect = (id: string) => act(id, 'correct/begin', null, () => (svc.beginCorrect(id) ? { ok: true, errors: [] } : { ok: false, errors: ['This envelope can no longer be corrected'] }));
export const cancelCorrect = (id: string) => act(id, 'correct/cancel', null, () => { svc.cancelCorrect(id); return { ok: true, errors: [] }; });
export async function finishCorrect(id: string): Promise<SendResult> {
  const e = svc.envelope(id); if (!e || !isRemote(e)) return svc.finishCorrect(id);
  const errors = validateForSend(e); if (errors.length) return { ok: false, errors };
  return act(id, 'correct/finish', { recipients: e.recipients, fields: e.fields, subject: e.subject, message: e.message, signingOrder: e.signingOrder }, () => ({ ok: false, errors: [] }));
}
/** One line for a toast about people the server could not email. */
export const missedNote = (r: SendResult) => (r.undelivered?.length ? `Email to ${r.undelivered.map((u) => u.name).join(', ')} was not delivered. Copy their signing link from the envelope.` : '');

export async function signingLink(envId: string, rid: string): Promise<string> { return (await api('POST', `/esign/envelopes/${envId}/link/${rid}`, {})).link; }
/** Sign here and now on this device: the same page a recipient gets, in a new tab. */
export async function openSigning(envId: string, rid: string) {
  const w = window.open('', '_blank'); // opened now, browsers block it after the request
  try { const link = await signingLink(envId, rid); if (w) w.location.href = link; else window.location.href = link; } catch (e) { w?.close(); throw e; }
}
export const usesServer = (envId: string) => isRemote(svc.envelope(envId));

export async function bulkSend(tplId: string, rows: Parameters<typeof svc.bulkSend>[1]) {
  if (!session) return svc.bulkSend(tplId, rows);
  const t = svc.template(tplId); if (!t) return null;
  const batch = { id: uid('batch'), templateId: tplId, name: `${t.name} · ${new Date().toLocaleDateString()}`, createdAt: nowIso(), count: 0, failed: 0 };
  const results: { name: string; ok: boolean; envId?: string; error?: string }[] = [];
  for (const row of rows) {
    const out = svc.envelopeFromTemplate(tplId, { ...(row.person || {}), name: row.name || row.person?.name || '', email: row.email || row.person?.email || '', phone: row.phone || row.person?.phone } as any);
    if (!out) { batch.failed++; results.push({ name: row.name, ok: false, error: 'Template missing' }); continue; }
    out.env.batchId = batch.id; const r = await send(out.env.id);
    if (r.ok) batch.count++; else batch.failed++;
    results.push({ name: row.name, ok: r.ok, envId: out.env.id, error: r.errors[0] || missedNote(r) || undefined });
  }
  store.batches.unshift(batch); svc.touch();
  return { batch, results };
}
export async function startSelfService(id: string, who: { name: string; email: string; phone?: string }): Promise<{ envId?: string; rid?: string; error?: string }> {
  if (!session) { const r = svc.submitPowerForm(id, who); return !r || r.errors?.length || !r.recipientId ? { error: r?.errors?.[0] || 'This link is not available' } : { envId: r.env.id, rid: r.recipientId }; }
  const pf = store.powerforms.find((x) => x.id === id); const out = pf?.active ? svc.envelopeFromTemplate(pf.templateId, who as any) : null; if (!pf || !out) return { error: 'This link is not available' };
  out.env.title = `${pf.name} — ${who.name} (self-service)`;
  const r = await send(out.env.id); if (!r.ok) return { error: r.errors[0] };
  pf.uses++; svc.touch();
  return { envId: out.env.id, rid: activeRecipients(svc.envelope(out.env.id)!).find((x) => x.email === who.email)?.id };
}
/** One document of a finished envelope as its own sealed PDF. */
export async function downloadOne(e: Envelope, d: { id: string; name: string }) { downloadBytes(await api<Uint8Array>('GET', `/esign/envelopes/${e.id}/pdf?doc=${encodeURIComponent(d.id)}`), `${safeFilename(d.name)} (signed).pdf`); }
