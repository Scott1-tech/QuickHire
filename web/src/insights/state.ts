/* Issue workflow state — Open → Assigned → In progress → Resolved (auto-verified
   when the rule stops firing) / Ignored (reason required, suppressed until the
   data changes) / "Not a real problem" feedback. Plus goals, source spend, the
   example-history switch and a resolution history log. Local-first
   (localStorage) like the other QuickHire stores; `reconcile` is pure. */
import { disk } from '../shell/disk';
import { MY_NAME } from '../shell/session';
import React from 'react';
import type { Issue, Severity, Category } from './types';
import { THRESHOLDS } from './config';
import { DAY } from './util';

export type Status = 'open' | 'assigned' | 'in_progress' | 'resolved' | 'ignored';
export interface IssueState {
  status: Status; owner: string | null; title: string; severity: Severity; category: Category; ruleId: string; example: boolean;
  firstSeenAt: string; openedAt: string; lastSeenAt: string; updatedAt: string;
  resolvedAt?: string | null; ignoredReason?: string | null; ignoredFingerprint?: string | null; feedback?: 'not_real' | null;
  lastFix?: { label: string; at: string } | null; reopened?: number;
}
export type HistoryEvent = 'opened' | 'assigned' | 'in_progress' | 'resolved' | 'reopened' | 'ignored' | 'not_real' | 'fix' | 'unignored';
export interface HistoryEntry { id: string; at: string; issueId: string; title: string; event: HistoryEvent; by: string; detail?: string; durationMs?: number }
export interface InsightsState {
  issues: Record<string, IssueState>;
  history: HistoryEntry[];
  goals: { monthly: number; perRecruiter: Record<string, number> };
  spend: Record<string, number>;
  settings: { exampleHistory: boolean };
  notified: Record<string, string>; // issueId → openedAt it was notified for
}
export const ACTIVE: Status[] = ['open', 'assigned', 'in_progress'];
const HISTORY_MAX = 500;
const uid = () => 'h' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

export function emptyState(): InsightsState {
  return { issues: {}, history: [], goals: { monthly: THRESHOLDS.goals.defaultMonthlyHires, perRecruiter: {} }, spend: {}, settings: { exampleHistory: true }, notified: {} };
}

/** Merge a fresh evaluation into the workflow state. Pure: returns the next
    state plus the issues that newly opened (for notifications). */
