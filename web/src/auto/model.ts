/* What an automation is, and how to say it in words. The server does the work
   (backend/app/automation.py); this only describes and edits the rules. */
export type WhenType = 'enter' | 'created' | 'stuck' | 'quiet' | 'expiring' | 'signed' | 'declined' | 'unsigned';
export interface When { type: WhenType; pipe?: string; stage?: string; days?: number; doc?: string }
export type Action =
  | { do: 'task'; title: string; assignee: string; days: number; priority: 'urgent' | 'high' | 'normal' | 'low' }
  | { do: 'text'; body: string }
  | { do: 'email'; subject: string; body: string }
  | { do: 'assign'; to: string }
  | { do: 'sign'; template: string; templateName: string };
export interface Rule { id: string; name: string; enabled: boolean; when: When; wait: number; existing?: boolean; actions: Action[]; tz?: string; updatedBy?: string }
export interface Run { id: string; ruleId: string; status: 'waiting' | 'working' | 'job' | 'done' | 'skipped' | 'failed'; due: number; updated: number; rule: string; name: string; do: Action['do']; detail?: string; record: string; c: string }

export const WHEN: { value: WhenType; label: string; icon: string }[] = [
  { value: 'enter', label: 'A card reaches a stage', icon: 'arrowRight' }, { value: 'created', label: 'Someone new is added', icon: 'userPlus' },
  { value: 'stuck', label: 'A card stays in a stage too long', icon: 'clock' }, { value: 'quiet', label: 'Nobody has been in touch', icon: 'phone' },
  { value: 'expiring', label: 'A paper is about to expire', icon: 'calendar' }, { value: 'signed', label: 'Documents are signed', icon: 'checkCircle' },
  { value: 'declined', label: 'Signing is declined', icon: 'x' }, { value: 'unsigned', label: 'Documents are not signed in time', icon: 'sign' },
];
export const DO: Record<Action['do'], { label: string; icon: string }> = {
  task: { label: 'Create a task', icon: 'listChecks' }, text: { label: 'Send a text', icon: 'message' }, email: { label: 'Send an email', icon: 'mail' },
  sign: { label: 'Send documents to sign', icon: 'sign' }, assign: { label: 'Give to a recruiter', icon: 'users' },
};
export const onDocument = (t: WhenType) => t === 'signed' || t === 'declined' || t === 'unsigned';
export const timed = (t: WhenType) => t === 'stuck' || t === 'quiet' || t === 'expiring' || t === 'unsigned';
export const reaches = (r: Pick<Rule, 'actions'>) => r.actions.some((a) => a.do === 'text' || a.do === 'email' || a.do === 'sign');

export const newAction = (kind: Action['do']): Action => kind === 'task' ? { do: 'task', title: 'Follow up with {name}', assignee: 'owner', days: 0, priority: 'high' }
  : kind === 'text' ? { do: 'text', body: 'Hi {first}, this is {recruiter} with {company}. ' } : kind === 'email' ? { do: 'email', subject: 'Next step with {company}', body: 'Hi {first},\n\n\n\n{recruiter}\n{company}' }
    : kind === 'assign' ? { do: 'assign', to: 'turn' } : { do: 'sign', template: '', templateName: '' };

