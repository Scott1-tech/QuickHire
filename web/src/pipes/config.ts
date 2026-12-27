/* What a team can change about its pipelines: stage names, colours, order,
   time limits, extra stages and pipelines, card fields and custom fields.

   A built-in stage keeps its original name as its key, because the lifecycle
   rules and old records refer to it; renaming only sets the title people see.
   Shared with the team through shell/sync (one record per pipeline). */
import { disk } from '../shell/disk';
import React from 'react';

export interface StageCfg { key: string; title?: string; color?: string; maxDays?: number; hidden?: boolean; custom?: boolean; /** nobody enters while required steps are open */ strict?: boolean; /** a lead that arrives here goes on to this lead pipeline */ goesTo?: string }
export interface CustomField { id: string; label: string; type: 'text' | 'number' | 'date' | 'select' | 'yesno'; options?: string[] }
export interface PipeCfg { id: string; label?: string; color?: string; stages?: StageCfg[]; fields?: string[]; /** extra boxes in quick add */ quick?: string[]; custom?: CustomField[]; order?: number }
/** Built-in ids: leads, hiring, active, inactive. Others are extra lead pipelines (`fn_…`). */
export type PipesConfig = Record<string, PipeCfg>;

export const CONFIG_KEY = 'qh_pipe_config_v1';
export const PALETTE = ['#2FC6F6', '#007AFF', '#5856D6', '#AF52DE', '#FF2D55', '#FF6B00', '#FFA900', '#9DCF00', '#34C759', '#0FB5AE', '#A8ADB4', '#5D6B7E'];

