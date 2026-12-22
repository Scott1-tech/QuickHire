/* Per-user UI preferences (persisted): role-based home and list density, plus
   a tiny `usePersistentState` for remembered tabs/filters. */
import React from 'react';

export type Role = 'recruiter' | 'manager';
export type Density = 'comfortable' | 'compact';
export interface Prefs { role: Role; density: Density; home?: Record<string, { order: string[]; hidden: string[] } | undefined> }

const LS = 'qh_prefs_v1';
const DEFAULTS: Prefs = { role: 'recruiter', density: 'comfortable' };

function load(): Prefs {
  try {
    const raw = JSON.parse(localStorage.getItem(LS) || 'null');
    if (!raw || typeof raw !== 'object') return { ...DEFAULTS };
    return { role: raw.role === 'manager' ? 'manager' : 'recruiter', density: raw.density === 'compact' ? 'compact' : 'comfortable', home: raw.home && typeof raw.home === 'object' ? raw.home : undefined };
  } catch { return { ...DEFAULTS }; }
}

let prefs: Prefs = typeof localStorage !== 'undefined' ? load() : { ...DEFAULTS };
const listeners = new Set<() => void>();

/** Density drives CSS variables used by the dense lists (Tasks, Pipelines list, Drivers). */
export const DENSITY_VARS: Record<Density, Record<string, string>> = {
  comfortable: { '--qh-row-h': '52px', '--qh-row-h-sm': '48px', '--qh-row-py': '12px', '--qh-card-p': '14px', '--qh-gap': '9px' },
  compact: { '--qh-row-h': '40px', '--qh-row-h-sm': '36px', '--qh-row-py': '7px', '--qh-card-p': '9px', '--qh-gap': '6px' },
};
export function applyDensity(d: Density = prefs.density) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.dataset.density = d;
  Object.entries(DENSITY_VARS[d]).forEach(([k, v]) => root.style.setProperty(k, v));
}
applyDensity();

export const getPrefs = () => prefs;
export function setPrefs(patch: Partial<Prefs>) {
  prefs = { ...prefs, ...patch };
  try { localStorage.setItem(LS, JSON.stringify(prefs)); } catch { /* private mode */ }
  if (patch.density) applyDensity(prefs.density);
  listeners.forEach((l) => l());
}
export function subscribePrefs(l: () => void) { listeners.add(l); return () => { listeners.delete(l); }; }

export function usePrefs(): Prefs {
  const [, force] = React.useReducer((x) => x + 1, 0);
  React.useEffect(() => subscribePrefs(force), []);
  return prefs;
}

/** useState that survives reloads (localStorage, JSON). Falls back silently. */
export function usePersistentState<T>(key: string, initial: T, validate?: (v: any) => boolean): [T, React.Dispatch<React.SetStateAction<T>>] {
  const [v, setV] = React.useState<T>(() => {
    try {
      const raw = localStorage.getItem(key);
      if (raw == null) return initial;
      const parsed = JSON.parse(raw);
      if (validate && !validate(parsed)) return initial;
      if (initial && typeof initial === 'object' && !Array.isArray(initial) && parsed && typeof parsed === 'object') return { ...initial, ...parsed };
      return parsed;
    } catch { return initial; }
  });
  React.useEffect(() => { try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* quota */ } }, [key, v]);
  return [v, setV];
}