export function reconcile(prev: InsightsState, issues: Issue[], nowIso: string, opts: { exampleHistory: boolean } = { exampleHistory: true }) {
  const s: InsightsState = { ...prev, issues: { ...prev.issues }, history: prev.history.slice() };
  const firing = new Set(issues.map((i) => i.id));
  const opened: Issue[] = [];
  let changed = false;
  const log = (issueId: string, title: string, event: HistoryEvent, by: string, detail?: string, durationMs?: number) => { changed = true; s.history.unshift({ id: uid(), at: nowIso, issueId, title, event, by, detail, durationMs }); };
  for (const i of issues) {
    const cur = s.issues[i.id];
    if (!cur) {
      s.issues[i.id] = { status: 'open', owner: i.ownerId || null, title: i.title, severity: i.severity, category: i.category, ruleId: i.ruleId, example: !!i.example, firstSeenAt: nowIso, openedAt: nowIso, lastSeenAt: nowIso, updatedAt: nowIso };
      log(i.id, i.title, 'opened', 'Insights');
      opened.push(i);
      continue;
    }
    const material = cur.title !== i.title || cur.severity !== i.severity || cur.category !== i.category || cur.example !== !!i.example;
    const next: IssueState = material ? { ...cur, title: i.title, severity: i.severity, category: i.category, example: !!i.example, lastSeenAt: nowIso } : { ...cur };
    if (material) changed = true;
    if (cur.status === 'resolved') {
      Object.assign(next, { status: 'open', openedAt: nowIso, resolvedAt: null, reopened: (cur.reopened || 0) + 1, updatedAt: nowIso });
      log(i.id, i.title, 'reopened', 'Insights', 'The condition came back');
      opened.push(i);
    } else if (cur.status === 'ignored' && cur.ignoredFingerprint && cur.ignoredFingerprint !== i.fingerprint) {
      Object.assign(next, { status: 'open', openedAt: nowIso, ignoredReason: null, ignoredFingerprint: null, feedback: null, updatedAt: nowIso });
      log(i.id, i.title, 'unignored', 'Insights', 'Data changed since it was ignored');
      opened.push(i);
    }
    s.issues[i.id] = material || next.status !== cur.status || next.openedAt !== cur.openedAt ? next : cur;
  }
  for (const [id, st] of Object.entries(s.issues)) {
    if (firing.has(id) || !ACTIVE.includes(st.status)) continue;
    // example-based issues hidden by the example switch are dormant, not resolved
    if (st.example && !opts.exampleHistory) continue;
    const duration = Math.max(0, +new Date(nowIso) - +new Date(st.openedAt));
    s.issues[id] = { ...st, status: 'resolved', resolvedAt: nowIso, updatedAt: nowIso };
    log(id, st.title, 'resolved', 'Auto-verified', 'The rule no longer fires', duration);
  }
  // prune long-resolved entries so state stays small at scale
  const cutoff = +new Date(nowIso) - 60 * DAY;
  for (const [id, st] of Object.entries(s.issues)) if (st.status === 'resolved' && st.resolvedAt && +new Date(st.resolvedAt) < cutoff) { delete s.issues[id]; changed = true; }
  s.history = s.history.slice(0, HISTORY_MAX);
  return { state: changed ? s : prev, opened, changed };
}

/** Manual workflow transitions (resolution is never manual — it is verified). */
export function transition(prev: InsightsState, id: string, change: { to: 'assigned' | 'in_progress' | 'open' | 'ignored' | 'not_real'; owner?: string | null; reason?: string; fingerprint?: string; by?: string; fix?: string }, nowIso: string): InsightsState {
  const cur = prev.issues[id]; if (!cur) return prev;
  const s: InsightsState = { ...prev, issues: { ...prev.issues }, history: prev.history.slice() };
  const by = change.by || MY_NAME;
  const next: IssueState = { ...cur, updatedAt: nowIso };
  const log = (event: HistoryEvent, detail?: string) => s.history.unshift({ id: uid(), at: nowIso, issueId: id, title: cur.title, event, by, detail });
  if (change.to === 'assigned') { next.status = 'assigned'; next.owner = change.owner || null; log('assigned', change.owner ? `Owner: ${change.owner}` : undefined); }
  else if (change.to === 'in_progress') {
    next.status = 'in_progress'; if (change.owner !== undefined) next.owner = change.owner;
    if (change.fix) { next.lastFix = { label: change.fix, at: nowIso }; log('fix', change.fix); } else log('in_progress');
  } else if (change.to === 'open') { next.status = 'open'; next.ignoredReason = null; next.ignoredFingerprint = null; next.feedback = null; log('reopened', 'Reopened manually'); }
  else {
    const reason = (change.reason || '').trim();
    if (change.to === 'ignored' && !reason) return prev; // a reason is required
    next.status = 'ignored'; next.ignoredReason = change.to === 'not_real' ? reason || 'Not a real problem' : reason; next.ignoredFingerprint = change.fingerprint || null;
    next.feedback = change.to === 'not_real' ? 'not_real' : null;
    log(change.to === 'not_real' ? 'not_real' : 'ignored', next.ignoredReason || undefined);
  }
  s.issues[id] = next;
  s.history = s.history.slice(0, HISTORY_MAX);
  return s;
}

