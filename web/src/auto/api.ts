import React from 'react';
import { api, session } from '../shell/session';
import type { Rule, Run } from './model';

interface Data { rules: Rule[]; runs: Run[]; counts: Record<string, Record<string, number>>; canText: boolean; canEmail: boolean }
let data: Data = { rules: [], runs: [], counts: {}, canText: false, canEmail: false };
let state: 'loading' | 'ready' | 'error' = 'loading';
const listeners = new Set<() => void>(); const emit = () => listeners.forEach((l) => l());

export async function refresh() {
  if (!session) return;
  try { data = await api('GET', '/automations'); state = 'ready'; } catch { if (state === 'loading') state = 'error'; }
  emit();
}
export function useAutomations() {
  const [, force] = React.useReducer((x) => x + 1, 0);
  React.useEffect(() => {
    listeners.add(force); void refresh(); const t = setInterval(() => { if (document.visibilityState === 'visible') void refresh(); }, 15_000);
    return () => { listeners.delete(force); clearInterval(t); };
  }, []);
  return { ...data, state };
}
export const newId = () => 'rule_' + Math.random().toString(36).slice(2, 10);
const timezone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
export async function saveRule(r: Rule) { await api('PUT', `/automations/${r.id}`, { ...r, tz: r.tz || timezone() }); await refresh(); }
export async function removeRule(id: string) { await api('DELETE', `/automations/${id}`); await refresh(); }
export async function retryRun(id: string) { await api('POST', `/automations/runs/${id}/retry`); await refresh(); }
export const preview = (r: Rule): Promise<{ count: number; names: string[] }> => api('POST', '/automations/preview', { ...r, tz: timezone() });
