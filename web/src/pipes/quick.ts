/* Which boxes "Quick add" can show besides name and phone. */
import { SOURCES } from '../recruit/store';
import { pipeCfg } from './config';
import type { PipeKey } from './stages';

export interface QuickField { key: string; label: string; type: string; options?: { value: string; label: string }[] }
const CDL = ['Class A', 'Class B', 'Class C', 'No CDL'].map((v) => ({ value: v, label: v }));

export function quickFields(pipe: PipeKey, id: string): QuickField[] {
  const own: QuickField[] = (pipeCfg(id).custom || []).map((c) => ({ key: c.id, label: c.label, type: c.type, options: c.type === 'select' ? (c.options || []).map((o) => ({ value: o, label: o })) : c.type === 'yesno' ? ['Yes', 'No'].map((o) => ({ value: o, label: o })) : undefined }));
  const base: QuickField[] = [{ key: 'email', label: 'Email', type: 'text' }, { key: 'location', label: 'Location', type: 'text' }, { key: 'experienceYears', label: 'Experience, years', type: 'number' }, { key: 'lane', label: 'Lane', type: 'text' }];
  return pipe === 'leads' ? [...base, { key: 'licenseType', label: 'License', type: 'select', options: CDL }, { key: 'source', label: 'Source', type: 'select', options: SOURCES.map((s: any) => ({ value: s.key, label: s.label })) }, ...own] : [...base, ...own];
}
/** Only what was filled in; the team's own fields go under `custom`. */
export function quickValues(fields: QuickField[], v: Record<string, string>): Record<string, any> {
  const out: any = {}; const custom: any = {};
  for (const f of fields) { const x = (v[f.key] || '').trim(); if (!x) continue; if (f.key.startsWith('cf_')) custom[f.key] = x; else out[f.key] = f.type === 'number' ? Number(x) : x; }
  return Object.keys(custom).length ? { ...out, custom } : out;
}
