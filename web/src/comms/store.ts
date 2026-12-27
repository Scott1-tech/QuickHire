import { disk } from '../shell/disk';
import { api as call, COMPANY, memberName, session } from '../shell/session';
import { svc as shellSvc } from '../shell/store';
import { store as hireStore } from '../hire/store';
import { store as recruitStore } from '../recruit/store';
import { lifecycleLabel } from '../pipes/lifecycle';
import { stageTitle } from '../pipes/config';
import React from 'react';
import { MY_ID, MY_NAME } from '../shell/session';
import { addExternalTask } from '../tasks/bus';
import { api, bg } from './api';

/* ============================================================================
   QuickHire unified communications + FMCSA store
   In-memory mock backing the documented API surface:
     RingCentral:  /api/ringcentral/*  /api/drivers/:id/sms|call-log|messages
     Email:        /api/email/*         /api/drivers/:id/email|emails
     FMCSA:        /api/fmcsa/*         /api/carriers/:id/fmcsa-fill
   ========================================================================== */

const nowMinus = (mins: number) => new Date(Date.now() - mins * 60000).toISOString();
let _id = 0;
const uid = (p = 'm') => p + (++_id) + '_' + Date.now().toString(36);

export const fmtWhen = (ts: string) => {
  const d = new Date(ts); const diff = (Date.now() - d.getTime()) / 60000;
  if (diff < 1) return 'now';
  if (diff < 60) return Math.round(diff) + 'm';
  if (diff < 60 * 24) return Math.round(diff / 60) + 'h';
  const days = Math.round(diff / 1440); if (days < 7) return days + 'd';
  return ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getMonth()] + ' ' + d.getDate();
};
export const fmtClock = (ts: string) => { const d = new Date(ts); let h = d.getHours(); const m = String(d.getMinutes()).padStart(2, '0'); const ap = h >= 12 ? 'pm' : 'am'; h = h % 12 || 12; return `${h}:${m} ${ap}`; };

/* ---------------- accounts ---------------- */
export type Account = { id: string; type: 'ringcentral' | 'email' | 'fmcsa'; label: string; provider: string; status: 'connected' | 'disconnected' | 'demo' | 'error'; connectedAt: string; lastSyncAt: string };

/* ---------------- RingCentral numbers ---------------- */
export type RcNumber = { id: string; phoneNumber: string; label: string; extensionId: string; smsEnabled: boolean; callsEnabled: boolean; assignedUser: string; assignedTeam: string; receiveSms: boolean; receiveCalls: boolean; sharedInbox: boolean; defaultOutbound: boolean; active: boolean };

/* ---------------- Email inboxes ---------------- */
export type EmailInbox = { id: string; emailAddress: string; label: string; provider: string; assignedUser: string; assignedTeam: string; receiveEmails: boolean; sendEmails: boolean; sharedInbox: boolean; defaultOutbound: boolean; signature: string; active: boolean };

