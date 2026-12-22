/* Pure normalisation: raw store records → Facts. Every call/SMS is counted
   once even though the phone, the record timelines and the Messages workspace
   each log their own copy of it. */
import { rateLead } from '../recruit/quality';
import { MY_ID, MY_NAME } from '../shell/session';
import { speedToLeadMin, leadReached, isConverted, pipeOfDriver, daysBetween } from '../pipes/lifecycle';
import { LEAD_STAGE, HIRING_STAGE, recruiterId as recruiterIdFromName } from '../pipes/stages';
import type { CallFact, CallOutcome, Facts, HireFact, LeadFact, NoteFact, OfferFact, SmsFact, TaskFact } from './types';
import { DAY, HOUR, groupBy, recruiterIdOf, stateOf, ts } from './util';

/** Carrier display key: "DT NATIONAL TRANSPORTATION LLC" and "DT NATIONAL" are one carrier. */
export function carrierKey(name: string | null | undefined): string {
  const n = String(name || '').toUpperCase().replace(/\s+/g, ' ').trim();
  if (!n) return 'Unknown';
  if (n.startsWith('DT NATIONAL')) return 'DT NATIONAL';
  if (n.startsWith('GRAND ONE')) return 'GRAND ONE LLC';
  return n;
}
const positionOf = (r: any) => r?.position || (/owner/i.test(r?.lane || '') ? 'Owner Operator' : 'Company Driver');
const ownerOfDriver = (d: any) => recruiterIdFromName(d?.ownerName || MY_NAME);

/* ───────── leads ───────── */
export function leadFacts(leads: any[]): LeadFact[] {
  return leads.filter((l) => l && !l.archived && isFinite(ts(l.createdAt))).map((l) => ({
    id: l.id, name: l.name, createdAt: ts(l.createdAt), source: l.source || 'other', ownerId: l.ownerId ?? MY_ID,
    state: stateOf(l.location), carrier: carrierKey(l.carrier), position: positionOf(l),
    firstContactMin: speedToLeadMin(l), reached: leadReached(l),
    qualified: l.stageName === LEAD_STAGE.QUALIFIED || isConverted(l), converted: isConverted(l), convertedAt: isConverted(l) && isFinite(ts(l.convertedAt)) ? ts(l.convertedAt) : null,
    lost: l.stageName === LEAD_STAGE.NOT_QUALIFIED, quality: rateLead(l).label, example: false,
  }));
}

/* ───────── hires + offers ───────── */
export function hireFacts(drivers: any[], leads: any[]): HireFact[] {
  const leadById = new Map(leads.map((l) => [l.id, l]));
  const out: HireFact[] = [];
  for (const d of drivers) {
    if (!d || d.archived) continue;
    const base = {
      name: d.name, recruiterId: ownerOfDriver(d), source: d.source || leadById.get(d.leadId)?.source || 'unknown',
      carrier: carrierKey(d.carrier), position: positionOf(d), state: d.cdlState || stateOf(d.location, d.cdl), example: false, recordId: d.id,
    };
    const seen = new Set<string>();
    for (const t of d.tenures || []) {
      const at = ts(t.hireDate); if (!isFinite(at) || seen.has(t.hireDate)) continue;
      seen.add(t.hireDate);
      out.push({ ...base, id: `${d.id}:${t.hireDate}`, at, daysToHire: null });
    }
    const at = ts(d.hireDate);
    if (isFinite(at) && pipeOfDriver(d) !== 'hiring' && !seen.has(d.hireDate)) {
      const applied = ts(d.appliedAt);
      out.push({ ...base, id: `${d.id}:${d.hireDate}`, at, daysToHire: isFinite(applied) && applied <= at ? daysBetween(applied, at) : null });
    }
  }
  return out;
}

export function offerFacts(drivers: any[], envelopes: any[]): OfferFact[] {
  const byId = new Map(drivers.map((d) => [d.id, d]));
  const out: OfferFact[] = [];
  for (const e of envelopes || []) {
    if (!e || e.deletedAt || !/offer/i.test(e.title || '')) continue;
    const d = byId.get(e.driverId) || drivers.find((x) => x.name === e.driverName);
    const rid = d ? ownerOfDriver(d) : MY_ID;
    if (e.status === 'completed') out.push({ id: e.id, at: ts(e.completedAt || e.updatedAt), recruiterId: rid, accepted: true, example: false });
    else if (e.status === 'declined') out.push({ id: e.id, at: ts(e.declinedAt || e.updatedAt), recruiterId: rid, accepted: false, example: false });
  }
  for (const d of drivers) {
    if (!d || d.archived || d.stage !== HIRING_STAGE.LOST || d.lostFrom !== HIRING_STAGE.OFFER) continue;
    out.push({ id: `${d.id}:lost`, at: ts(d.stageSince), recruiterId: ownerOfDriver(d), accepted: false, example: false });
  }
  return out.filter((o) => isFinite(o.at));
}

