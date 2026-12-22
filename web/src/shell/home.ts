/* What the home page shows, worked out from the live records. */
import { PipeKey, RECRUITERS } from '../pipes/stages';
import { daysInStage, dueBucket, isOpen, nextStepOf, openStages, ownerOf, recordSla, stageOf, suggestedNextStep, titleOf, PipeDef, pipeOfDriver } from '../pipes/lifecycle';

export interface Row { pipe: PipeKey; r: any; title: string; due: string | null; when: 'overdue' | 'today' }
export interface Stuck { pipe: PipeKey; r: any; days: number; late: boolean; noNext: boolean; stage: string }
type Defs = Record<PipeKey, PipeDef>; type Load = (p: PipeKey) => any[];
const PIPES: PipeKey[] = ['leads', 'hiring', 'active', 'inactive'];

/** Follow-ups planned on people, due today or earlier. */
export function dueSteps(defs: Defs, load: Load, owner: string | null, now = Date.now()): Row[] {
  const out: Row[] = [];
  for (const pipe of PIPES) for (const r of load(pipe)) { if ((owner && ownerOf(pipe, r) !== owner) || !isOpen(defs[pipe], r)) continue; const n = nextStepOf(pipe, r); if (!n?.due) continue; const b = dueBucket(n.due, now); if (b === 'overdue' || b === 'today') out.push({ pipe, r, title: n.title, due: n.due, when: b }); }
  return out.sort((a, b) => +new Date(a.due!) - +new Date(b.due!));
}
/** People nobody has a plan for, or who sat in a stage too long. Those already due today are listed there instead. */
export function stuck(defs: Defs, load: Load, owner: string | null, now = Date.now()): Stuck[] {
  const due = new Set(dueSteps(defs, load, owner, now).map((x) => x.r.id)); const out: Stuck[] = [];
  for (const pipe of ['leads', 'hiring'] as PipeKey[]) for (const r of load(pipe)) { if ((owner && ownerOf(pipe, r) !== owner) || !isOpen(defs[pipe], r) || due.has(r.id)) continue; const noNext = !nextStepOf(pipe, r), late = recordSla(defs[pipe], r, now) === 'over'; if (noNext || late) out.push({ pipe, r, noNext, late, days: daysInStage(pipe, r, now) || 0, stage: stageOf(pipe, r) }); }
  return out.sort((a, b) => Number(b.late) - Number(a.late) || b.days - a.days);
}
export const planFor = (s: Stuck) => suggestedNextStep(s.stage);
/** Conversations where the driver spoke last. */
export function waitingReplies(messages: any[], contacts: any[], owner: string | null): { id: string; name: string; body: string; at: string; kind: string }[] {
  const last = new Map<string, any>(); for (const m of messages) { if (!m.contactId || !['sms', 'email'].includes(m.channel)) continue; const p = last.get(m.contactId); if (!p || +new Date(m.time) >= +new Date(p.time)) last.set(m.contactId, m); }
  return [...last.values()].filter((m) => m.direction === 'inbound' && m.needsReply !== false).map((m) => ({ m, c: contacts.find((c) => c.id === m.contactId) })).filter(({ c }) => c && (!owner || !c.recruiter || c.recruiter === owner))
    .map(({ m, c }) => ({ id: m.contactId, name: c.name, body: m.body || m.subject || '', at: m.time, kind: c.kind })).sort((a, b) => +new Date(a.at) - +new Date(b.at));
}
export interface StageCount { key: string; title: string; color: string; n: number; late: number }
export function stageCounts(def: PipeDef, rows: any[], now = Date.now()): StageCount[] {
  return openStages(def).map((s) => { const list = rows.filter((r) => stageOf(def.key, r) === s.name); return { key: s.name, title: titleOf(s), color: s.color, n: list.length, late: list.filter((r) => recordSla(def, r, now) === 'over').length }; });
}
export interface MemberRow { id: string; name: string; open: number; overdue: number; stuck: number; calls: number; hires: number }
export function teamRows(defs: Defs, load: Load, facts: { calls: any[]; hires: any[] }, now = Date.now()): MemberRow[] {
  const all = dueSteps(defs, load, null, now), slow = stuck(defs, load, null, now); const m0 = new Date(now); m0.setDate(1); m0.setHours(0, 0, 0, 0); const week = now - 7 * 864e5;
  return RECRUITERS.map((u) => ({ id: u.id, name: u.name, open: (['leads', 'hiring'] as PipeKey[]).reduce((n, p) => n + load(p).filter((r) => (p !== 'leads' || !!r.ownerId) && ownerOf(p, r) === u.id && isOpen(defs[p], r)).length, 0),
    overdue: all.filter((x) => x.when === 'overdue' && ownerOf(x.pipe, x.r) === u.id).length, stuck: slow.filter((x) => ownerOf(x.pipe, x.r) === u.id).length, calls: facts.calls.filter((c) => c.recruiterId === u.id && c.at >= week && c.direction === 'outbound').length, hires: facts.hires.filter((h) => h.recruiterId === u.id && h.at >= +m0).length })).sort((a, b) => b.open - a.open);
}
export function activeChange(drivers: any[], now = Date.now()) { const from = now - 30 * 864e5; const list = drivers.filter((d) => !d.archived); return { active: list.filter((d) => pipeOfDriver(d) === 'active').length, joined: list.filter((d) => d.hireDate && +new Date(d.hireDate) >= from && pipeOfDriver(d) !== 'hiring').length, left: list.filter((d) => pipeOfDriver(d) === 'inactive' && d.inactiveSince && +new Date(d.inactiveSince) >= from).length }; }

/* ── which cards show, and in what order (per person) ── */
export interface Layout { order: string[]; hidden: string[] }
export function arrange(saved: Partial<Layout> | undefined, keys: string[]): Layout { const order = (saved?.order || []).filter((k) => keys.includes(k)); keys.forEach((k, i) => { if (!order.includes(k)) order.splice(Math.min(i, order.length), 0, k); }); return { order, hidden: (saved?.hidden || []).filter((k) => keys.includes(k)) }; }