const store = {
  accounts: [
    { id: 'acc_rc', type: 'ringcentral', label: 'RingCentral', provider: 'RingCentral', status: 'connected', accountId: 'RC-8842019', extensionId: 'EXT-101', webhookStatus: 'active', connectedAt: nowMinus(60 * 24 * 30), lastSyncAt: nowMinus(4) },
    { id: 'acc_email', type: 'email', label: 'Email', provider: 'Gmail', status: 'connected', connectedAt: nowMinus(60 * 24 * 20), lastSyncAt: nowMinus(12) },
    { id: 'acc_fmcsa', type: 'fmcsa', label: 'FMCSA', provider: 'FMCSA SAFER', status: 'demo', dataMode: 'demo', webKey: '', cacheHours: 24, autoFill: true, mismatchTasks: true, watchlistChecks: true, connectedAt: nowMinus(60 * 24 * 10), lastSyncAt: nowMinus(20) },
    { id: 'acc_tenstreet', type: 'tenstreet', label: 'Tenstreet', provider: 'Tenstreet', status: 'demo', connectedAt: nowMinus(60 * 24 * 5), lastSyncAt: nowMinus(35) },
  ] as any[],

  rcNumbers: [
    { id: 'rc1', phoneNumber: '+1 214-555-1000', label: 'Recruiting Main', extensionId: 'EXT-101', smsEnabled: true, callsEnabled: true, assignedUser: MY_NAME, assignedTeam: 'Recruiting', receiveSms: true, receiveCalls: true, sharedInbox: true, defaultOutbound: true, active: true },
    { id: 'rc2', phoneNumber: '+1 214-555-1010', label: 'Compliance Line', extensionId: 'EXT-110', smsEnabled: true, callsEnabled: true, assignedUser: 'Dana Reed', assignedTeam: 'Compliance', receiveSms: true, receiveCalls: true, sharedInbox: true, defaultOutbound: false, active: true },
    { id: 'rc3', phoneNumber: '+1 469-555-2200', label: 'Dispatch', extensionId: 'EXT-120', smsEnabled: true, callsEnabled: true, assignedUser: 'Sam Pike', assignedTeam: 'Dispatch', receiveSms: false, receiveCalls: true, sharedInbox: false, defaultOutbound: false, active: true },
    { id: 'rc4', phoneNumber: '+1 214-555-1099', label: 'Office Fax (voice only)', extensionId: 'EXT-199', smsEnabled: false, callsEnabled: true, assignedUser: '—', assignedTeam: 'Office', receiveSms: false, receiveCalls: false, sharedInbox: false, defaultOutbound: false, active: false },
  ] as RcNumber[],

  emailInboxes: [
    { id: 'em1', emailAddress: 'recruiting@quickhire.com', label: 'Recruiting', provider: 'Gmail', assignedUser: MY_NAME, assignedTeam: 'Recruiting', receiveEmails: true, sendEmails: true, sharedInbox: true, defaultOutbound: true, signature: 'Nina Patel · QuickHire Recruiting · (214) 555-1000', active: true },
    { id: 'em2', emailAddress: 'safety@quickhire.com', label: 'Safety', provider: 'Gmail', assignedUser: 'Dana Reed', assignedTeam: 'Safety', receiveEmails: true, sendEmails: true, sharedInbox: true, defaultOutbound: false, signature: 'QuickHire Safety Department', active: true },
    { id: 'em3', emailAddress: 'compliance@quickhire.com', label: 'Compliance', provider: 'Outlook', assignedUser: 'Dana Reed', assignedTeam: 'Compliance', receiveEmails: true, sendEmails: true, sharedInbox: true, defaultOutbound: false, signature: 'QuickHire Compliance', active: true },
    { id: 'em4', emailAddress: 'dispatch@quickhire.com', label: 'Dispatch', provider: 'Gmail', assignedUser: 'Sam Pike', assignedTeam: 'Dispatch', receiveEmails: true, sendEmails: true, sharedInbox: true, defaultOutbound: false, signature: 'QuickHire Dispatch', active: true },
    { id: 'em5', emailAddress: 'nina@quickhire.com', label: MY_NAME, provider: 'Gmail', assignedUser: MY_NAME, assignedTeam: 'Recruiting', receiveEmails: true, sendEmails: true, sharedInbox: false, defaultOutbound: false, signature: 'Nina Patel · QuickHire', active: true },
  ] as EmailInbox[],

  smsTemplates: [
    { id: 'st1', name: 'Application reminder', body: 'Hi {name}, this is {recruiter} at QuickHire. Just a reminder to finish your driver application — reply here with any questions.' },
    { id: 'st2', name: 'Missing document request', body: 'Hi {name}, we still need your {doc}. You can upload it securely here: {link}' },
    { id: 'st3', name: 'Medical card renewal', body: 'Hi {name}, your medical card is expiring soon. Please send an updated copy so we can keep you compliant.' },
    { id: 'st4', name: 'DocuSign reminder', body: 'Hi {name}, your onboarding documents are ready to sign. It takes 2 minutes: {link}' },
    { id: 'st5', name: 'Orientation reminder', body: 'Hi {name}, reminder that orientation is scheduled. Reply CONFIRM to lock it in.' },
  ],
  emailTemplates: [
    { id: 'et1', name: 'Application reminder', subject: 'Finish your QuickHire application', body: 'Hi {name},\n\nJust a friendly reminder to complete your driver application. Let me know if you have any questions.\n\n{signature}' },
    { id: 'et2', name: 'Missing document request', subject: 'Document needed: {doc}', body: 'Hi {name},\n\nWe still need your {doc} to move forward. You can upload it here: {link}\n\n{signature}' },
    { id: 'et3', name: 'Medical card renewal', subject: 'Medical card renewal', body: 'Hi {name},\n\nOur records show your medical card is expiring soon. Please reply with an updated copy.\n\n{signature}' },
    { id: 'et4', name: 'DocuSign reminder', subject: 'Your documents are ready to sign', body: 'Hi {name},\n\nYour onboarding package is ready for signature: {link}\n\n{signature}' },
    { id: 'et5', name: 'Employment verification follow-up', subject: 'Employment verification request', body: 'Hello,\n\nWe are verifying employment for {name}. Please confirm the dates of employment at your earliest convenience.\n\n{signature}' },
    { id: 'et6', name: 'Orientation reminder', subject: 'Orientation details', body: 'Hi {name},\n\nReminder about your upcoming orientation. Please confirm your attendance.\n\n{signature}' },
    { id: 'et7', name: 'Carrier requirements reminder', subject: 'Outstanding carrier requirements', body: 'Hello,\n\nThe following requirements are still outstanding for your carrier setup. Please review and complete them.\n\n{signature}' },
  ],

  contacts: [
    { id: 'p1', name: 'Robert Johnson', kind: 'candidate', phone: '+1 555-010-0101', email: 'rj@example.com', carrier: 'Grand One LLC', stage: 'Screening', recruiter: MY_NAME, missing: ['Medical Card'], rcNumberId: 'rc1', inboxId: 'em1', docusign: 'Not sent', optOut: false },
    { id: 'p4', name: 'Sarah Chen', kind: 'candidate', phone: '+1 555-010-0104', email: 'sc@example.com', carrier: 'Grand One LLC', stage: 'Offer', recruiter: MY_NAME, missing: [], rcNumberId: 'rc1', inboxId: 'em1', docusign: 'In Progress', optOut: false },
    { id: 'p3', name: 'Derek Hill', kind: 'candidate', phone: '+1 555-010-0103', email: 'dh@example.com', carrier: 'Grand One LLC', stage: 'Background Check', recruiter: 'Dana Reed', missing: [], rcNumberId: 'rc2', inboxId: 'em3', docusign: 'Complete', optOut: false },
    { id: 'p7', name: 'Kevin Brooks', kind: 'candidate', phone: '+1 555-010-0107', email: 'kb@example.com', carrier: 'Grand One LLC', stage: 'Screening', recruiter: MY_NAME, missing: ['Medical Card'], rcNumberId: 'rc1', inboxId: 'em1', docusign: 'Not sent', optOut: false },
    { id: 'p5', name: 'Mike Okafor', kind: 'driver', phone: '+1 555-010-0105', email: 'mo@example.com', carrier: 'Grand One LLC', stage: 'Onboarding', recruiter: 'Dana Reed', missing: ['W-9'], rcNumberId: 'rc1', inboxId: 'em1', docusign: 'Pending', optOut: false },
  ] as any[],

  messages: [] as any[],

  // FMCSA "public dataset" the demo lookups resolve against
  fmcsaDb: [
    { dotNumber: '1234567', mcNumber: 'MC-123456', legalName: 'GRAND ONE LLC', dbaName: 'Grand One', operatingStatus: 'Active', authorityStatus: 'Active', physicalAddress: '1200 Fleet Ave, Dallas, TX 75201', mailingAddress: '1200 Fleet Ave, Dallas, TX 75201', phone: '(214) 555-0100', powerUnits: 48, drivers: 52, safetyRating: 'Satisfactory', mcs150Date: '2025-11-02', state: 'TX' },
    { dotNumber: '2345678', mcNumber: 'MC-234567', legalName: 'DT NATIONAL TRANSPORTATION LLC', dbaName: 'DT National', operatingStatus: 'Active', authorityStatus: 'Active', physicalAddress: '88 Cargo Rd, Atlanta, GA 30301', mailingAddress: 'PO Box 441, Atlanta, GA 30301', phone: '(404) 555-0200', powerUnits: 23, drivers: 25, safetyRating: 'None', mcs150Date: '2025-08-14', state: 'GA' },
    { dotNumber: '3456789', mcNumber: 'MC-345678', legalName: 'PREMIER TRUCKING GROUP INC', dbaName: '', operatingStatus: 'Active', authorityStatus: 'Active', physicalAddress: '500 Lane St, Chicago, IL 60601', mailingAddress: '500 Lane St, Chicago, IL 60601', phone: '(312) 555-0300', powerUnits: 14, drivers: 14, safetyRating: 'Conditional', mcs150Date: '2025-03-09', state: 'IL' },
    { dotNumber: '4567890', mcNumber: 'MC-456789', legalName: 'RMR TRANSPORT', dbaName: 'RMR', operatingStatus: 'Active', authorityStatus: 'Pending', physicalAddress: '77 Depot Way, Phoenix, AZ 85001', mailingAddress: '77 Depot Way, Phoenix, AZ 85001', phone: '(602) 555-0400', powerUnits: 6, drivers: 5, safetyRating: 'None', mcs150Date: '2024-12-20', state: 'AZ' },
    { dotNumber: '998812', mcNumber: 'MC-998812', legalName: 'MIDWEST FREIGHT LINES LLC', dbaName: 'Midwest Freight', operatingStatus: 'Active', authorityStatus: 'Active', physicalAddress: '410 Industrial Pkwy, Columbus, OH 43201', mailingAddress: '410 Industrial Pkwy, Columbus, OH 43201', phone: '(614) 555-0710', powerUnits: 31, drivers: 34, safetyRating: 'Satisfactory', mcs150Date: '2025-10-01', state: 'OH' },
    { dotNumber: '771204', mcNumber: 'MC-771204', legalName: 'BLUE RIDGE CARRIERS INC', dbaName: '', operatingStatus: 'Out of Service', authorityStatus: 'Inactive', physicalAddress: '9 Summit Rd, Knoxville, TN 37901', mailingAddress: '9 Summit Rd, Knoxville, TN 37901', phone: '(865) 555-0990', powerUnits: 0, drivers: 0, safetyRating: 'Unsatisfactory', mcs150Date: '2023-06-15', state: 'TN' },
  ] as any[],

  snapshots: [] as any[],
  mismatches: [] as any[],
  watchlist: [] as any[],
  recentSearches: [] as any[],
  employment: [] as any[],
};

