/* Suggested-fix executors. AI suggests, humans approve: `plan()` describes
   exactly what a fix will do (shown in the confirmation dialog) and `run()`
   performs it through the existing stores/services, so every change lands on
   the record timeline, in Tasks, Messages or e-Sign like a manual action. */
import { MY_ID, MY_NAME } from '../shell/session';
import * as S from '../pipes/service';
import { svc as hSvc, store as hStore } from '../hire/store';
import { svc as rSvc, store as rStore } from '../recruit/store';
import { svc as esignSvc } from '../esign/store';
import { svc as commsSvc, getStore as commsStore } from '../comms/store';
import { svc as shellSvc } from '../shell/store';
import { addExternalTask, makeTask } from '../tasks/bus';
import { ACTIVE_STAGE, RECRUITERS, recruiterName, type PipeKey } from '../pipes/stages';
import { pipeOfDriver, HANDOFF_TO_ACTIVE } from '../pipes/lifecycle';
import { THRESHOLDS } from './config';
import { openRecordsOf } from './metrics';
import type { SuggestedFix } from './types';
import { recruiterNameOf } from './util';

export interface Nav { openDriver: (id: string) => void; openLead: (id: string) => void; openSettings: (section: string) => void; go: (page: string) => void }
export interface FixResult { ok: boolean; message: string; changed: number }

