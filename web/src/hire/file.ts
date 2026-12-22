/* The driver file: one list out of documents, checks and signatures, so nobody
   has to compare three tabs. Pure, no stores. */
export type ItemState = 'done' | 'waiting' | 'expiring' | 'problem' | 'todo';
export type ItemGroup = 'driver' | 'check' | 'sign' | 'setup';
export interface FileItem {
  key: string; name: string; group: ItemGroup; state: ItemState; note: string; required: boolean;
  doc?: any; step?: any; exp?: string | null; catalog?: string; consent?: string; envelopeId?: string;
}
export const GROUPS: { key: ItemGroup; title: string; hint: string }[] = [
  { key: 'driver', title: 'From the driver', hint: 'Papers the driver sends you' },
  { key: 'sign', title: 'To sign', hint: 'Consents and agreements' },
  { key: 'check', title: 'Checks', hint: 'You order these. Record the result here.' },
  { key: 'setup', title: 'Before the first load', hint: '' },
];
/** What each name is, and which built-in form signs it. */
const SIGN: Record<string, string> = {
  'Clearinghouse Consent': 'clearinghouse_consent', 'Drug Test Consent': 'drug_testing_consent', 'PSP Authorization': 'psp_consent',
  'Offer Letter': 'offer_letter', 'Driver Agreement': 'company_driver_agreement', 'W-9': 'w9',
};
const CONSENTS = ['Clearinghouse Consent', 'Drug Test Consent', 'PSP Authorization'];
export const isConsent = (i: FileItem) => i.group === 'sign' && CONSENTS.includes(i.name);
/** The same requirement kept both as a document and as a step. */
const SAME: Record<string, string> = { MVR: 'MVR Check', 'PSP Report': 'PSP Report', 'Medical Card': 'Medical Card', 'Driver Application': 'Application', 'Offer Letter': 'Offer Letter', 'Driver Agreement': 'Driver Agreement', 'W-9': 'W-9', 'Truck Assignment Form': 'Truck Assignment' };
const CHECKS = ['MVR', 'PSP Report'];
const SETUP = ['Truck Assignment Form'];
const DAY = 864e5;
const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });

export interface SigningDoc { catalogKey?: string; name: string }
export interface SigningEnv { id: string; status: string; documents: SigningDoc[]; sentAt?: string }
const OPEN = ['sent', 'viewed', 'delivered', 'partially_signed', 'correcting'];

function stateOf(doc: any, step: any, now: number): { state: ItemState; note: string } {
  if (step?.status === 'failed') return { state: 'problem', note: 'Did not pass' };
  const left = doc?.exp ? Math.ceil((+new Date(doc.exp) - now) / DAY) : null;
  const done = doc?.status === 'collected' || doc?.status === 'expiring' || step?.status === 'complete';
  if (step?.status === 'expired' || (done && left != null && left < 0)) return { state: 'problem', note: doc?.exp ? `Expired ${day(doc.exp)}` : 'Expired' };
  if (done && left != null && left <= 30) return { state: 'expiring', note: left === 0 ? 'Expires today' : `Expires in ${left} day${left === 1 ? '' : 's'}` };
  if (done) return { state: 'done', note: doc?.exp ? `Good until ${day(doc.exp)}` : doc?.fileName || (doc && !doc.fileId ? 'No file attached' : '') };
  if (doc?.status === 'pending' || ['in_progress', 'waiting_driver', 'waiting_admin'].includes(step?.status)) return { state: 'waiting', note: '' };
  return { state: 'todo', note: '' };
}

export function driverFile(d: any, envs: SigningEnv[] = [], now = Date.now()): FileItem[] {
  const steps: any[] = d.steps || []; const used = new Set<string>();
  const step = (n?: string) => { const s = n ? steps.find((x) => x.name === n) : null; if (s) used.add(s.id); return s; };
  const out: FileItem[] = (d.documents || []).map((doc: any): FileItem => {
    const s = step(SAME[doc.name]);
    const group: ItemGroup = SIGN[doc.name] ? 'sign' : CHECKS.includes(doc.name) ? 'check' : SETUP.includes(doc.name) ? 'setup' : 'driver';
    const item: FileItem = { key: doc.key, name: doc.name, group, required: !!doc.required, doc, step: s, exp: doc.exp, catalog: SIGN[doc.name], consent: ({ MVR: 'mvr_consent', 'PSP Report': 'psp_consent' } as Record<string, string>)[doc.name], ...stateOf(doc, s, now) };
    if (item.catalog === 'company_driver_agreement' && /owner/i.test(d.position || '')) item.catalog = 'owner_operator_agreement';
    if (item.catalog && item.state !== 'done') {
      const env = envs.find((e) => OPEN.includes(e.status) && e.documents.some((x) => x.catalogKey === item.catalog || x.name === doc.name));
      if (env) Object.assign(item, { state: 'waiting', note: env.status === 'viewed' ? 'Opened, not signed yet' : 'Sent, waiting for signature', envelopeId: env.id });
      else if (item.state === 'waiting') Object.assign(item, { state: 'todo', note: '' }); // nothing was really sent
    }
    return item;
  });
  for (const s of steps) if (!used.has(s.id)) out.push({ key: s.id, name: s.name, group: s.group === 'Employment Setup' ? 'setup' : 'check', required: !!s.required, step: s, ...stateOf(null, s, now) });
  return out;
}
export const progress = (items: FileItem[]) => { const r = items.filter((i) => i.required); return { have: r.filter((i) => i.state === 'done' || i.state === 'expiring').length, total: r.length }; };