/* ───────── calls ───────── */
export function outcomeOf(text: string | null | undefined): CallOutcome {
  const t = String(text || '').toLowerCase();
  if (/missed|declined/.test(t)) return 'missed';
  if (/voicemail|left_voicemail/.test(t)) return 'voicemail';
  if (/no.?answer|no_answer/.test(t)) return 'no_answer';
  if (/wrong|bad.?number/.test(t)) return 'wrong_number';
  if (/not.?interested/.test(t)) return 'not_interested';
  if (/connect|completed|check-in|retention/.test(t)) return 'connected';
  return 'other';
}
const AUTO_NOTE = /^(inbound from|started from pipelines|two-way contact confirmed|driver check-in call)/i;
const isRealNote = (s: string | null | undefined) => !!String(s || '').trim() && !AUTO_NOTE.test(String(s).trim());

interface RecordAttrs { source: string; carrier: string; position: string; state: string; name: string; phone: string; ownerId: string }
function attrsMaps(leads: any[], drivers: any[]) {
  const m = new Map<string, RecordAttrs>();
  for (const l of leads) m.set(l.id, { source: l.source || 'other', carrier: carrierKey(l.carrier), position: positionOf(l), state: stateOf(l.location), name: l.name, phone: l.phone || '', ownerId: l.ownerId ?? MY_ID });
  for (const d of drivers) m.set(d.id, { source: d.source || 'unknown', carrier: carrierKey(d.carrier), position: positionOf(d), state: d.cdlState || stateOf(d.location), name: d.name, phone: d.phone || '', ownerId: ownerOfDriver(d) });
  return m;
}

/** One list of calls from the phone history, lead/driver timelines and the
    Messages workspace. A timeline entry or message that mirrors a phone call
    (same record, logged within 12h after the call started) is skipped. */
