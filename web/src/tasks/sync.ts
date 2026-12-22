/* Tasks ↔ records sync. Completing (or reopening) a task in the Tasks
   workspace logs it on the linked driver/lead timeline, ticks the record's own
   copy of the task, and clears the record's "next step" when the task was that
   next step. Uses the stores' existing activity APIs. */
import { store as hStore, svc as hSvc } from '../hire/store';
import { store as rStore, svc as rSvc } from '../recruit/store';

export type LinkedRecord = { kind: 'lead' | 'driver'; id: string; name: string };

const norm = (s: any) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
const NOT_PEOPLE = new Set(['carrier', 'truck', 'document']);

/** The driver/lead a task belongs to: by the record's own task list first, then by name. */
export function findLinkedRecord(task: any): LinkedRecord | null {
  if (!task) return null;
  if (task.recordKind && task.recordId) {
    const r = task.recordKind === 'lead' ? rSvc.lead(task.recordId) : hSvc.driver(task.recordId);
    if (r) return { kind: task.recordKind, id: r.id, name: r.name };
  }
  const d = (hStore.drivers || []).find((x: any) => (x.tasks || []).some((t: any) => t.id === task.id));
  if (d) return { kind: 'driver', id: d.id, name: d.name };
  const l = (rStore.leads || []).find((x: any) => (x.tasks || []).some((t: any) => t.id === task.id));
  if (l) return { kind: 'lead', id: l.id, name: l.name };
  if (!task.related || NOT_PEOPLE.has(task.relatedType)) return null;
  const name = norm(task.related);
  const dn = (hStore.drivers || []).find((x: any) => !x.archived && norm(x.name) === name);
  if (dn) return { kind: 'driver', id: dn.id, name: dn.name };
  const ln = (rStore.leads || []).find((x: any) => !x.archived && !x.convertedTo && norm(x.name) === name);
  if (ln) return { kind: 'lead', id: ln.id, name: ln.name };
  return null;
}

/** Mirror a task's completion onto its record. Returns the record it touched. */
export function syncTaskCompletion(task: any, done: boolean): LinkedRecord | null {
  const rec = findLinkedRecord(task);
  if (!rec) return null;
  const title = String(task.title || 'Task');
  const r: any = rec.kind === 'driver' ? hSvc.driver(rec.id) : rSvc.lead(rec.id);
  if (!r) return null;
  const own = (r.tasks || []).find((t: any) => t.id === task.id);
  if (own) own.status = done ? 'done' : 'open';
  const key = rec.kind === 'driver' ? 'nextStep' : 'nextAction';
  const ns = r[key];
  let cleared = false;
  if (ns && ns.title) {
    if (done && ns.status !== 'done' && (norm(ns.title) === norm(title) || ns.taskId === task.id)) { r[key] = { ...ns, status: 'done', clearedByTask: task.id }; cleared = true; }
    else if (!done && ns.status === 'done' && ns.clearedByTask === task.id) { r[key] = { ...ns, status: 'open', clearedByTask: undefined }; }
  }
  const detail = done ? (cleared ? 'Completed in Tasks · next step cleared' : 'Completed in Tasks') : 'Reopened in Tasks';
  if (rec.kind === 'driver') hSvc.log(rec.id, 'task', `${done ? 'Completed' : 'Reopened'}: ${title}`, detail);
  else rSvc.logEvent(rec.id, 'task', `${done ? 'Completed' : 'Reopened'}: ${title}`, detail);
  return rec;
}