const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const tomorrow = () => { const d = new Date(Date.now() + 864e5); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const pipeOf = (kind: string, id: string): PipeKey => { if (kind === 'lead') return 'leads'; const d = hSvc.driver(id); return d ? pipeOfDriver(d) : 'hiring'; };

/** Round-robin by free capacity (open records under the capacity guide). */
export function capacityPlan(leadIds: string[], exclude?: string) {
  const open = openRecordsOf({ leads: rStore.leads, drivers: hStore.drivers, leadStages: rStore.stages });
  const load: Record<string, number> = {}; RECRUITERS.forEach((r) => { load[r.id] = open.filter((o) => o.owner === r.id).length; });
  const pool = RECRUITERS.filter((r) => r.id !== exclude);
  const plan: { id: string; name: string; from: string; to: string }[] = [];
  let i = 0;
  for (const id of leadIds) {
    const l = rSvc.lead(id); if (!l) continue;
    const ranked = pool.filter((r) => r.id !== l.ownerId).sort((a, b) => load[a.id] - load[b.id]);
    if (!ranked.length) continue;
    // rotate through recruiters that still have capacity, lightest first
    const withCap = ranked.filter((r) => load[r.id] < THRESHOLDS.team.capacityMaxOpen);
    const pick = (withCap.length ? withCap : ranked)[i % (withCap.length || ranked.length)]; i++;
    plan.push({ id, name: l.name, from: l.ownerId, to: pick.id });
    load[pick.id]++; load[l.ownerId] = Math.max(0, (load[l.ownerId] || 0) - 1);
  }
  return { plan, load };
}

/** Human-readable preview of what a fix will do. */
export function plan(fix: SuggestedFix): string[] {
  const p = fix.params || {};
  switch (fix.actionKind) {
    case 'createTasks': return (p.tasks || []).map((t: any) => `Task “${t.title}” → ${recruiterNameOf(t.assignee)}${t.due ? `, due ${t.due === today() ? 'today' : t.due}` : ', due tomorrow'}${t.priority === 'high' ? ' · high priority' : ''}`);
    case 'reassign': { const { plan: pl, load } = capacityPlan(p.leadIds || [], p.exclude); return pl.length ? pl.map((x) => `${x.name}: ${recruiterNameOf(x.from)} → ${recruiterNameOf(x.to)} (${load[x.to]} open after this)`) : ['No recruiter has capacity for these leads.']; }
    case 'smsDrafts': return (p.drafts || []).map((d: any) => `Text to ${d.name}`);
    case 'call': return [`Start a call to ${p.name} (${p.phone}) in the phone dock`];
    case 'esignRemind': return (p.envelopeIds || []).map((id: string) => `Reminder for “${esignSvc.envelope(id)?.title || id}”`);
    case 'requestDocs': return (p.requests || []).map((r: any) => `Request ${r.docs.join(', ')} from ${r.name} (logged on the driver timeline + task)`);
    case 'openRecord': return ['Open the record'];
    case 'setNextSteps': return (p.records || []).map((r: any) => `${r.name}: next step “${r.title}”, due tomorrow`);
    case 'notifyOwners': return (p.owners || []).map((o: any) => `Notify ${o.name} and create “Clear ${o.count} overdue follow-up${o.count === 1 ? '' : 's'}” for today`);
    case 'openSettings': return ['Open Settings → phone integration'];
    case 'advance': return (p.records || []).map((r: any) => `${r.name}: ${r.from} → ${r.to}`);
    case 'markAtRisk': return (p.records || []).map((r: any) => `${r.name} → At risk (reason: ${r.reason})`);
    default: return [];
  }
}
/** Fixes that change nothing (navigation / starting a call) skip the confirmation. */
export const needsConfirm = (fix: SuggestedFix) => !['openRecord', 'openSettings', 'call'].includes(fix.actionKind);

export function run(fix: SuggestedFix, nav: Nav, edits: { drafts?: { body: string }[] } = {}): FixResult {
  const p = fix.params || {};
  const ok = (message: string, changed: number): FixResult => ({ ok: changed > 0, message, changed });
  switch (fix.actionKind) {
    case 'createTasks': {
      let n = 0;
      for (const t of p.tasks || []) {
        if (t.kind && t.id && (t.kind === 'lead' ? rSvc.lead(t.id) : hSvc.driver(t.id))) {
          if (S.addTask(pipeOf(t.kind, t.id), t.id, { title: t.title, due: t.due || tomorrow(), priority: t.priority || 'normal', assignee: t.assignee }).ok) n++;
        } else {
          addExternalTask(makeTask({ title: t.title, due: t.due || tomorrow(), priority: t.priority || 'normal', assignee: t.assignee || MY_ID, related: t.name || null, source: 'automation', tags: ['Follow-up'], createdBy: 'Insights' }));
          n++;
        }
      }
      return ok(`${n} task${n === 1 ? '' : 's'} added to Tasks`, n);
    }
    case 'reassign': {
      const { plan: pl } = capacityPlan(p.leadIds || [], p.exclude);
      pl.forEach((x) => S.assign('leads', x.id, x.to));
      return ok(pl.length ? `${pl.length} lead${pl.length === 1 ? '' : 's'} reassigned: ${pl.map((x) => `${x.name.split(' ')[0]} → ${recruiterName(x.to).split(' ')[0]}`).join(', ')}` : 'No recruiter had capacity', pl.length);
    }
    case 'smsDrafts': {
      let sent = 0, blocked = 0;
      (p.drafts || []).forEach((d: any, i: number) => {
        const body = (edits.drafts?.[i]?.body ?? d.body).trim(); if (!body) return;
        const contact = (commsStore().contacts || []).find((c: any) => c.id === d.id);
        if (contact) commsSvc.sendSms(contact.id, contact.rcNumberId || 'rc1', body, { recruiter: MY_NAME });
        const res = S.text(d.kind === 'lead' ? 'leads' : pipeOf('driver', d.id), d.id, body);
        if (res.ok) sent++; else blocked++;
      });
      return ok(`${sent} text${sent === 1 ? '' : 's'} sent and logged${blocked ? ` · ${blocked} skipped (Do-Not-Contact)` : ''}`, sent);
    }
    case 'call': {
      try { window.dispatchEvent(new CustomEvent('qh:call', { detail: { phone: p.phone, name: p.name, recordId: p.id, kind: p.kind } })); } catch { /* non-browser */ }
      return { ok: true, message: `Calling ${p.name}…`, changed: 0 };
    }
    case 'esignRemind': {
      let n = 0; const msgs: string[] = [];
      for (const id of p.envelopeIds || []) { const r = esignSvc.remind(id); if (r.ok) n++; else if (r.message) msgs.push(r.message); }
      return ok(n ? `${n} reminder${n === 1 ? '' : 's'} sent` : msgs[0] || 'No reminders sent', n);
    }
    case 'requestDocs': {
      let n = 0;
      for (const r of p.requests || []) {
        const d = hSvc.driver(r.driverId); if (!d || !r.docs?.length) continue;
        hSvc.requestDocs(d.id, r.docs);
        S.addTask(pipeOfDriver(d), d.id, { title: `Collect ${r.docs.join(', ')} — ${d.name}`, due: tomorrow(), priority: 'high' });
        n++;
      }
      return ok(`Documents requested from ${n} driver${n === 1 ? '' : 's'}`, n);
    }
    case 'openRecord': if (p.kind === 'lead') nav.openLead(p.id); else nav.openDriver(p.id); return { ok: true, message: 'Opened', changed: 0 };
    case 'openSettings': nav.openSettings(p.section || 'ringcentral'); return { ok: true, message: 'Opened settings', changed: 0 };
    case 'setNextSteps': {
      let n = 0; const due = new Date(Date.now() + 864e5).toISOString();
      for (const r of p.records || []) if (S.setNextStep(r.pipe, r.id, r.title, due).ok) n++;
      return ok(`${n} next step${n === 1 ? '' : 's'} set`, n);
    }
    case 'notifyOwners': {
      let n = 0;
      for (const o of p.owners || []) {
        shellSvc.notify('action', `${o.name}: ${o.count} overdue follow-up${o.count === 1 ? '' : 's'}`, (o.items || []).slice(0, 3).join(' · '));
        addExternalTask(makeTask({ title: `Clear ${o.count} overdue follow-up${o.count === 1 ? '' : 's'}`, description: (o.items || []).join('\n'), due: today(), priority: 'high', assignee: o.id, source: 'automation', tags: ['Follow-up'], createdBy: 'Insights' }));
        n++;
      }
      return ok(`${n} owner${n === 1 ? '' : 's'} notified · focus task${n === 1 ? '' : 's'} created`, n);
    }
    case 'advance': {
      let n = 0; const errs: string[] = [];
      for (const r of p.records || []) {
        const res = r.to === HANDOFF_TO_ACTIVE || /Move to Hiring|Moved to Hiring|Re-applied/i.test(r.to) ? S.handoff(r.pipe, r.id) : S.moveRecord(r.pipe, r.id, r.to);
        if (res.ok) n++; else errs.push(res.message);
      }
      return ok(`${n} record${n === 1 ? '' : 's'} moved forward${errs.length ? ` · ${errs[0]}` : ''}`, n);
    }
    case 'markAtRisk': {
      let n = 0;
      for (const r of p.records || []) if (S.moveRecord('active', r.id, ACTIVE_STAGE.AT_RISK, { reason: r.reason, note: 'Flagged from Insights: negative words in recent notes' }).ok) n++;
      return ok(`${n} driver${n === 1 ? '' : 's'} marked at risk`, n);
    }
    default: return { ok: false, message: 'Unknown fix', changed: 0 };
  }
}