export function callFacts(p: { phoneHistory: any[]; leads: any[]; drivers: any[]; messages: any[] }): CallFact[] {
  const attrs = attrsMaps(p.leads, p.drivers);
  const out: CallFact[] = [];
  const blank = { source: 'unknown', carrier: 'Unknown', position: 'Company Driver', state: 'Unknown' };
  const at = (id: string | null) => (id && attrs.get(id)) || null;
  // phone calls (canonical when present); unwrapped calls are counted once saved
  const phone: CallFact[] = [];
  for (const c of p.phoneHistory || []) {
    if (!c || c.discarded) continue;
    if (c.state !== 'missed' && !(c.state === 'ended' && c.wrapped)) continue;
    const a = at(c.recordId);
    const outcome: CallOutcome = c.state === 'missed' ? 'missed' : c.outcome === 'left_voicemail' ? 'voicemail' : (c.outcome || 'other');
    phone.push({ id: c.id, at: ts(c.startedAt), direction: c.direction === 'inbound' ? 'inbound' : 'outbound', recruiterId: MY_ID, outcome, talkSec: +c.duration || 0, noted: isRealNote(c.notes), notes: c.notes || '', recordKind: c.recordKind || null, recordId: c.recordId || null, name: c.name || a?.name || '', number: c.number || '', ...(a ? { source: a.source, carrier: a.carrier, position: a.position, state: a.state } : blank), origin: 'phone', example: false });
  }
  out.push(...phone);
  // index phone calls by record so matching stays O(n) on large timelines
  const used = new Set<string>();
  const byRecord = groupBy(phone.filter((c) => c.recordId), (c) => c.recordId as string);
  const mirrorOf = (recordId: string | null, t: number) => {
    if (!recordId) return false;
    const hit = (byRecord.get(recordId) || []).find((c) => !used.has(c.id) && t >= c.at - 60e3 && t <= c.at + 12 * HOUR);
    if (hit) { used.add(hit.id); return true; }
    return false;
  };
  for (const l of p.leads) {
    for (const a of l.activities || []) {
      if (a.type !== 'comm' || a.channel !== 'call') continue;
      if (/dialed/i.test(a.outcome || '') || /started from pipelines/i.test(a.detail || '')) continue;
      const t = ts(a.at); if (!isFinite(t)) continue;
      if (mirrorOf(l.id, t)) continue;
      const inbound = a.direction === 'inbound';
      const rid = recruiterIdOf(a.user) || (inbound ? l.ownerId ?? MY_ID : '');
      const r = attrs.get(l.id)!;
      out.push({ id: `${l.id}:${a.id}`, at: t, direction: inbound ? 'inbound' : 'outbound', recruiterId: rid, outcome: outcomeOf(a.outcome || a.title), talkSec: +a.duration || 0, noted: isRealNote(a.detail), notes: a.detail || '', recordKind: 'lead', recordId: l.id, name: l.name, number: l.phone || '', source: r.source, carrier: r.carrier, position: r.position, state: r.state, origin: 'lead', example: false });
    }
  }
  for (const d of p.drivers) {
    for (const a of d.activities || []) {
      if (a.type !== 'call' || /^call started/i.test(a.title || '')) continue;
      const t = ts(a.at); if (!isFinite(t)) continue;
      if (mirrorOf(d.id, t)) continue;
      const inbound = /inbound|missed|declined/i.test(a.title || '');
      const r = attrs.get(d.id)!;
      out.push({ id: `${d.id}:${a.id}`, at: t, direction: inbound ? 'inbound' : 'outbound', recruiterId: recruiterIdOf(a.user) || r.ownerId, outcome: outcomeOf(a.title), talkSec: 0, noted: isRealNote(a.detail), notes: a.detail || '', recordKind: 'driver', recordId: d.id, name: d.name, number: d.phone || '', source: r.source, carrier: r.carrier, position: r.position, state: r.state, origin: 'driver', example: false });
    }
  }
  for (const m of p.messages || []) {
    if (m.channel !== 'call' && m.channel !== 'voicemail') continue;
    const t = ts(m.time); if (!isFinite(t)) continue;
    if (mirrorOf(m.contactId, t)) continue;
    const r = attrs.get(m.contactId);
    const outcome: CallOutcome = m.channel === 'voicemail' ? 'voicemail' : m.status === 'missed' ? 'missed' : outcomeOf(m.callOutcome);
    out.push({ id: `msg:${m.id}`, at: t, direction: m.direction === 'inbound' ? 'inbound' : 'outbound', recruiterId: recruiterIdOf(m.recruiter) || r?.ownerId || MY_ID, outcome, talkSec: +m.durationSec || 0, noted: m.channel === 'call' && outcome === 'connected' ? isRealNote(m.body) && !/^call$/i.test(m.body) : false, notes: m.body || '', recordKind: r ? (p.drivers.some((d) => d.id === m.contactId) ? 'driver' : 'lead') : null, recordId: r ? m.contactId : null, name: r?.name || '', number: m.direction === 'inbound' ? m.from : m.to, ...(r ? { source: r.source, carrier: r.carrier, position: r.position, state: r.state } : blank), origin: 'comms', example: false });
  }
  return out.sort((a, b) => a.at - b.at);
}