const days = (n = 0) => `${n} day${n === 1 ? '' : 's'}`;
export function sayWhen(w: When, name: { pipe: (id: string) => string; stage: (key: string) => string }): string {
  const p = name.pipe(w.pipe || 'leads'), s = w.stage ? name.stage(w.stage) : '';
  switch (w.type) {
    case 'enter': return `When a card reaches ${s} in ${p}`;
    case 'created': return `When someone new is added to ${p}`;
    case 'stuck': return `When a card stays in ${s || 'any stage'} of ${p} for ${days(w.days)}`;
    case 'quiet': return `When nobody in ${p} has been contacted for ${days(w.days)}`;
    case 'expiring': return `${days(w.days)} before ${w.doc || 'a paper'} expires in ${p}`;
    case 'signed': return 'When documents are signed';
    case 'declined': return 'When someone declines to sign';
    default: return `When documents are still unsigned after ${days(w.days)}`;
  }
}
export function sayAction(a: Action, person: (code: string) => string): string {
  switch (a.do) {
    case 'task': return `Create a task “${a.title}” for ${a.assignee === 'owner' ? 'the person’s recruiter' : person(a.assignee)}${a.days ? `, due in ${days(a.days)}` : ', due the same day'}`;
    case 'text': return `Text: ${a.body}`;
    case 'email': return `Email: ${a.subject}`;
    case 'assign': return a.to === 'turn' ? 'Give to the recruiter with the fewest open leads' : `Give to ${person(a.to)}`;
    default: return `Send ${a.templateName || 'documents'} to sign`;
  }
}
export function sayWait(min: number): string { return !min ? '' : min % 1440 === 0 ? `Wait ${days(min / 1440)}, then` : min % 60 === 0 ? `Wait ${min / 60} hour${min === 60 ? '' : 's'}, then` : `Wait ${min} minutes, then`; }

/** Ready-made rules. Nothing is on until someone adds it. */
export const STARTERS: Omit<Rule, 'id' | 'enabled'>[] = [
  { name: 'Share new leads fairly', when: { type: 'created', pipe: 'leads' }, wait: 0, actions: [{ do: 'assign', to: 'turn' }, { do: 'task', title: 'Call {name}, new lead', assignee: 'owner', days: 0, priority: 'urgent' }] },
  { name: 'Lead stuck without contact', when: { type: 'stuck', pipe: 'leads', stage: 'Attempting contact', days: 2 }, wait: 0, existing: true, actions: [{ do: 'task', title: 'Try {name} again, or close the lead', assignee: 'owner', days: 0, priority: 'high' }] },
  { name: 'Ask for papers after applying', when: { type: 'enter', pipe: 'hiring', stage: 'Docs & checks' }, wait: 0, actions: [{ do: 'text', body: 'Hi {first}, this is {recruiter} with {company}. To keep going we need a clear photo of your CDL and medical card. You can reply to this text with them.' }, { do: 'task', title: 'Check papers for {name}', assignee: 'owner', days: 2, priority: 'high' }] },
  { name: 'Send the offer to sign', when: { type: 'enter', pipe: 'hiring', stage: 'Offer & e-sign' }, wait: 0, actions: [{ do: 'sign', template: '', templateName: '' }] },
  { name: 'Unsigned after 2 days', when: { type: 'unsigned', days: 2 }, wait: 0, existing: true, actions: [{ do: 'task', title: 'Call {name} about the unsigned documents', assignee: 'owner', days: 0, priority: 'high' }] },
  { name: 'Signing was declined', when: { type: 'declined' }, wait: 0, actions: [{ do: 'task', title: 'Find out why {name} declined to sign', assignee: 'owner', days: 0, priority: 'urgent' }] },
  { name: 'CDL expires in 30 days', when: { type: 'expiring', pipe: 'active', doc: 'CDL', days: 30 }, wait: 0, existing: true, actions: [{ do: 'task', title: 'Get the renewed CDL from {name}', assignee: 'owner', days: 7, priority: 'high' }] },
  { name: 'Medical card expires in 30 days', when: { type: 'expiring', pipe: 'active', doc: 'Medical Card', days: 30 }, wait: 0, existing: true, actions: [{ do: 'task', title: 'Get the new medical card from {name}', assignee: 'owner', days: 7, priority: 'high' }] },
  { name: 'Driver at risk of leaving', when: { type: 'enter', pipe: 'active', stage: 'At risk' }, wait: 0, actions: [{ do: 'task', title: 'Retention call with {name}', assignee: 'owner', days: 0, priority: 'urgent' }] },
];
