/* Store-bound side of Insights: snapshot the live stores into a Dataset, run
   the rules, reconcile workflow state and raise notifications for critical new
   issues. Also seeds a handful of clearly-flagged example records (once) so the
   Issues center has something to show in a fresh demo workspace. */
import { session } from '../shell/session';
import { store as rStore, svc as rSvc } from '../recruit/store';
import { store as hStore, svc as hSvc } from '../hire/store';
import { store as phoneStore, isRcMode } from '../phone/store';
import { store as esignStore } from '../esign/store';
import { getStore as commsStore } from '../comms/store';
import { svc as shellSvc } from '../shell/store';
import { externalTasks } from '../tasks/bus';
import { SEED_TASKS } from '../tasks/data';
import { LEAD_STAGE } from '../pipes/stages';
import { makeDataset, type RawData } from './dataset';
import { runRules } from './rules';
import { reconcile, setState, state as currentState, actions, type IssueState } from './state';
import type { Dataset, Issue } from './types';
import { DAY, HOUR, MIN } from './util';

export function rawFromStores(): RawData {
  const seen = new Set<string>();
  const tasks = [...externalTasks(), ...SEED_TASKS].filter((t: any) => t && !seen.has(String(t.id)) && seen.add(String(t.id)));
  let phone: Dataset['phone'] = { mode: 'demo', status: 'off' };
  try { phone = isRcMode() ? { mode: 'ringcentral', status: phoneStore.rc.status, error: phoneStore.rc.error } : { mode: 'demo', status: 'off' }; } catch { /* phone unavailable */ }
  return {
    leads: rStore.leads || [], leadStages: rStore.stages || [], drivers: hStore.drivers || [], envelopes: esignStore.envelopes || [],
    tasks, messages: (commsStore().messages || []).slice(), phoneHistory: (phoneStore.history || []).slice(), phone,
  };
}

/* ───────── example records (once, flagged `example: true`) ───────── */
const SEED_KEY = 'qh_insights_seed_v1';
/* Only runs when the user asks for it ("Load example problems"); never on app load. */
export function ensureExampleSeed(force = false) {
  try { if (typeof localStorage === 'undefined' || (!force && localStorage.getItem(SEED_KEY))) return; localStorage.setItem(SEED_KEY, new Date().toISOString()); } catch { return; }
  const now = Date.now(); const iso = (msAgo: number) => new Date(now - msAgo).toISOString();
  const act = (type: string, title: string, msAgo: number, extra: any = {}) => ({ id: 'a_ins_' + Math.random().toString(36).slice(2, 8), type, title, at: iso(msAgo), user: 'Nina Patel', ...extra });
  try {
    // a second Luis Ortega from an ad, owned by another recruiter → duplicate
    if (rStore.leads.some((l: any) => l.phone === '+1 214-555-0162') && !rStore.leads.some((l: any) => l.email === 'luis.o.drives@example.com')) {
      const res: any = rSvc.addLead({ example: true, name: 'Luis Ortega', phone: '+1 (214) 555-0162', email: 'luis.o.drives@example.com', source: 'ad', ownerId: 'DR', lane: 'OTR · Flatbed', location: 'Dallas, TX', interest: 'medium', experienceYears: 9 }, { force: true });
      if (res?.lead) rSvc.update(res.lead.id, { createdAt: iso(3 * HOUR), stageSince: iso(3 * HOUR), activities: [act('lead', 'Lead created', 3 * HOUR, { detail: 'Source: Indeed ad', user: 'System' })], nextAction: { title: 'Call within 5 minutes', assignee: 'DR', due: iso(3 * HOUR - 5 * MIN), priority: 'high', status: 'open' } });
    }
    // a lead with an incomplete phone number, no email and a backward stage move
    if (!rStore.leads.some((l: any) => l.name === 'Jamal Wright')) {
      const res: any = rSvc.addLead({ example: true, name: 'Jamal Wright', phone: '+1 214-555-01', email: '', source: 'referral', ownerId: 'NP', lane: 'Regional · Dry van', location: 'Fort Worth, TX', interest: 'medium', experienceYears: 3, stageName: LEAD_STAGE.ATTEMPTING }, { force: true });
      if (res?.lead) rSvc.update(res.lead.id, {
        createdAt: iso(3 * DAY), stageSince: iso(DAY),
        activities: [
          act('stage', `Moved: ${LEAD_STAGE.CONTACTED} → ${LEAD_STAGE.ATTEMPTING}`, DAY, { detail: 'Number on file did not connect' }),
          act('stage', `Moved: ${LEAD_STAGE.ATTEMPTING} → ${LEAD_STAGE.CONTACTED}`, 2 * DAY),
          act('comm', 'Outbound call — no answer', 3 * DAY - 40 * MIN, { channel: 'call', direction: 'outbound', outcome: 'no answer' }),
          act('lead', 'Lead created', 3 * DAY, { detail: 'Source: Referral — Andre Coleman', user: 'System' }),
        ],
        nextAction: { title: 'Get a working phone number', assignee: 'NP', due: iso(-DAY), priority: 'normal', status: 'open' },
      });
    }
    // compliance + retention signals on example drivers only
    const drv = (id: string) => hStore.drivers.find((d: any) => d.id === id && d.example);
    const exp = (d: any, name: string, days: number) => { const doc = (d?.documents || []).find((x: any) => x.name === name); if (doc) doc.exp = new Date(now + days * DAY).toISOString(); };
    exp(drv('ex_jwilson'), 'Medical Card', 12);
    exp(drv('ex_cmendez'), 'CDL Front', 9);
    const tj = drv('ex_tjackson'); const mvr = (tj?.documents || []).find((x: any) => x.name === 'MVR'); if (mvr) mvr.status = 'missing';
    const mg = drv('ex_mgarcia');
    if (mg && !(mg.activities || []).some((a: any) => /detention pay/.test(a.detail || ''))) mg.activities.unshift(act('note', 'Note', 2 * DAY, { user: 'Dana Reed', detail: 'Said her dispatcher keeps changing loads at the last minute and asked whether detention pay is going up.' }));
    hSvc.touch();
  } catch { /* seeding is best-effort */ }
}