export interface Next { title: string; body: string; act: 'request' | 'sign' | 'remind' | 'check' | 'move' | 'none'; names: string[]; tone?: 'danger' | 'success'; envelopeId?: string }
const list = (n: string[]) => (n.length > 3 ? `${n.slice(0, 2).join(', ')} and ${n.length - 2} more` : n.length > 1 ? `${n.slice(0, -1).join(', ')} and ${n[n.length - 1]}` : n[0] || '');
/** The one thing to do now. Consents come before checks: the checks need them. */
export function nextFor(d: any, items: FileItem[]): Next {
  const first = String(d.name || 'the driver').split(' ')[0]; const need = items.filter((i) => i.required); const of = (f: (i: FileItem) => boolean) => need.filter(f);
  const bad = of((i) => i.state === 'problem');
  if (bad.length) { const ask = bad.filter((i) => i.group === 'driver'); return ask.length ? { title: `Get a new ${list(ask.map((i) => i.name))}`, body: ask.map((i) => i.note).filter(Boolean)[0] || '', act: 'request', names: ask.map((i) => i.name), tone: 'danger' } : { title: `Look at ${list(bad.map((i) => i.name))}`, body: 'This has to be settled before moving on.', act: 'check', names: bad.map((i) => i.name), tone: 'danger' }; }
  const old = of((i) => i.state === 'expiring' && i.group === 'driver');
  if (old.length) return { title: `Ask for a new ${list(old.map((i) => i.name))}`, body: old[0].note, act: 'request', names: old.map((i) => i.name) };
  const papers = of((i) => i.group === 'driver' && i.state === 'todo');
  if (papers.length) return { title: `Ask ${first} for ${papers.length === 1 ? papers[0].name : `${papers.length} documents`}`, body: papers.length > 1 ? list(papers.map((i) => i.name)) : '', act: 'request', names: papers.map((i) => i.name) };
  const consents = of((i) => isConsent(i) && i.state === 'todo');
  if (consents.length) return { title: 'Send the consents to sign', body: `${list(consents.map((i) => i.name))}. Checks can’t be ordered without them.`, act: 'sign', names: consents.map((i) => i.name) };
  const out = of((i) => !!i.envelopeId);
  if (out.length) return { title: `Waiting for ${first} to sign`, body: list(out.map((i) => i.name)), act: 'remind', names: out.map((i) => i.name), envelopeId: out[0].envelopeId };
  const checks = of((i) => i.group === 'check' && i.state === 'todo');
  if (checks.length) return { title: `Order ${list(checks.map((i) => i.name))}`, body: 'QuickHire doesn’t order this for you. Order it with your provider, then mark it here.', act: 'check', names: checks.map((i) => i.name) };
  const running = of((i) => i.group === 'check' && i.state === 'waiting');
  if (running.length) return { title: `Waiting for ${list(running.map((i) => i.name))}`, body: 'Record the result when it arrives.', act: 'check', names: running.map((i) => i.name) };
  const asked = of((i) => i.group === 'driver' && i.state === 'waiting');
  if (asked.length) return { title: `Waiting for ${first}’s documents`, body: list(asked.map((i) => i.name)), act: 'request', names: asked.map((i) => i.name) };
  const papersToSign = of((i) => i.group === 'sign' && i.state === 'todo');
  if (papersToSign.length) return { title: 'Send the offer papers to sign', body: list(papersToSign.map((i) => i.name)), act: 'sign', names: papersToSign.map((i) => i.name) };
  const rest = of((i) => i.group === 'setup' && i.state !== 'done');
  if (rest.length) return { title: `Finish ${list(rest.map((i) => i.name))}`, body: '', act: 'check', names: rest.map((i) => i.name) };
  return { title: 'The file is complete', body: (d.lifecycle || 'hiring') === 'hiring' ? `${first} is ready for the next stage.` : 'Nothing is missing or expiring.', act: 'move', names: [], tone: 'success' };
}

/** Compare with the carrier's hiring rules. Says "not known" instead of assuming a clean record. */
export function policyCheck(d: any, items: FileItem[], pol: any): { label: string; value: string; ok: boolean | null }[] {
  if (!pol) return [];
  const mvr = items.find((i) => i.name === 'MVR' || i.name === 'MVR Check'); const known = mvr?.state === 'done' || mvr?.state === 'expiring' || (d.mvr?.violations || d.mvr?.accidents || d.mvr?.dui) > 0;
  const max = (label: string, v: number, m: number) => ({ label, value: known ? `${v || 0} (limit ${m})` : 'Not known until the MVR is in', ok: known ? (v || 0) <= m : null });
  const y = d.experienceYears; const has = y != null && y !== '';
  return [{ label: 'Experience', value: has ? `${y} yr${+y === 1 ? '' : 's'} (minimum ${pol.minExperienceYears})` : 'Not filled in', ok: has ? +y >= pol.minExperienceYears : null },
    max('Moving violations', d.mvr?.violations, pol.maxMovingViolations), max('Accidents', d.mvr?.accidents, pol.maxAccidents), max('DUI', d.mvr?.dui, pol.maxDUI)];
}

/** Months of the last three years covered by listed employers (49 CFR 391.23 looks back three). */
export function historyCoverage(employers: any[], now = Date.now()): { months: number; full: boolean } {
  const from = new Date(now); from.setFullYear(from.getFullYear() - 3); let covered = 0; let end = +from;
  const spans = employers.filter((e) => e.startDate).map((e) => [Math.max(+from, +new Date(e.startDate)), Math.min(now, e.endDate ? +new Date(e.endDate) : now)]).filter(([a, b]) => b > a).sort((a, b) => a[0] - b[0]);
  for (const [a, b] of spans) { if (b <= end) continue; covered += b - Math.max(a, end); end = b; }
  return { months: Math.min(36, Math.round(covered / (30.44 * DAY))), full: covered >= now - +from - 35 * DAY };
}