export function resolutionStats(s: InsightsState, now: number, days = 7) {
  const since = now - days * DAY;
  const res = s.history.filter((h) => h.event === 'resolved' && +new Date(h.at) >= since);
  const durs = res.map((h) => h.durationMs || 0).filter((x) => x > 0);
  return { count: res.length, avgMs: durs.length ? durs.reduce((a, b) => a + b, 0) / durs.length : null };
}
/** "Not a real problem" feedback per rule — surfaced so thresholds can be tuned. */
export function feedbackByRule(s: InsightsState) {
  const out: Record<string, number> = {};
  for (const st of Object.values(s.issues)) if (st.feedback === 'not_real') out[st.ruleId] = (out[st.ruleId] || 0) + 1;
  return out;
}

/* ───────── store ───────── */
const LS = 'qh_insights_v1';
function load(): InsightsState {
  try {
    const raw = typeof localStorage !== 'undefined' ? disk.getItem(LS) : null;
    if (!raw) return emptyState();
    const v = JSON.parse(raw); const e = emptyState();
    return { issues: v.issues || {}, history: Array.isArray(v.history) ? v.history : [], goals: { ...e.goals, ...(v.goals || {}), perRecruiter: { ...(v.goals?.perRecruiter || {}) } }, spend: v.spend || {}, settings: { ...e.settings, ...(v.settings || {}) }, notified: v.notified || {} };
  } catch { return emptyState(); }
}
export let state: InsightsState = load();
const listeners = new Set<() => void>();
function persist() { try { disk.setItem(LS, JSON.stringify(state)); } catch { /* quota / private mode */ } }
export function setState(next: InsightsState) { if (next === state) return; state = next; persist(); listeners.forEach((l) => l()); }
if (typeof window !== 'undefined') window.addEventListener('storage', (e) => { if (e.key === LS && e.newValue) { state = load(); listeners.forEach((l) => l()); } });
export function subscribe(l: () => void) { listeners.add(l); return () => { listeners.delete(l); }; }
export function useInsightsState() {
  const [, force] = React.useReducer((x) => x + 1, 0);
  React.useEffect(() => subscribe(force), []);
  return state;
}
export const actions = {
  assign(id: string, owner: string | null) { setState(transition(state, id, { to: 'assigned', owner }, new Date().toISOString())); },
  start(id: string) { setState(transition(state, id, { to: 'in_progress' }, new Date().toISOString())); },
  fixed(id: string, label: string) { setState(transition(state, id, { to: 'in_progress', fix: label }, new Date().toISOString())); },
  ignore(id: string, reason: string, fingerprint: string) { setState(transition(state, id, { to: 'ignored', reason, fingerprint }, new Date().toISOString())); },
  notReal(id: string, fingerprint: string, reason = '') { setState(transition(state, id, { to: 'not_real', reason, fingerprint }, new Date().toISOString())); },
  reopen(id: string) { setState(transition(state, id, { to: 'open' }, new Date().toISOString())); },
  setGoal(monthly: number) { setState({ ...state, goals: { ...state.goals, monthly: Math.max(1, Math.min(9999, Math.round(monthly) || 1)) } }); },
  setRecruiterGoal(id: string, n: number | null) { const per = { ...state.goals.perRecruiter }; if (n == null || !isFinite(n) || n <= 0) delete per[id]; else per[id] = Math.round(n); setState({ ...state, goals: { ...state.goals, perRecruiter: per } }); },
  setSpend(source: string, amount: number | null) { const sp = { ...state.spend }; if (amount == null || !isFinite(amount) || amount < 0) delete sp[source]; else sp[source] = Math.round(amount); setState({ ...state, spend: sp }); },
  setExampleHistory(on: boolean) { setState({ ...state, settings: { ...state.settings, exampleHistory: on } }); },
  markNotified(ids: { id: string; openedAt: string }[]) { if (!ids.length) return; const n = { ...state.notified }; ids.forEach((x) => { n[x.id] = x.openedAt; }); setState({ ...state, notified: n }); },
};