/* ───────── evaluation ───────── */
export interface EvalResult { ds: Dataset; issues: (Issue & { state: IssueState })[]; all: Issue[]; at: number }
let last: EvalResult | null = null;
export const lastEvaluation = () => last;

/** Snapshot → rules → workflow reconcile. With `commit: false` nothing is
    written (safe to call during render); the committed run persists state and
    raises notifications. */
export function evaluate(now = Date.now(), opts: { commit?: boolean } = {}): EvalResult {
  const commit = opts.commit !== false;
  const example = !session && currentState.settings.exampleHistory; // a live workspace never mixes in examples
  const ds = makeDataset(rawFromStores(), { now, exampleHistory: example });
  const all = runRules(ds, undefined, (id, e) => { console.warn('[insights] rule failed', id, e); });
  const { state: next, opened, changed } = reconcile(currentState, all, new Date(now).toISOString(), { exampleHistory: example });
  if (commit && changed) setState(next);
  if (commit) notifyCritical(opened, next);
  last = { ds, all, at: now, issues: join(all, next) };
  return last;
}
export function join(all: Issue[], st: typeof currentState) {
  return all.map((i) => ({ ...i, firstSeenAt: st.issues[i.id]?.firstSeenAt || i.firstSeenAt, state: st.issues[i.id] }));
}

function notifyCritical(opened: Issue[], s: typeof currentState) {
  // Alerts are for real problems only; example issues never raise notifications.
  const fresh = opened.filter((i) => i.severity === 'critical' && !i.example && s.notified[i.id] !== s.issues[i.id]?.openedAt);
  if (!fresh.length) return;
  try {
    fresh.slice(0, 3).forEach((i) => shellSvc.notify('action', `Insights: ${i.title}`, i.evidence[0] || i.impact));
    if (fresh.length > 3) shellSvc.notify('action', `Insights found ${fresh.length - 3} more critical issues`, 'Open Insights to review them.');
  } catch { /* notifications are best-effort */ }
  actions.markNotified(fresh.map((i) => ({ id: i.id, openedAt: s.issues[i.id]?.openedAt || '' })));
}

/* Background monitor: keeps auto-verification + critical alerts running while
   the user is elsewhere in the app. Cheap (a few ms) and paused when hidden. */
let monitor: ReturnType<typeof setInterval> | null = null;
export function startInsightsMonitor(intervalMs = 60_000) {
  if (typeof window === 'undefined' || monitor) return;
  const tick = () => { if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return; try { evaluate(); } catch (e) { console.warn('[insights] evaluation failed', e); } };
  setTimeout(tick, 1500);
  monitor = setInterval(tick, intervalMs);
}