/* seed one previous-employer entry on Robert Johnson so the section isn't empty */
store.employment = [] as any[];

/* seed a few realistic messages across channels */
function seed() {
  const add = (m: any) => store.messages.push({ id: uid(), read: true, needsReply: false, attachments: [], ...m });
  add({ contactId: 'p1', channel: 'sms', direction: 'inbound', from: '+1 555-010-0101', to: '+1 214-555-1000', via: 'rc1', recruiter: MY_NAME, body: 'Hi, where do I send my medical card?', status: 'received', time: nowMinus(140), needsReply: false });
  add({ contactId: 'p1', channel: 'sms', direction: 'outbound', from: '+1 214-555-1000', to: '+1 555-010-0101', via: 'rc1', recruiter: MY_NAME, body: 'You can upload it with this secure link, or text a photo here.', status: 'delivered', time: nowMinus(131) });
  add({ contactId: 'p1', channel: 'sms', direction: 'inbound', from: '+1 555-010-0101', to: '+1 214-555-1000', via: 'rc1', recruiter: MY_NAME, body: 'Yes I can come in Thursday for orientation', status: 'received', time: nowMinus(12), read: false, needsReply: true });
  add({ contactId: 'p1', channel: 'call', direction: 'outbound', from: '+1 214-555-1000', to: '+1 555-010-0101', via: 'rc1', recruiter: MY_NAME, body: 'Call to confirm documents', callOutcome: 'connected', durationSec: 214, status: 'completed', time: nowMinus(200) });

  add({ contactId: 'p4', channel: 'email', direction: 'outbound', from: 'recruiting@quickhire.com', to: 'sc@example.com', via: 'em1', recruiter: MY_NAME, subject: 'Your offer package is ready', body: 'Hi Sarah — your offer package is ready for signature. Let me know if you have any questions.', status: 'delivered', time: nowMinus(80) });
  add({ contactId: 'p4', channel: 'email', direction: 'inbound', from: 'sc@example.com', to: 'recruiting@quickhire.com', via: 'em1', recruiter: MY_NAME, subject: 'Re: Your offer package is ready', body: 'Reviewing the offer now, thank you!', status: 'received', time: nowMinus(45), read: false, needsReply: true });

  add({ contactId: 'p3', channel: 'call', direction: 'inbound', from: '+1 555-010-0103', to: '+1 214-555-1010', via: 'rc2', recruiter: 'Dana Reed', body: 'Missed call', callOutcome: 'missed', status: 'missed', time: nowMinus(180), read: false, needsReply: true });
  add({ contactId: 'p3', channel: 'voicemail', direction: 'inbound', from: '+1 555-010-0103', to: '+1 214-555-1010', via: 'rc2', recruiter: 'Dana Reed', body: 'Voicemail: background check consent is signed, call me back.', durationSec: 31, status: 'received', time: nowMinus(178), read: false });

  add({ contactId: 'p7', channel: 'sms', direction: 'outbound', from: '+1 214-555-1000', to: '+1 555-010-0107', via: 'rc1', recruiter: MY_NAME, body: 'Hi Kevin, we still need your medical card.', status: 'failed', time: nowMinus(300), needsReply: true });
  add({ contactId: 'p5', channel: 'internal_note', direction: 'outbound', from: 'Dana Reed', to: '', via: '', recruiter: 'Dana Reed', body: 'Driver prefers calls after 5pm. W-9 still outstanding.', status: 'note', time: nowMinus(90) });
}
if (!session) seed();

