/* "Get started" checklist — detection (pure, unit-tested) + persisted state.

   Each step auto-checks from the stores; nothing is ticked by hand. A step
   counts only for work done since the checklist started (seed/example data
   never counts). Once detected, a step stays done (sticky), so an undo or a
   trimmed activity log never un-ticks it. */
import React from 'react';

export type StepKey = 'ringcentral' | 'lead' | 'hiring' | 'envelope' | 'task' | 'invite';
export interface StepDef { key: StepKey; title: string; desc: string; cta: string; icon: string }

export const STEPS: StepDef[] = [
  { key: 'ringcentral', title: 'Connect RingCentral', desc: 'Call and text drivers right from QuickHire.', cta: 'Connect', icon: 'phone' },
  { key: 'lead', title: 'Add your first lead', desc: 'Capture a driver who’s interested in driving for you.', cta: 'New lead', icon: 'userPlus' },
  { key: 'hiring', title: 'Move a lead to Hiring', desc: 'Hand a qualified lead to the hiring pipeline.', cta: 'Open Leads', icon: 'arrowRight' },
  { key: 'envelope', title: 'Send your first envelope', desc: 'Send an offer or onboarding packet for e-signature.', cta: 'Send envelope', icon: 'sign' },
  { key: 'task', title: 'Create a task', desc: 'Plan a follow-up so nothing slips.', cta: 'New task', icon: 'listChecks' },
  { key: 'invite', title: 'Invite a teammate', desc: 'Bring a recruiter or manager into your workspace.', cta: 'Invite', icon: 'users' },
];

export interface Snapshot {
  startedAt: number;
  rcConnected: boolean;
  leads: any[];
  envelopes: any[];
  activities: any[];
  records: any[];
}

/** Which steps the stores show as done (ignores anything older than startedAt). */
export function detectSteps(s: Snapshot): Record<StepKey, boolean> {
  const since = (iso: any) => !!iso && Number.isFinite(+new Date(iso)) && +new Date(iso) >= s.startedAt;
  const acts = s.activities || [];
  return {
    ringcentral: !!s.rcConnected,
    lead: (s.leads || []).some((l) => !l.example && since(l.createdAt)) || acts.some((a) => a.type === 'lead' && /lead created/i.test(a.title || '') && since(a.at)),
    hiring: (s.leads || []).some((l) => since(l.convertedAt)),
    envelope: (s.envelopes || []).some((e) => !e.selfSign && !e.deletedAt && since(e.sentAt)),
    task: acts.some((a) => a.type === 'task' && /(^Task created|: Task: )/.test(a.title || '') && since(a.at)),
    invite: (s.records || []).some((r) => r.type === 'invite'),
  };
}

export interface OnboardingState { startedAt: number; done: Partial<Record<StepKey, string>>; dismissed: boolean }

const LS = 'qh_onboarding_v1';
function load(): OnboardingState {
  try {
    const raw = JSON.parse(localStorage.getItem(LS) || 'null');
    if (raw && typeof raw.startedAt === 'number') return { startedAt: raw.startedAt, done: raw.done || {}, dismissed: !!raw.dismissed };
  } catch { /* fresh */ }
  const fresh = { startedAt: Date.now(), done: {}, dismissed: false };
  try { localStorage.setItem(LS, JSON.stringify(fresh)); } catch { /* private mode */ }
  return fresh;
}

let state: OnboardingState = typeof localStorage !== 'undefined' ? load() : { startedAt: Date.now(), done: {}, dismissed: false };
const listeners = new Set<() => void>();
function save() { try { localStorage.setItem(LS, JSON.stringify(state)); } catch { /* quota */ } listeners.forEach((l) => l()); }

export const onboardingState = () => state;

/** Merge freshly detected steps into the sticky state. Returns the merged done map. */
export function mergeDetected(detected: Record<StepKey, boolean>, now = new Date().toISOString()): OnboardingState {
  let changed = false;
  const done = { ...state.done };
  (Object.keys(detected) as StepKey[]).forEach((k) => { if (detected[k] && !done[k]) { done[k] = now; changed = true; } });
  if (changed) { state = { ...state, done }; save(); }
  return state;
}

export function setDismissed(dismissed: boolean) { state = { ...state, dismissed }; save(); }
export function resetOnboarding() { state = { startedAt: Date.now(), done: {}, dismissed: false }; save(); }
/** Restore a previous state (Undo for reset). */
export function restoreOnboarding(prev: OnboardingState) { state = { ...prev, done: { ...prev.done } }; save(); }
export function subscribeOnboarding(l: () => void) { listeners.add(l); return () => { listeners.delete(l); }; }

export function progressOf(done: Partial<Record<StepKey, string>>) {
  const n = STEPS.filter((s) => !!done[s.key]).length;
  return { done: n, total: STEPS.length, complete: n === STEPS.length };
}

export function useOnboardingState(): OnboardingState {
  const [, force] = React.useReducer((x) => x + 1, 0);
  React.useEffect(() => subscribeOnboarding(force), []);
  return state;
}

/** Test helper. */
export function __setOnboardingForTests(s: OnboardingState) { state = s; }
