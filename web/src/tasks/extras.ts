/* Task rules that do not depend on the screen: repeating, waiting on another
   task, and time. Pure, so every way of completing a task behaves the same. */
import { addDays, iso, parseISO } from './lib';

export type Unit = 'day' | 'week' | 'month';
export interface Repeat { every: number; unit: Unit; from: 'due' | 'done' }
export interface TimeEntry { id: string; who: string; min: number; at: string }

export function nextDue(rep: Repeat, due: string | null, today = new Date()): string {
  const now = iso(today); const n = Math.max(1, Math.round(rep.every) || 1);
  const step = (from: string, times: number) => {
    const d = parseISO(from)!;
    if (rep.unit === 'day') return iso(addDays(d, n * times)); if (rep.unit === 'week') return iso(addDays(d, 7 * n * times));
    // the 31st becomes the last day of a shorter month, and stays the 31st after it
    const m = new Date(d.getFullYear(), d.getMonth() + n * times, 1); const last = new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate();
    m.setDate(Math.min(d.getDate(), last)); return iso(m);
  };
  if (rep.from === 'done' || !due) return step(now, 1);
  let k = 1; while (step(due, k) <= now && k < 2000) k++; // missed rounds are not piled up
  return step(due, k);
}
const n2 = (x: number, one: string) => (x === 1 ? `every ${one}` : `every ${x} ${one}s`);
export const sayRepeat = (r?: Repeat | null) => (!r ? 'Does not repeat' : `Repeats ${n2(r.every, r.unit)}${r.from === 'done' ? ' after it’s done' : ''}`);

const untouched = (t: any) => t.status === 'todo' && !(t.comments || []).length && !(t.checklist || []).some((c: any) => c.done) && !(t.tracked || []).length;
/** Completing a repeating task adds the next one; reopening it takes that back. The id is
    worked out from the first task, so two people online never create it twice. */
export function withRepeats(list: any[], today = new Date()): any[] {
  let out = list;
  for (const t of list) {
    if (t.status === 'complete' && t.repeat && !t.nextId) {
      const series = t.series || t.id; const round = (t.round || 0) + 1; const id = `${series}_r${round}`;
      const next = { ...t, id, series, round, status: 'todo', due: nextDue(t.repeat, t.due, today), checklist: (t.checklist || []).map((c: any) => ({ ...c, done: false })), subtasks: (t.subtasks || []).map((s: any) => ({ ...s, done: false })),
        comments: [], attachments: [], tracked: [], timer: null, waitsFor: [], nextId: undefined, createdDate: iso(today), activity: [{ id: 'a0', who: 'Repeat', text: 'created this task from the last one', time: iso(today) }] };
      out = out.map((x) => (x.id === t.id ? { ...x, nextId: id } : x)); if (!out.some((x) => x.id === id)) out = [next, ...out];
    } else if (t.status !== 'complete' && t.nextId) {
      const next = out.find((x) => x.id === t.nextId); if (next && !untouched(next)) continue;
      out = out.filter((x) => x.id !== t.nextId).map((x) => (x.id === t.id ? { ...x, nextId: undefined } : x));
    }
  }
  return out;
}

/** Unfinished tasks this one waits for. */
export const blockers = (t: any, all: any[]) => (t.waitsFor || []).map((id: string) => all.find((x) => x.id === id)).filter((x: any) => x && x.status !== 'complete');
/** Tasks that may start now that `t` is done. */
export const freedBy = (t: any, all: any[]) => all.filter((x) => x.status !== 'complete' && (x.waitsFor || []).includes(t.id) && blockers(x, all).every((b: any) => b.id === t.id));
/** Would waiting for `id` make a circle? */
export function circular(task: any, id: string, all: any[], seen = new Set<string>()): boolean {
  if (id === task.id) return true; if (seen.has(id)) return false; seen.add(id);
  return (all.find((x) => x.id === id)?.waitsFor || []).some((x: string) => circular(task, x, all, seen));
}

/** “1h 30m”, “90”, “1.5h” → minutes. */
export function parseTime(s: string): number | null {
  const v = s.trim().toLowerCase(); if (!v) return 0;
  if (/^\d+$/.test(v)) return +v;
  const m = /^(?:(\d+(?:[.,]\d+)?)\s*h(?:ours?|rs?)?)?\s*(?:(\d+)\s*m(?:in(?:utes?)?)?)?$/.exec(v); if (!m || (!m[1] && !m[2])) return null;
  return Math.round(parseFloat((m[1] || '0').replace(',', '.')) * 60) + (+m[2] || 0);
}
export const fmtTime = (min: number) => { const m = Math.max(0, Math.round(min)); const h = Math.floor(m / 60); return h ? `${h}h${m % 60 ? ` ${m % 60}m` : ''}` : `${m}m`; };
export const trackedMin = (t: any) => (t.tracked || []).reduce((s: number, e: TimeEntry) => s + (e.min || 0), 0);

export interface Load { id: string; name: string; open: number; overdue: number; week: number; minutes: number; unsized: number }
/** Open work per person; hours count what is due by the end of the next 7 days or late. */
export function workload(tasks: any[], people: { initials: string; name: string }[], today = new Date()): Load[] {
  const now = iso(today), end = iso(addDays(today, 7));
  return people.map((p) => {
    const mine = tasks.filter((t) => t.assignee === p.initials && t.status !== 'complete'); const soon = mine.filter((t) => t.due && t.due <= end);
    return { id: p.initials, name: p.name, open: mine.length, overdue: mine.filter((t) => t.due && t.due < now).length, week: soon.length, minutes: soon.reduce((s, t) => s + Math.max(0, (t.estimate || 0) - trackedMin(t)), 0), unsized: soon.filter((t) => !t.estimate).length };
  }).sort((a, b) => b.week - a.week || b.open - a.open);
}
export function tasksCsv(tasks: any[], nameOf: (c: string) => string, fields: { id: string; label: string }[]): string[][] {
  return [['Task', 'Status', 'Assignee', 'Priority', 'Due', 'Related to', 'Carrier', 'Tags', 'Estimate (min)', 'Tracked (min)', 'Repeats', ...fields.map((f) => f.label)],
    ...tasks.map((t) => [t.title, t.status, nameOf(t.assignee), t.priority, t.due || '', t.related || '', t.carrier || '', (t.tags || []).join('; '), String(t.estimate || ''), String(trackedMin(t) || ''), t.repeat ? sayRepeat(t.repeat) : '', ...fields.map((f) => String(t.custom?.[f.id] ?? ''))])];
}