const read = (): PipesConfig => { try { const v = JSON.parse(disk.getItem(CONFIG_KEY) || '{}'); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch { return {}; } };
let config: PipesConfig = typeof localStorage === 'undefined' ? {} : read();
const listeners = new Set<() => void>();
const ping = () => listeners.forEach((l) => l());
if (typeof window !== 'undefined') window.addEventListener('storage', (e) => { if (e.key === CONFIG_KEY) { config = read(); ping(); } });

export const getConfig = () => config;
export const pipeCfg = (id: string): PipeCfg => config[id] || { id };
export function setConfig(next: PipesConfig) { config = next; try { disk.setItem(CONFIG_KEY, JSON.stringify(config)); } catch { /* full */ } ping(); }
export function patchPipe(id: string, patch: Partial<PipeCfg>) { setConfig({ ...config, [id]: { ...pipeCfg(id), ...patch } }); }
export function usePipeConfig() {
  const [, force] = React.useReducer((x) => x + 1, 0);
  React.useEffect(() => { listeners.add(force); return () => { listeners.delete(force); }; }, []);
  return config;
}

/* ── extra lead pipelines ── */
export const isFunnel = (id: string) => id.startsWith('fn_');
export const funnels = () => Object.values(config).filter((p) => isFunnel(p.id)).sort((a, b) => (a.order || 0) - (b.order || 0));
const rid = (p: string) => p + Math.random().toString(36).slice(2, 9);
export function addFunnel(label: string, stages: { title: string; color: string }[]): string {
  const id = rid('fn_');
  const used = allKeys();
  const list = stages.map((s) => { const key = freeKey(s.title, used); used.add(key); return { key, title: s.title, color: s.color, maxDays: 3, custom: true }; });
  setConfig({ ...config, [id]: { id, label: label.trim() || 'New pipeline', color: PALETTE[(funnels().length * 3 + 3) % PALETTE.length], stages: list, order: Date.now() } });
  return id;
}
export function removeFunnel(id: string) { const { [id]: _gone, ...rest } = config; void _gone; setConfig(rest); }

/* ── stages ── */
const RESERVED = ['New lead', 'Attempting contact', 'Contacted', 'Qualified', 'Not qualified', 'Moved to Hiring', 'Archived', 'Application', 'Docs & checks', 'Offer & e-sign', 'Orientation', 'Hired', 'Withdrawn / Rejected', 'Start 90-day onboarding', 'First 90 days', 'Active', 'Home time / Leave', 'At risk', 'Quit / Terminated', 'Inactive', 'Re-engaging', 'Re-applied', 'Do not rehire'];
function allKeys() { return new Set([...RESERVED, ...Object.values(config).flatMap((p) => (p.stages || []).map((s) => s.key))]); }
function freeKey(title: string, used: Set<string>) { const t = title.trim() || 'New stage'; let k = t; for (let n = 2; used.has(k); n++) k = `${t} ${n}`; return k; }

/** Custom fields of every pipeline, once each. */
export const allCustomFields = (): CustomField[] => [...new Map(Object.values(config).filter((c) => c?.id !== 'tasks').flatMap((c: any) => c?.custom || []).map((f: CustomField) => [f.id, f])).values()];
export const isCustomStage = (id: string, key: string) => (config[id]?.stages || []).some((s) => s.custom && s.key === key);
export const customLeadStages = () => Object.values(config).filter((p) => p.id === 'leads' || isFunnel(p.id)).flatMap((p) => (p.stages || []).filter((s) => s.custom).map((s) => ({ ...s, funnel: isFunnel(p.id) ? p.id : undefined })));
/** The title people see for a stage key, wherever it is shown. */
export function stageTitle(key: string): string {
  for (const p of Object.values(config)) { const s = (p.stages || []).find((x) => x.key === key); if (s?.title) return s.title; }
  return key;
}

/** The key behind a title written on a timeline. */
export function stageKey(title: string): string { for (const p of Object.values(config)) { const s = (p.stages || []).find((x) => x.title === title); if (s) return s.key; } return title; }

type Shown = { name: string; title?: string; color: string; maxDays: number; hidden?: boolean; custom?: boolean; strict?: boolean; goesTo?: string };
/** The full stage list as saved settings (built-in defaults written out). */
const snapshot = (shown: Shown[]): StageCfg[] => shown.map((s) => ({ key: s.name, title: s.title, color: s.color, maxDays: s.maxDays, ...(s.hidden ? { hidden: true } : {}), ...(s.custom ? { custom: true } : {}), ...(s.strict ? { strict: true } : {}), ...(s.goesTo ? { goesTo: s.goesTo } : {}) }));

export function addStage(id: string, shown: Shown[], after: string | null, title: string, color: string): string {
  const list = snapshot(shown); const key = freeKey(title, allKeys());
  list.splice(after == null ? 0 : list.findIndex((s) => s.key === after) + 1, 0, { key, title: title.trim() || 'New stage', color, maxDays: 3, custom: true });
  patchPipe(id, { stages: list }); return key;
}
export function editStage(id: string, shown: Shown[], key: string, patch: Partial<StageCfg>) { patchPipe(id, { stages: snapshot(shown).map((s) => (s.key === key ? { ...s, ...patch } : s)) }); }
export function reorderStage(id: string, shown: Shown[], key: string, before: string | null) {
  const list = snapshot(shown); const i = list.findIndex((s) => s.key === key); if (i < 0 || key === before) return;
  const [s] = list.splice(i, 1); const j = before == null ? list.length : list.findIndex((x) => x.key === before);
  list.splice(j < 0 ? list.length : j, 0, s); patchPipe(id, { stages: list });
}
/** Custom stages go away; built-in ones are hidden and can be brought back. */
export function dropStage(id: string, shown: Shown[], key: string) { patchPipe(id, { stages: snapshot(shown).flatMap((s) => (s.key !== key ? [s] : s.custom ? [] : [{ ...s, hidden: true }])) }); }

/** Apply saved settings to a pipeline's built-in open stages. */
export function arrangeStages<S extends { name: string; color: string; maxDays: number }>(id: string, defaults: S[], cfg: PipesConfig = config): (S & Shown)[] {
  const saved = cfg[id]?.stages; if (!saved?.length) return defaults;
  const by = new Map(defaults.map((s) => [s.name, s]));
  const out = saved.filter((s) => s.custom || by.has(s.key)).map((s) => {
    const d = by.get(s.key); by.delete(s.key);
    return { ...(d as S), name: s.key, title: s.title || undefined, color: s.color || d?.color || PALETTE[0], maxDays: s.maxDays ?? d?.maxDays ?? 0, hidden: s.hidden, custom: s.custom, strict: s.strict, goesTo: s.goesTo };
  });
  return [...out, ...by.values()];
}

/* ── custom fields ── */
export const saveCustomField = (id: string, f: Omit<CustomField, 'id'> & { id?: string }) => {
  const list = pipeCfg(id).custom || []; const fid = f.id || rid('cf_');
  patchPipe(id, { custom: list.some((x) => x.id === fid) ? list.map((x) => (x.id === fid ? { ...f, id: fid } : x)) : [...list, { ...f, id: fid }] });
  return fid;
};
export const removeCustomField = (id: string, fid: string) => patchPipe(id, { custom: (pipeCfg(id).custom || []).filter((x) => x.id !== fid), fields: pipeCfg(id).fields?.filter((x) => x !== fid) });