/* ───────── SMS ───────── */
export function smsFacts(p: { leads: any[]; drivers: any[]; messages: any[] }, replyWindowHours = 24): SmsFact[] {
  const out: SmsFact[] = [];
  for (const l of p.leads) for (const a of l.activities || []) {
    if (a.channel !== 'sms' || (a.type !== 'comm' && a.type !== 'anna')) continue;
    const t = ts(a.at); if (!isFinite(t)) continue;
    const inbound = a.direction === 'inbound';
    out.push({ id: `${l.id}:${a.id}`, at: t, direction: inbound ? 'inbound' : 'outbound', recruiterId: inbound ? l.ownerId ?? MY_ID : recruiterIdOf(a.user), recordId: l.id, name: l.name, failed: /fail/i.test(a.outcome || ''), replied: false, example: false });
  }
  for (const d of p.drivers) for (const a of d.activities || []) {
    if (a.type !== 'text') continue;
    const t = ts(a.at); if (!isFinite(t)) continue;
    out.push({ id: `${d.id}:${a.id}`, at: t, direction: 'outbound', recruiterId: recruiterIdOf(a.user) || ownerOfDriver(d), recordId: d.id, name: d.name, failed: false, replied: false, example: false });
  }
  for (const m of p.messages || []) {
    if (m.channel !== 'sms') continue;
    const t = ts(m.time); if (!isFinite(t)) continue;
    out.push({ id: `msg:${m.id}`, at: t, direction: m.direction === 'inbound' ? 'inbound' : 'outbound', recruiterId: recruiterIdOf(m.recruiter) || MY_ID, recordId: m.contactId || null, name: '', failed: m.status === 'failed', replied: false, example: false });
  }
  out.sort((a, b) => a.at - b.at);
  const win = replyWindowHours * HOUR;
  const inbound = groupBy(out.filter((x) => x.direction === 'inbound' && x.recordId), (x) => x.recordId as string);
  for (const s of out) {
    if (s.direction !== 'outbound' || !s.recordId) continue;
    s.replied = (inbound.get(s.recordId) || []).some((x) => x.at > s.at && x.at - s.at <= win);
  }
  return out;
}

/* ───────── notes + tasks ───────── */
export function noteFacts(p: { leads: any[]; drivers: any[]; messages: any[] }): NoteFact[] {
  const out: NoteFact[] = [];
  for (const l of p.leads) for (const a of l.activities || []) if (a.type === 'note' && isRealNote(a.detail)) out.push({ id: `${l.id}:${a.id}`, at: ts(a.at), recruiterId: recruiterIdOf(a.user) || (l.ownerId ?? MY_ID), recordId: l.id, text: a.detail, example: false });
  for (const d of p.drivers) for (const a of d.activities || []) if (a.type === 'note' && isRealNote(a.detail)) out.push({ id: `${d.id}:${a.id}`, at: ts(a.at), recruiterId: recruiterIdOf(a.user) || ownerOfDriver(d), recordId: d.id, text: a.detail, example: false });
  for (const m of p.messages || []) if (m.channel === 'internal_note' && isRealNote(m.body)) out.push({ id: `msg:${m.id}`, at: ts(m.time), recruiterId: recruiterIdOf(m.recruiter) || MY_ID, recordId: m.contactId || null, text: m.body, example: false });
  return out.filter((n) => isFinite(n.at));
}

export function taskFacts(tasks: any[]): TaskFact[] {
  return (tasks || []).filter(Boolean).map((t) => ({ id: String(t.id), title: t.title || '', assignee: t.assignee || '', due: t.due || null, status: t.status || 'todo', related: t.related || null, tags: t.tags || [], doneAt: null, example: false }));
}

export const isTaskDone = (t: { status: string }) => t.status === 'complete' || t.status === 'done';
/** Task overdue: due date (YYYY-MM-DD, local) before today and not done. */
export function taskOverdueDays(t: { due: string | null; status: string }, now: number): number {
  if (!t.due || isTaskDone(t)) return 0;
  const due = +new Date(String(t.due).length <= 10 ? t.due + 'T00:00:00' : t.due);
  const today = new Date(now); today.setHours(0, 0, 0, 0);
  const d = Math.floor((+today - due) / DAY);
  return d > 0 ? d : 0;
}

export function buildFacts(raw: { leads: any[]; drivers: any[]; envelopes: any[]; tasks: any[]; messages: any[]; phoneHistory: any[] }, replyWindowHours = 24): Facts {
  return {
    leads: leadFacts(raw.leads),
    hires: hireFacts(raw.drivers, raw.leads),
    offers: offerFacts(raw.drivers, raw.envelopes),
    calls: callFacts(raw),
    sms: smsFacts(raw, replyWindowHours),
    notes: noteFacts(raw),
    tasks: taskFacts(raw.tasks),
  };
}

/** Merge example facts in (they are kept distinguishable by `example: true`). */
export function mergeFacts(a: Facts, b: Facts | null): Facts {
  if (!b) return a;
  return {
    leads: [...a.leads, ...b.leads], hires: [...a.hires, ...b.hires], offers: [...a.offers, ...b.offers],
    calls: [...a.calls, ...b.calls].sort((x, y) => x.at - y.at), sms: [...a.sms, ...b.sms].sort((x, y) => x.at - y.at),
    notes: [...a.notes, ...b.notes], tasks: [...a.tasks, ...b.tasks],
  };
}