/* ---------------- real workspace: the people are your leads and drivers ---------------- */
const LS = 'qh_comms_v1';
const last10 = (p: any) => String(p || '').replace(/\D/g, '').slice(-10);
let people: { at: number; list: any[] } = { at: 0, list: [] };
function livePeople(): any[] {
  if (Date.now() - people.at < 400) return people.list;
  const line = store.rcNumbers[0]?.id, box = store.emailInboxes[0]?.id;
  const list = [
    ...hireStore.drivers.filter((d: any) => !d.archived).map((d: any) => ({ id: d.id, name: d.name, kind: 'driver', phone: d.phone, email: d.email, carrier: d.carrier, stage: lifecycleLabel(d), recruiter: d.ownerName, missing: (d.documents || []).filter((x: any) => x.required && x.status === 'missing').map((x: any) => x.name), rcNumberId: line, inboxId: box, docusign: '', optOut: false })),
    ...recruitStore.leads.filter((l: any) => !l.archived && !l.convertedTo).map((l: any) => ({ id: l.id, name: l.name, kind: 'candidate', phone: l.phone, email: l.email, carrier: l.carrier, stage: stageTitle(l.stageName), recruiter: memberName(l.ownerId) || '', missing: [], rcNumberId: line, inboxId: box, docusign: '', optOut: !!l.consent?.doNotContact })),
  ];
  const known = new Set(list.map((c) => last10(c.phone)).filter(Boolean)); const ids = new Set(list.map((c) => c.id));
  for (const m of store.messages) { const p = last10(m.from); if (m.direction === 'inbound' && p && !ids.has(m.contactId) && !known.has(p)) { known.add(p); list.push({ id: 'phone:' + p, name: m.from, kind: 'candidate', phone: m.from, email: '', carrier: '', stage: 'Unknown number', recruiter: '', missing: [], rcNumberId: line, inboxId: box, docusign: '', optOut: false }); } }
  people = { at: Date.now(), list }; return list;
}
function belongs(m: any, contactId: string) { if (m.contactId) return m.contactId === contactId; const c = contact(contactId); return !!c && !!last10(m.from) && last10(m.from) === last10(c.phone); }
if (session) {
  store.rcNumbers = [{ ...store.rcNumbers[0], id: 'company', phoneNumber: '', label: `${COMPANY} number`, extensionId: '' }];
  store.emailInboxes = [{ ...store.emailInboxes[0], id: 'company', emailAddress: '', label: COMPANY, provider: 'Server', signature: `${MY_NAME} · ${COMPANY}` }];
  store.accounts.forEach((a) => { a.status = a.type === 'email' && session!.email ? 'connected' : 'not_connected'; delete a.connectedAt; delete a.lastSyncAt; delete a.accountId; });
  store.emailTemplates.forEach((t) => { t.subject = t.subject.replace('QuickHire', COMPANY); }); store.smsTemplates.forEach((t) => { t.body = t.body.replace('QuickHire', COMPANY); });
  try { store.messages = JSON.parse(disk.getItem(LS) || '{}').messages || []; } catch { store.messages = []; }
  Object.defineProperty(store, 'contacts', { get: livePeople });
  window.addEventListener('storage', (e) => { if (e.key === LS && e.newValue) { try { store.messages = JSON.parse(e.newValue).messages || []; people.at = 0; listeners.forEach((l) => l()); } catch { /* ignore */ } } });
}
/** Send for real and say so only when it worked. */
function deliver(m: any, c: any, job: Promise<any>, opts: any) {
  job.then((r) => { if (r?.simulated || r?.sent === false) throw new Error(r.reason || 'This channel isn’t connected yet'); m.status = 'sent'; }).catch((e) => {
    m.status = 'failed'; m.error = e.message; shellSvc.notify('action', `${m.channel === 'email' ? 'Email' : 'Text'} to ${c?.name || m.to} was not sent`, e.message);
  }).finally(emit);
  if (opts.followUp) svc._task({ title: `Follow up — ${c?.name}`, contactId: m.contactId, related: c?.name, tags: ['Follow-up'] });
  emit(); return m;
}

/* ---------------- pub/sub ---------------- */
const listeners = new Set<() => void>();
const emit = () => { if (session) { try { disk.setItem(LS, JSON.stringify({ messages: store.messages })); } catch { /* full */ } } listeners.forEach((l) => l()); };
export function useComms() {
  const [, force] = React.useReducer((x) => x + 1, 0);
  React.useEffect(() => { listeners.add(force); return () => { listeners.delete(force); }; }, []);
  return store;
}
export const getStore = () => store;

const contact = (id: string) => store.contacts.find((c) => c.id === id);
const rcNumber = (id: string) => store.rcNumbers.find((n) => n.id === id);
const inbox = (id: string) => store.emailInboxes.find((n) => n.id === id);

/* ---------------- service: RingCentral ---------------- */
export const svc = {
  // GET /api/ringcentral/status , /api/email/status , /api/fmcsa/status
  status(type: 'ringcentral' | 'email' | 'fmcsa') { return store.accounts.find((a) => a.type === type); },

  // GET /api/ringcentral/numbers
  numbers() { return store.rcNumbers; },
  // PATCH /api/ringcentral/numbers/:id/settings
  patchNumber(id: string, patch: any) { const n = rcNumber(id); if (n) Object.assign(n, patch); bg(api.patchNumber(id, patch)); emit(); return n; },
  syncNumbers() {
    const a = store.accounts.find((x) => x.type === 'ringcentral');
    if (a) a.lastSyncAt = new Date().toISOString();
    emit();
    // Pull the live provisioned numbers from RingCentral (when the backend is
    // connected). Falls back silently to the local list in the static preview.
    api.rcSync().then((res: any) => {
      if (res && res.simulated === false && Array.isArray(res.numbers) && res.numbers.length) {
        store.rcNumbers = res.numbers;
      }
      if (a) a.lastSyncAt = new Date().toISOString();
      emit();
    }).catch(() => {});
    return store.rcNumbers;
  },

  /* Pull live connection status + provisioned numbers/inboxes from the backend
     when a real deployment is serving the SPA. No-ops in the static preview. */
  async hydrate() {
    const set = (type: 'ringcentral' | 'email' | 'fmcsa', patch: any) => {
      const a = store.accounts.find((x) => x.type === type); if (a && patch) Object.assign(a, patch);
    };
    try {
      const [rc, em, fm] = await Promise.all([
        api.rcStatus().catch(() => null),
        api.emailStatus().catch(() => null),
        api.fmcsaStatus().catch(() => null),
      ]);
      if (rc) set('ringcentral', rc);
      if (em) set('email', em);
      if (fm) set('fmcsa', fm);
      if (rc && rc.connected) {
        const nums = await api.rcNumbers().catch(() => null);
        if (Array.isArray(nums) && nums.length) store.rcNumbers = nums;
      }
      if (em && em.connected) {
        const ibs = await api.inboxes().catch(() => null);
        if (Array.isArray(ibs) && ibs.length) store.emailInboxes = ibs;
      }
      emit();
    } catch { /* offline / static preview */ }
  },
  // POST /api/ringcentral/test-sms
  testSms(numberId: string) { bg(api.testSms(rcNumber(numberId)?.phoneNumber || '')); emit(); return { ok: true, number: rcNumber(numberId)?.phoneNumber }; },

  // GET /api/email/inboxes  + PATCH settings
  inboxes() { return store.emailInboxes; },
  patchInbox(id: string, patch: any) { const n = inbox(id); if (n) Object.assign(n, patch); bg(api.patchInbox(id, patch)); emit(); return n; },
  testEmail(inboxId: string) { bg(api.testEmail(inbox(inboxId)?.emailAddress || '')); emit(); return { ok: true, inbox: inbox(inboxId)?.emailAddress }; },

  // GET /api/drivers/:id/messages
  messagesFor(contactId: string) { return store.messages.filter((m) => belongs(m, contactId)).sort((a, b) => +new Date(a.time) - +new Date(b.time)); },

  markRead(contactId: string) { if (session && !store.messages.some((m) => !m.read && belongs(m, contactId))) return; store.messages.forEach((m) => { if (belongs(m, contactId)) { m.read = true; if (m.direction === 'inbound') m.needsReply = false; } }); emit(); },

  // POST /api/drivers/:id/sms
  sendSms(contactId: string, fromNumberId: string, body: string, opts: any = {}) {
    const c = contact(contactId); const n = rcNumber(fromNumberId);
    const fail = opts.simulateFail || /\bFAILTEST\b/.test(body);
    const m = { id: uid('sms'), contactId, channel: 'sms', direction: 'outbound', from: n?.phoneNumber || '', to: c?.phone || '', via: fromNumberId, recruiter: opts.recruiter || MY_NAME, body, status: fail ? 'failed' : 'sent', time: new Date().toISOString(), read: true, needsReply: false, attachments: [] };
    store.messages.push(m);
    if (session) { m.status = 'sending'; return deliver(m, c, fromNumberId === 'company' ? call('POST', '/messages/sms', { to: c?.phone || '', body }) : api.driverSms(contactId, { to: c?.phone, body, from: fromNumberId }), opts); }
    bg(api.driverSms(contactId, { to: c?.phone, body, from: fromNumberId }));
    if (!fail) setTimeout(() => { m.status = 'delivered'; emit(); }, 900);
    if (fail) this._task({ title: `Failed SMS — ${c?.name}`, contactId, priority: 'high', tags: ['Message', 'Follow-up'], related: c?.name, alert: true });
    if (opts.followUp) this._task({ title: `Follow up — ${c?.name}`, contactId, related: c?.name, tags: ['Follow-up'] });
    emit(); return m;
  },

  // POST /api/drivers/:id/call-log
  logCall(contactId: string, fromNumberId: string, outcome: string, note = '', opts: any = {}) {
    const c = contact(contactId); const n = rcNumber(fromNumberId);
    const m = { id: uid('call'), contactId, channel: outcome === 'left_voicemail' ? 'voicemail' : 'call', direction: 'outbound', from: n?.phoneNumber || '', to: c?.phone || '', via: fromNumberId, recruiter: opts.recruiter || MY_NAME, body: note || CALL_OUTCOMES.find((o) => o.key === outcome)?.label || 'Call', callOutcome: outcome, durationSec: opts.durationSec || 0, status: 'completed', time: new Date().toISOString(), read: true, needsReply: false };
    store.messages.push(m);
    bg(api.driverCall(contactId, { to: c?.phone, outcome, notes: note, from: fromNumberId }));
    if (outcome === 'no_answer' || outcome === 'follow_up' || outcome === 'left_voicemail') this._task({ title: `Call driver back — ${c?.name}`, contactId, related: c?.name, tags: ['Follow-up'] });
    if (outcome === 'bad_number') this._task({ title: `Bad number — verify contact for ${c?.name}`, contactId, related: c?.name, priority: 'high', tags: ['Follow-up'], alert: true });
    emit(); return m;
  },

  // POST /api/drivers/:id/email
  sendEmail(contactId: string, fromInboxId: string, subject: string, body: string, opts: any = {}) {
    const c = contact(contactId); const i = inbox(fromInboxId);
    const fail = opts.simulateFail;
    const m = { id: uid('em'), contactId, channel: 'email', direction: 'outbound', from: i?.emailAddress || '', to: c?.email || '', via: fromInboxId, recruiter: opts.recruiter || MY_NAME, subject, body, status: fail ? 'failed' : 'sent', time: new Date().toISOString(), read: true, needsReply: false, attachments: opts.attachments || [] };
    store.messages.push(m);
    if (session) { m.status = 'sending'; return deliver(m, c, fromInboxId === 'company' ? call('POST', '/messages/email', { to: c?.email || '', subject, body }) : api.driverEmail(contactId, { to: c?.email, subject, body, from: fromInboxId }), opts); }
    bg(api.driverEmail(contactId, { to: c?.email, subject, body, from: fromInboxId }));
    if (!fail) setTimeout(() => { m.status = 'delivered'; emit(); }, 900);
    if (fail) this._task({ title: `Failed email — ${c?.name}`, contactId, priority: 'high', tags: ['Follow-up'], related: c?.name, alert: true });
    if (opts.followUp) this._task({ title: `Follow up — ${c?.name}`, contactId, related: c?.name, tags: ['Follow-up'] });
    emit(); return m;
  },

  /** Show a call made/received in the in-app phone on this contact's thread.
      Display only — the phone already logged it, created tasks and hit the API. */
  recordCall(contactId: string, p: { direction: 'inbound' | 'outbound'; outcome: string; note?: string; durationSec?: number; number?: string }) {
    const c = contact(contactId); if (!c) return null;
    const line = store.rcNumbers.find((n) => n.defaultOutbound) || store.rcNumbers[0];
    const key = ({ wrong_number: 'bad_number' } as Record<string, string>)[p.outcome] || p.outcome;
    const label = CALL_OUTCOMES.find((o) => o.key === key) ? key : ({ not_interested: 'Not interested', missed: 'Missed' } as Record<string, string>)[p.outcome] || p.outcome;
    const out = p.direction === 'outbound';
    const m = { id: uid('call'), contactId, channel: p.outcome === 'left_voicemail' ? 'voicemail' : 'call', direction: p.direction, from: out ? line?.phoneNumber || '' : p.number || c.phone, to: out ? p.number || c.phone : line?.phoneNumber || '', via: line?.id || '', recruiter: MY_NAME, body: p.note || 'Call', callOutcome: label, durationSec: p.durationSec || 0, status: p.outcome === 'missed' ? 'missed' : 'completed', time: new Date().toISOString(), read: true, needsReply: p.outcome === 'missed' };
    store.messages.push(m); emit(); return m;
  },

  saveNote(contactId: string, body: string, opts: any = {}) {
    const m = { id: uid('note'), contactId, channel: 'internal_note', direction: 'outbound', from: opts.recruiter || MY_NAME, to: '', via: '', recruiter: opts.recruiter || MY_NAME, body, status: 'note', time: new Date().toISOString(), read: true, needsReply: false };
    store.messages.push(m); emit(); return m;
  },

  // STOP handling
  markOptOut(contactId: string) { const c = contact(contactId); if (c) c.optOut = true; emit(); },

  // DocuSign reminder via channel
  docusignReminder(contactId: string, channel: 'sms' | 'email') {
    const c = contact(contactId);
    if (channel === 'sms') return this.sendSms(contactId, c?.rcNumberId || 'rc1', `Hi ${c?.name?.split(' ')[0]}, your onboarding documents are ready to sign: https://quickhire.app/sign/${contactId}`, {});
    return this.sendEmail(contactId, c?.inboxId || 'em1', 'Your documents are ready to sign', `Hi ${c?.name?.split(' ')[0]},\n\nYour onboarding package is ready for signature: https://quickhire.app/sign/${contactId}\n\nQuickHire Recruiting`, {});
  },

  /* ---------------- service: FMCSA ---------------- */
  // GET /api/fmcsa/lookup?dot=&mc=&name=&phone=&state=
  fmcsaLookup(query: any) {
    const q = (s: string) => (s || '').toString().toLowerCase().replace(/[^a-z0-9]/g, '');
    const term = query.dot || query.mc || query.name || query.phone || query.q || '';
    const rec = store.fmcsaDb.find((r) =>
      (query.dot && q(r.dotNumber) === q(query.dot)) ||
      (query.mc && q(r.mcNumber).includes(q(query.mc))) ||
      (query.name && q(r.legalName).includes(q(query.name))) ||
      (query.phone && q(r.phone) === q(query.phone)) ||
      (query.q && (q(r.dotNumber).includes(q(query.q)) || q(r.mcNumber).includes(q(query.q)) || q(r.legalName).includes(q(query.q)) || q(r.dbaName).includes(q(query.q)))));
    const entry = { id: uid('rs'), term: String(term), at: new Date().toISOString(), found: !!rec, name: rec?.legalName || 'Not found', dot: rec?.dotNumber };
    store.recentSearches = [entry, ...store.recentSearches.filter((x) => x.term !== entry.term)].slice(0, 12);
    emit();
    if (!rec) return null;
    return { ...rec, source: store.accounts.find((a) => a.type === 'fmcsa')?.dataMode === 'api' ? 'FMCSA API' : 'FMCSA public dataset (demo)', fetchedAt: new Date().toISOString() };
  },
  testLookup() { return this.fmcsaLookup({ dot: '998812' }); },

  // compute mismatches between a QuickHire carrier and FMCSA snapshot
  detectMismatches(carrier: any, snap: any) {
    const out: any[] = [];
    const cmp = (field: string, label: string, cur: any, fm: any, severity = 'warning') => { if (cur && fm && String(cur).trim().toLowerCase() !== String(fm).trim().toLowerCase()) out.push({ field, label, currentValue: cur, fmcsaValue: fm, severity }); };
    cmp('legalName', 'Legal name', carrier.name, snap.legalName);
    cmp('dot', 'DOT number', carrier.dot, snap.dotNumber, 'error');
    cmp('mc', 'MC number', carrier.mc, snap.mcNumber, 'error');
    cmp('phone', 'Phone', carrier.phone, snap.phone);
    cmp('address', 'Address', carrier.address, snap.physicalAddress);
    if (snap.authorityStatus && snap.authorityStatus !== 'Active') out.push({ field: 'authority', label: 'Authority status', currentValue: carrier.auth || '—', fmcsaValue: snap.authorityStatus, severity: 'error' });
    const stale = snap.mcs150Date && (Date.now() - +new Date(snap.mcs150Date)) > 1000 * 60 * 60 * 24 * 365;
    if (stale) out.push({ field: 'mcs150', label: 'MCS-150 (data stale)', currentValue: '—', fmcsaValue: snap.mcs150Date, severity: 'warning' });
    return out;
  },

  // POST /api/carriers/:id/fmcsa-fill
  applyFmcsa(carrierId: string, snap: any) {
    const s = { id: uid('snap'), carrierId, dotNumber: snap.dotNumber, mcNumber: snap.mcNumber, legalName: snap.legalName, dbaName: snap.dbaName, operatingStatus: snap.operatingStatus, authorityStatus: snap.authorityStatus, physicalAddress: snap.physicalAddress, mailingAddress: snap.mailingAddress, phone: snap.phone, powerUnits: snap.powerUnits, drivers: snap.drivers, safetyRating: snap.safetyRating, mcs150Date: snap.mcs150Date, source: snap.source, fetchedAt: new Date().toISOString() };
    store.snapshots = [s, ...store.snapshots.filter((x) => x.carrierId !== carrierId)];
    emit(); return s;
  },
  snapshotFor(carrierId: string) { return store.snapshots.find((s) => s.carrierId === carrierId); },

  createMismatchTask(carrierName: string, mismatch: any) {
    this._task({ title: `Review FMCSA mismatch (${mismatch.label}) — ${carrierName}`, priority: mismatch.severity === 'error' ? 'high' : 'normal', related: carrierName, relatedType: 'carrier', carrier: carrierName, tags: ['Compliance', 'Carrier Setup'] });
  },

  // GET/POST/DELETE /api/fmcsa/watchlist
  watchlist() { return store.watchlist; },
  addWatch(snap: any) { if (store.watchlist.some((w) => w.dotNumber === snap.dotNumber)) return; bg(api.addWatch(snap)); store.watchlist.push({ id: uid('w'), dotNumber: snap.dotNumber, mcNumber: snap.mcNumber, name: snap.legalName, authorityStatus: snap.authorityStatus, safetyRating: snap.safetyRating, powerUnits: snap.powerUnits, drivers: snap.drivers, addedAt: new Date().toISOString(), lastChecked: new Date().toISOString(), change: null }); emit(); },
  removeWatch(id: string) { bg(api.removeWatch(id)); store.watchlist = store.watchlist.filter((w) => w.id !== id); emit(); },
  /** Undo for removeWatch: put the same entry back where it was. */
  restoreWatch(w: any, index = 0) { if (!w || store.watchlist.some((x) => x.id === w.id)) return; bg(api.addWatch({ ...w, legalName: w.name })); store.watchlist.splice(Math.max(0, Math.min(index, store.watchlist.length)), 0, w); emit(); },
  // simulate a watchlist check that surfaces a change → notif + task
  checkWatch(id: string) {
    const w = store.watchlist.find((x) => x.id === id); if (!w) return;
    const before = w.authorityStatus; const after = before === 'Active' ? 'Pending' : 'Active';
    w.change = { field: 'Authority status', before, after, at: new Date().toISOString() };
    w.authorityStatus = after; w.lastChecked = new Date().toISOString();
    this._task({ title: `FMCSA change: authority ${before} → ${after} — ${w.name}`, priority: 'high', related: w.name, relatedType: 'carrier', carrier: w.name, tags: ['Compliance'] });
    emit(); return w.change;
  },

  /* ---------------- service: Employment Verification (PEV) ---------------- */
  // multi-result FMCSA search for the "pick the right company" step
  fmcsaSearch(query: string) {
    const q = (query || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    if (!q) return [];
    const src = store.accounts.find((a) => a.type === 'fmcsa')?.dataMode === 'api' ? 'FMCSA API' : 'FMCSA public dataset (demo)';
    return store.fmcsaDb.filter((r) => {
      const n = (s: string) => (s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
      return n(r.dotNumber).includes(q) || n(r.mcNumber).includes(q) || n(r.legalName).includes(q) || n(r.dbaName).includes(q);
    }).slice(0, 6).map((r) => ({ ...r, source: src, fetchedAt: new Date().toISOString() }));
  },
  employmentFor(contactId: string) { return store.employment.filter((e) => e.contactId === contactId); },
  addEmployer(contactId: string, snap: any, details: any) {
    const e = {
      id: uid('emp'), contactId,
      employer: snap ? { legalName: snap.legalName, dotNumber: snap.dotNumber, mcNumber: snap.mcNumber, phone: snap.phone, physicalAddress: snap.physicalAddress, state: snap.state, verifiedFromFmcsa: true, source: snap.source, fetchedAt: snap.fetchedAt }
        : { legalName: details.manualName || 'Unknown employer', dotNumber: details.manualDot || '', mcNumber: details.manualMc || '', phone: details.manualPhone || '', physicalAddress: '', state: '', verifiedFromFmcsa: false },
      position: details.position || '', startDate: details.startDate || '', endDate: details.endDate || '', reason: details.reason || '',
      droveCmv: details.droveCmv !== false, subjectToTesting: details.subjectToTesting !== false,
      verification: { status: 'not_requested', channel: null, to: null, sentAt: null, returnedAt: null, result: null },
    };
    store.employment.push(e); emit(); return e;
  },
  removeEmployer(id: string): number { const i = store.employment.findIndex((e) => e.id === id); store.employment = store.employment.filter((e) => e.id !== id); emit(); return i; },
  /** Undo for removeEmployer. */
  restoreEmployer(e: any, index = 0) { if (!e || store.employment.some((x) => x.id === e.id)) return; store.employment.splice(Math.max(0, Math.min(index, store.employment.length)), 0, e); emit(); },
  // POST employment verification request via email | sms | tenstreet
  sendVerification(entryId: string, channel: 'email' | 'sms' | 'tenstreet', opts: any = {}) {
    const e = store.employment.find((x) => x.id === entryId); if (!e) return;
    const drv = contact(e.contactId);
    e.verification = { status: 'requested', channel, to: opts.to || (channel === 'sms' ? e.employer.phone : channel === 'email' ? opts.to : 'Tenstreet network'), sentAt: new Date().toISOString(), returnedAt: null, result: null };
    // audit message in the driver's communication log
    if (channel !== 'tenstreet') {
      store.messages.push({ id: uid('pev'), contactId: e.contactId, channel, direction: 'outbound', from: channel === 'sms' ? store.rcNumbers.find((n) => n.label === 'Compliance Line')?.phoneNumber : 'compliance@quickhire.com', to: e.verification.to, via: channel === 'sms' ? 'rc2' : 'em3', recruiter: 'Dana Reed', subject: channel === 'email' ? `Employment verification — ${drv?.name}` : undefined, body: opts.body || `Employment verification request for ${drv?.name} sent to ${e.employer.legalName}.`, status: 'sent', time: new Date().toISOString(), read: true, needsReply: false, attachments: e.employer.verifiedFromFmcsa ? [{ name: 'FMCSA-snapshot.pdf', type: 'fileText' }] : [] });
    }
    this._task({ title: `Employment verification — ${e.employer.legalName} (${drv?.name})`, contactId: e.contactId, related: drv?.name, relatedType: 'candidate', tags: ['PEV', 'Compliance'], priority: 'normal' });
    emit(); return e;
  },
  markVerification(entryId: string, status: 'pending' | 'returned' | 'verified' | 'unable') {
    const e = store.employment.find((x) => x.id === entryId); if (!e) return;
    e.verification.status = status; if (status === 'verified' || status === 'returned' || status === 'unable') e.verification.returnedAt = new Date().toISOString();
    emit(); return e;
  },

  // shared task creator → pushes into the Tasks workspace + records an alert
  _task(p: any) {
    const t = addExternalTask({ title: p.title, status: 'todo', priority: p.priority || 'normal', assignee: MY_ID, source: 'automation', related: p.related || (p.contactId ? contact(p.contactId)?.name : null), relatedType: p.relatedType || (p.contactId ? 'candidate' : null), carrier: p.carrier || (p.contactId ? contact(p.contactId)?.carrier : null), tags: p.tags || ['Follow-up'], due: null });
    return t;
  },
};

export const CALL_OUTCOMES = [
  { key: 'connected', label: 'Connected', icon: 'phone', color: '#34C759' },
  { key: 'no_answer', label: 'No answer', icon: 'phoneMissed', color: '#FF9500' },
  { key: 'left_voicemail', label: 'Left voicemail', icon: 'voicemail', color: '#5856D6' },
  { key: 'bad_number', label: 'Bad number', icon: 'ban', color: '#FF3B30' },
  { key: 'follow_up', label: 'Follow-up needed', icon: 'flag', color: '#007AFF' },
];

export const PEV_STATUS: Record<string, { label: string; color: string }> = {
  not_requested: { label: 'Not requested', color: '#8E8E93' },
  requested: { label: 'Request sent', color: '#007AFF' },
  pending: { label: 'Pending', color: '#FF9500' },
  returned: { label: 'Returned', color: '#5856D6' },
  verified: { label: 'Verified', color: '#34C759' },
  unable: { label: 'Unable to verify', color: '#FF3B30' },
};

export const MSG_STATUS: Record<string, { label: string; color: string }> = {
  sent: { label: 'Sent', color: '#6E6E73' },
  delivered: { label: 'Delivered', color: '#34C759' },
  read: { label: 'Read', color: '#34C759' },
  received: { label: 'Received', color: '#6E6E73' },
  failed: { label: 'Failed', color: '#FF3B30' },
  missed: { label: 'Missed', color: '#FF3B30' },
  completed: { label: 'Completed', color: '#6E6E73' },
  note: { label: 'Note', color: '#6E6E73' },
  opt_out: { label: 'Opted out', color: '#FF9500' },
};
