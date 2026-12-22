/* Insights issues engine — pure. Each rule reads a Dataset and returns Issues
   with evidence (numbers + the comparison they are measured against), the
   affected records, the impact and one suggested fix. No store access, no side
   effects: the same dataset always yields the same issues (ids are stable). */
import { stageKey } from '../pipes/config';
import { MY_ID, MY_NAME } from '../shell/session';
import { activeRecipients, isExpiringSoon, IN_FLIGHT } from '../esign/model';
import {
  buildPipes, leadAttempts, nextStepOf, recordSla, stageOf, daysInStage, stageDef, readyToAdvance, nextStageOf,
  suggestedNextStep, driverLastContact, pipeOfDriver, openStages, type PipeDef,
} from '../pipes/lifecycle';
import { ACTIVE_STAGE, HIRING_STAGE, INACTIVE_STAGE, LEAD_STAGE, RECRUITERS, recruiterId as recruiterIdFromName, type PipeKey } from '../pipes/stages';
import { samePhone, phoneKey, formatPhone } from '../phone/number';
import { THRESHOLDS, type Thresholds } from './config';
import { isTaskDone, taskOverdueDays } from './facts';
import {
  connectRate, qualifiedRate, replyRate, speedToLead, windowsOf, phoneProblem, rootCause, dataQuality, openRecordsOf, SOURCE_LABELS, segmentLabel,
} from './metrics';
import type { CallFact, Category, Dataset, Issue, RecordRef, Severity, SuggestedFix } from './types';
import { DAY, HOUR, MIN, fingerprint, fmtAge, fmtMinutes, inRange, median, pct, plural, recruiterNameOf, firstName, startOfDay, ts, significant } from './util';

/* ───────── context ───────── */
export interface Ctx {
  ds: Dataset; now: number; cfg: Thresholds; P: Record<PipeKey, PipeDef>;
  open: ReturnType<typeof openRecordsOf>;
  contactedAfter: (recordId: string | null | undefined, t: number, phone?: string) => boolean;
  driverById: Map<string, any>; leadById: Map<string, any>;
}

/** Every outbound touch (call, dial, text, email) per record, from all logs. */
function contactIndex(ds: Dataset) {
  const byRecord = new Map<string, number[]>(); const byPhone: { phone: string; at: number }[] = [];
  const add = (id: string | null | undefined, at: number) => { if (!id || !isFinite(at)) return; const a = byRecord.get(id); if (a) a.push(at); else byRecord.set(id, [at]); };
  for (const c of ds.phoneHistory || []) if (c && !c.discarded && c.direction === 'outbound') { const at = ts(c.startedAt); add(c.recordId, at); if (c.number) byPhone.push({ phone: c.number, at }); }
  for (const l of ds.leads) for (const a of l.activities || []) if ((a.type === 'comm' || a.type === 'anna') && a.direction === 'outbound') add(l.id, ts(a.at));
  for (const d of ds.drivers) {
    for (const a of d.activities || []) if (['call', 'text', 'email'].includes(a.type) && !/^(missed|declined) call/i.test(a.title || '')) add(d.id, ts(a.at));
    if (d.lastContactAt) add(d.id, ts(d.lastContactAt));
    if (d.retentionCallAt) add(d.id, ts(d.retentionCallAt));
  }
  for (const m of ds.messages || []) if (m.direction === 'outbound' && ['call', 'sms', 'email', 'voicemail'].includes(m.channel) && m.status !== 'failed') { add(m.contactId, ts(m.time)); if (m.to) byPhone.push({ phone: m.to, at: ts(m.time) }); }
  return (recordId: string | null | undefined, t: number, phone?: string) => {
    if (recordId && (byRecord.get(recordId) || []).some((x) => x > t)) return true;
    if (phone) return byPhone.some((p) => p.at > t && samePhone(p.phone, phone));
    return false;
  };
}

export function makeCtx(ds: Dataset, cfg: Thresholds = THRESHOLDS): Ctx {
  return {
    ds, now: ds.now, cfg, P: buildPipes(ds.leadStages || []), open: openRecordsOf(ds), contactedAfter: contactIndex(ds),
    driverById: new Map(ds.drivers.map((d) => [d.id, d])), leadById: new Map(ds.leads.map((l) => [l.id, l])),
  };
}

/* ───────── helpers ───────── */
const ref = (kind: 'lead' | 'driver', r: any, detail?: string): RecordRef => ({ kind, id: r.id, name: r.name, example: !!r.example, detail });
const pipeKind = (pipe: PipeKey): 'lead' | 'driver' => (pipe === 'leads' ? 'lead' : 'driver');
const ownerOf = (kind: 'lead' | 'driver', r: any) => (kind === 'lead' ? r.ownerId || MY_ID : recruiterIdFromName(r.ownerName || MY_NAME));
const soleOwner = (ids: string[]) => { const u = [...new Set(ids.filter(Boolean))]; return u.length === 1 ? u[0] : null; };
const names = (rs: { name: string }[], n = 3) => rs.length <= n ? rs.map((r) => r.name).join(', ') : `${rs.slice(0, n).map((r) => r.name).join(', ')} and ${rs.length - n} more`;
const dayFmt = (t: number) => new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const isoDay = (t: number) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const MANAGER = (RECRUITERS.find((r) => r.role === 'manager') || RECRUITERS.find((r) => r.role === 'owner') || RECRUITERS[0]).id;

interface Draft { scope: string; severity: Severity; category: Category; title: string; evidence: string[]; affected: RecordRef[]; impact: string; fix: SuggestedFix; more?: SuggestedFix[]; ownerId?: string | null; example?: boolean; fp: (string | number | null | undefined)[] }
function mk(ruleId: string, d: Draft, now: number): Issue {
  return {
    id: `${ruleId}:${d.scope}`, ruleId, severity: d.severity, category: d.category, title: d.title, evidence: d.evidence, affected: d.affected,
    impact: d.impact, suggestedFix: d.fix, moreFixes: d.more, ownerId: d.ownerId ?? null, example: !!d.example,
    fingerprint: fingerprint([ruleId, d.scope, ...d.fp]), firstSeenAt: new Date(now).toISOString(),
  };
}
const exNote = (ex: number) => (ex > 0 ? ' · includes example data' : '');

/** Fix builders. */
const taskFor = (kind: 'lead' | 'driver', r: any, title: string, o: { due?: string; priority?: string; assignee?: string } = {}) => ({ kind, id: r.id, name: r.name, title, assignee: o.assignee || ownerOf(kind, r), due: o.due, priority: o.priority || 'normal' });
const tasksFix = (label: string, tasks: ReturnType<typeof taskFor>[] | any[], hint?: string): SuggestedFix => ({ label, actionKind: 'createTasks', params: { tasks }, hint });
const callFix = (kind: 'lead' | 'driver', r: any, label?: string): SuggestedFix => ({ label: label || `Call ${firstName(r.name)}`, actionKind: 'call', params: { kind, id: r.id, phone: r.phone, name: r.name } });
const openFix = (kind: 'lead' | 'driver', r: any): SuggestedFix => ({ label: `Open ${firstName(r.name)}`, actionKind: 'openRecord', params: { kind, id: r.id } });

/* ───────────────────────── rules ───────────────────────── */
export interface Rule { id: string; category: Category; label: string; run: (c: Ctx) => Issue[] }

const openLeads = (c: Ctx) => c.open.filter((o) => o.pipe === 'leads').map((o) => o.r);

const RULES: Rule[] = [
  /* ── Leads ── */
  { id: 'lead_uncontacted', category: 'leads', label: 'New leads not contacted within SLA', run: (c) => {
    const { firstContactSlaMin: sla, firstContactCriticalMin: crit } = c.cfg.leads;
    const xs = openLeads(c).filter((l) => !l.consent?.doNotContact && leadAttempts(l) === 0 && (c.now - ts(l.createdAt)) / MIN > sla)
      .sort((a, b) => ts(a.createdAt) - ts(b.createdAt));
    if (!xs.length) return [];
    const ages = xs.map((l) => (c.now - ts(l.createdAt)) / MIN);
    const fast = c.ds.facts.leads.filter((l) => l.firstContactMin != null && l.firstContactMin <= sla);
    const slow = c.ds.facts.leads.filter((l) => l.firstContactMin != null && l.firstContactMin > sla);
    const rf = fast.length ? fast.filter((l) => l.reached).length / fast.length : null, rs = slow.length ? slow.filter((l) => l.reached).length / slow.length : null;
    const ex = [...fast, ...slow].filter((l) => l.example).length;
    const med = speedToLead(c.ds.facts.leads, [c.now - c.cfg.leads.speedWindowDays * DAY, c.now + 1]);
    return [mk('lead_uncontacted', {
      scope: 'all', severity: ages.some((a) => a > crit) ? 'critical' : 'warning', category: 'leads',
      title: `${plural(xs.length, 'new lead')} waiting for a first call`,
      evidence: [
        `${xs.map((l, i) => `${l.name} — ${fmtMinutes(ages[i])} with no call or text`).slice(0, 4).join(' · ')}${xs.length > 4 ? ` · and ${xs.length - 4} more` : ''}.`,
        `SLA: first touch within ${sla} min. Team median speed-to-lead: ${fmtMinutes(med.v)} over the last ${c.cfg.leads.speedWindowDays} days (${med.n} leads${exNote(med.ex)}).`,
      ],
      affected: xs.map((l, i) => ref('lead', l, `${fmtMinutes(ages[i])} waiting · ${recruiterNameOf(l.ownerId)}`)),
      impact: rf != null && rs != null ? `Leads called within ${sla} min were reached ${pct(rf)} of the time vs ${pct(rs)} when slower (${fast.length + slow.length} leads${exNote(ex)}).` : 'Every hour without a first touch lowers the chance of reaching the driver.',
      fix: xs.length === 1 ? callFix('lead', xs[0], `Call ${firstName(xs[0].name)} now`) : tasksFix(`Create ${xs.length} call tasks`, xs.map((l) => taskFor('lead', l, `Call ${l.name} — new lead waiting`, { priority: 'high', due: isoDay(c.now) }))),
      more: [
        ...(xs.length > 1 ? [callFix('lead', xs[xs.length - 1], `Call ${firstName(xs[xs.length - 1].name)} (oldest)`)] : []),
        { label: 'Text an intro to each', actionKind: 'smsDrafts', params: { drafts: xs.map((l) => ({ kind: 'lead', id: l.id, name: l.name, body: `Hi ${firstName(l.name)}, this is ${firstName(recruiterNameOf(l.ownerId))} with QuickHire — thanks for your interest in driving with us! Is now a good time for a quick call?` })) } },
        { label: 'Reassign to recruiters with capacity', actionKind: 'reassign', params: { leadIds: xs.map((l) => l.id) } },
      ],
      ownerId: soleOwner(xs.map((l) => l.ownerId)), example: false, fp: xs.map((l) => l.id),
    }, c.now)];
  } },

  { id: 'lead_slow_speed', category: 'leads', label: 'Slow speed-to-lead vs team median', run: (c) => {
    const w: [number, number] = [c.now - c.cfg.leads.speedWindowDays * DAY, c.now + 1];
    const team = speedToLead(c.ds.facts.leads, w);
    if (team.v == null) return [];
    const out: Issue[] = [];
    const perRec = RECRUITERS.map((r) => ({ r, m: speedToLead(c.ds.facts.leads, w, (l) => l.ownerId === r.id) }));
    const fastest = perRec.filter((x) => x.m.v != null).sort((a, b) => (a.m.v as number) - (b.m.v as number))[0];
    for (const { r, m } of perRec) {
      if (m.v == null || m.n < c.cfg.leads.minSpeedSample) continue;
      if (m.v < team.v * c.cfg.leads.slowSpeedFactor || m.v - team.v < c.cfg.leads.slowSpeedMinGapMin) continue;
      const theirs = openLeads(c).filter((l) => l.ownerId === r.id && [LEAD_STAGE.NEW, LEAD_STAGE.ATTEMPTING].includes(l.stageName) && !l.consent?.doNotContact);
      out.push(mk('lead_slow_speed', {
        scope: r.id, severity: 'warning', category: 'leads', title: `${r.name}'s first calls are ${fmtMinutes(m.v)} after a lead arrives`,
        evidence: [
          `Median speed-to-lead ${fmtMinutes(m.v)} for ${r.name} (${m.n} leads) vs ${fmtMinutes(team.v)} team median (${team.n} leads), last ${c.cfg.leads.speedWindowDays} days${exNote(m.ex)}.`,
          ...(fastest && fastest.r.id !== r.id ? [`Fastest on the team: ${fastest.r.name} at ${fmtMinutes(fastest.m.v)}.`] : []),
          ...(theirs.length ? [`${plural(theirs.length, 'open lead')} still in New / Attempting contact: ${names(theirs)}.`] : []),
        ],
        affected: [{ kind: 'recruiter', id: r.id, name: r.name }, ...theirs.map((l) => ref('lead', l, l.stageName))],
        impact: 'Slower first calls mean fewer drivers reached before they talk to another carrier.',
        fix: theirs.length ? { label: `Reassign ${plural(theirs.length, 'open lead')} by capacity`, actionKind: 'reassign', params: { leadIds: theirs.map((l) => l.id), exclude: r.id } }
          : tasksFix('Create a coaching task', [{ kind: null, id: null, name: r.name, title: `Turn on new-lead alerts and block call time — ${r.name}`, assignee: r.id, priority: 'normal' }]),
        more: [tasksFix('Create a coaching task', [{ kind: null, id: null, name: r.name, title: `Review speed-to-lead with ${r.name} (median ${fmtMinutes(m.v)})`, assignee: MANAGER === r.id ? r.id : MANAGER, priority: 'normal' }])],
        ownerId: r.id, example: m.ex > 0, fp: [Math.round(m.v / 5), theirs.map((l) => l.id).join()],
      }, c.now));
    }
    return out;
  } },

  { id: 'lead_duplicates', category: 'leads', label: 'Duplicate leads (same phone or email)', run: (c) => {
    const pool = c.ds.leads.filter((l) => !l.archived && l.stageName !== LEAD_STAGE.ARCHIVED);
    const groups = new Map<string, any[]>();
    for (const l of pool) {
      const pk = phoneKey(l.phone); const ek = String(l.email || '').trim().toLowerCase();
      if (pk.length >= 7) { const k = 'p:' + pk; groups.set(k, [...(groups.get(k) || []), l]); }
      if (ek.includes('@')) { const k = 'e:' + ek; groups.set(k, [...(groups.get(k) || []), l]); }
    }
    const seen = new Set<string>(); const dupes: { key: string; on: string; leads: any[] }[] = [];
    for (const [key, ls] of groups) {
      if (ls.length < 2) continue;
      const open = ls.filter((l) => !l.convertedTo && l.stageName !== LEAD_STAGE.TO_HIRING && l.stageName !== LEAD_STAGE.NOT_QUALIFIED);
      if (!open.length) continue;
      const sig = ls.map((l) => l.id).sort().join();
      if (seen.has(sig)) continue; seen.add(sig);
      dupes.push({ key, on: key.startsWith('p:') ? `phone ${formatPhone(ls[0].phone)}` : `email ${ls[0].email}`, leads: ls.sort((a, b) => ts(a.createdAt) - ts(b.createdAt)) });
    }
    if (!dupes.length) return [];
    const all = dupes.flatMap((d) => d.leads);
    const twoOwners = dupes.filter((d) => new Set(d.leads.map((l) => l.ownerId)).size > 1).length;
    return [mk('lead_duplicates', {
      scope: 'all', severity: twoOwners ? 'warning' : 'opportunity', category: 'leads', title: `${plural(dupes.length, 'duplicate lead group')} found`,
      evidence: dupes.slice(0, 4).map((d) => `${d.leads.map((l) => `${l.name} (${recruiterNameOf(l.ownerId)}, ${SOURCE_LABELS[l.source] || l.source})`).join(' and ')} share ${d.on}.`)
        .concat(twoOwners ? [`${plural(twoOwners, 'group has', 'groups have')} different owners — two recruiters may call the same driver.`] : []),
      affected: all.map((l) => ref('lead', l, `${recruiterNameOf(l.ownerId)} · ${l.stageName}`)),
      impact: 'Duplicates split the conversation history, double-count source performance and can annoy the driver.',
      fix: tasksFix(`Create ${plural(dupes.length, 'merge task')}`, dupes.map((d) => { const newest = d.leads[d.leads.length - 1]; return taskFor('lead', newest, `Merge duplicate lead — ${newest.name} (keep the older record)`, { priority: 'high' }); })),
      more: [openFix('lead', dupes[0].leads[dupes[0].leads.length - 1])],
      ownerId: soleOwner(all.map((l) => l.ownerId)), fp: dupes.map((d) => d.leads.map((l) => l.id).join('+')),
    }, c.now)];
  } },

  { id: 'lead_invalid_phone', category: 'leads', label: 'Invalid phone numbers', run: (c) => {
    const rank = (w: string) => (/^No phone|^Incomplete/.test(w) ? 0 : /Placeholder/.test(w) ? 1 : 2);
    const bad = c.open.filter((o) => o.pipe !== 'inactive').map((o) => ({ o, why: phoneProblem(o.r.phone) })).filter((x) => x.why).sort((a, b) => rank(a.why as string) - rank(b.why as string));
    if (!bad.length) return [];
    return [mk('lead_invalid_phone', {
      scope: 'all', severity: 'warning', category: 'leads', title: `${plural(bad.length, 'record')} with a phone number that can't be dialed`,
      evidence: [...bad.slice(0, 4).map((x) => `${x.o.r.name}: "${x.o.r.phone || '—'}" — ${x.why}.`), `Checked ${c.open.filter((o) => o.pipe !== 'inactive').length} open leads and drivers against US number rules.`],
      affected: bad.map((x) => ref(pipeKind(x.o.pipe), x.o.r, x.why as string)),
      impact: 'Calls and texts to these records fail (or reach the wrong person) once a real phone line is connected.',
      fix: tasksFix(`Create ${plural(bad.length, 'verify task')}`, bad.map((x) => taskFor(pipeKind(x.o.pipe), x.o.r, `Verify phone number — ${x.o.r.name}`))),
      ownerId: soleOwner(bad.map((x) => x.o.owner)), fp: bad.map((x) => `${x.o.r.id}:${x.o.r.phone}`),
    }, c.now)];
  } },

  { id: 'lead_source_stopped', category: 'leads', label: 'Lead source stopped producing', run: (c) => {
    const { sourceBaselineDays: bd, minSourceBaselineLeads: minN, minSilenceHours, silenceFactor } = c.cfg.leads;
    const out: Issue[] = [];
    const bySource = new Map<string, typeof c.ds.facts.leads>();
    for (const l of c.ds.facts.leads) bySource.set(l.source, [...(bySource.get(l.source) || []), l]);
    for (const [src, ls] of bySource) {
      if (src === 'other' || src === 'unknown' || src === 'import') continue;
      const last = ls.reduce((m, l) => (l.createdAt > m.createdAt ? l : m), ls[0]);
      const silenceH = (c.now - last.createdAt) / HOUR;
      const base = ls.filter((l) => inRange(l.createdAt, last.createdAt - bd * DAY, last.createdAt + 1));
      if (base.length < minN) continue;
      const intervalH = (bd * 24) / base.length;
      const threshold = Math.max(minSilenceHours, silenceFactor * intervalH);
      if (silenceH <= threshold) continue;
      const ex = base.filter((l) => l.example).length;
      const label = SOURCE_LABELS[src] || src;
      out.push(mk('lead_source_stopped', {
        scope: src, severity: silenceH > threshold * 2 ? 'critical' : 'warning', category: 'leads', title: `${label} has produced no leads for ${fmtMinutes(silenceH * 60)}`,
        evidence: [
          `Last ${label} lead: ${last.example ? 'an example lead' : last.name} ${fmtMinutes(silenceH * 60)} ago.`,
          `Normal rate: ${(base.length / bd).toFixed(1)} leads/day over the ${bd} days before (${base.length} leads${exNote(ex)}) — a gap this long is ${(silenceH / intervalH).toFixed(1)}× the usual interval (alert at ${Math.round(threshold)}h).`,
        ],
        affected: [{ kind: 'source', id: src, name: label }],
        impact: `About ${Math.max(1, Math.round(silenceH / intervalH))} leads would normally have arrived in this time.`,
        fix: tasksFix('Create a check task', [{ kind: null, id: null, name: label, title: `Check ${label} — no leads for ${fmtMinutes(silenceH * 60)} (form, ad budget, integration)`, assignee: MANAGER, priority: 'high' }]),
        example: ex > 0, fp: [last.id, Math.floor(silenceH / 12)],
      }, c.now));
    }
    return out;
  } },

  { id: 'lead_source_quality', category: 'leads', label: 'Source quality change (qualified %)', run: (c) => {
    const { qualityPeriodDays: d, qualityDropPts, qualityMinLeads } = c.cfg.leads;
    const w = windowsOf(c.now, d); const out: Issue[] = [];
    for (const src of [...new Set(c.ds.facts.leads.map((l) => l.source))]) {
      const cur = qualifiedRate(c.ds.facts.leads, w.cur, (l) => l.source === src), prev = qualifiedRate(c.ds.facts.leads, w.prev, (l) => l.source === src);
      if (cur.v == null || prev.v == null || cur.n < qualityMinLeads || prev.n < qualityMinLeads) continue;
      if (!significant(cur.v, cur.n, prev.v, prev.n, c.cfg.stats.minZ)) continue;
      const diff = Math.round((cur.v - prev.v) * 100);
      const label = SOURCE_LABELS[src] || src;
      const reasons: Record<string, number> = {};
      c.ds.leads.filter((l) => l.source === src && l.closeReason && inRange(ts(l.stageSince), w.cur[0], w.cur[1])).forEach((l) => { reasons[l.closeReason] = (reasons[l.closeReason] || 0) + 1; });
      const topReason = Object.entries(reasons).sort((a, b) => b[1] - a[1])[0];
      const ex = cur.ex + prev.ex;
      if (diff <= -qualityDropPts) out.push(mk('lead_source_quality', {
        scope: `${src}:drop`, severity: 'warning', category: 'leads', title: `${label} lead quality dropped ${-diff} pts`,
        evidence: [`${pct(cur.v)} qualified in the last ${d} days (${cur.n} leads) vs ${pct(prev.v)} in the ${d} days before (${prev.n} leads)${exNote(ex)}.`, ...(topReason ? [`Most common close reason this period: "${topReason[0]}" (${topReason[1]}).`] : [])],
        affected: [{ kind: 'source', id: src, name: label }],
        impact: `At the current rate about ${Math.round((prev.v - cur.v) * cur.n)} fewer qualified drivers per ${d} days from ${label}.`,
        fix: tasksFix('Create a review task', [{ kind: null, id: null, name: label, title: `Review ${label} targeting — qualified rate ${pct(prev.v)} → ${pct(cur.v)}`, assignee: MANAGER, priority: 'normal' }]),
        example: ex > 0, fp: [Math.round(cur.v * 20), Math.round(prev.v * 20)],
      }, c.now));
      else if (diff >= qualityDropPts) out.push(mk('lead_source_quality', {
        scope: `${src}:rise`, severity: 'opportunity', category: 'leads', title: `${label} lead quality is up ${diff} pts`,
        evidence: [`${pct(cur.v)} qualified in the last ${d} days (${cur.n} leads) vs ${pct(prev.v)} before (${prev.n} leads)${exNote(ex)}.`],
        affected: [{ kind: 'source', id: src, name: label }], impact: `Shifting effort or budget toward ${label} could raise qualified volume.`,
        fix: tasksFix('Create a budget review task', [{ kind: null, id: null, name: label, title: `Consider more budget for ${label} (qualified ${pct(cur.v)})`, assignee: MANAGER }]),
        example: ex > 0, fp: [Math.round(cur.v * 20), Math.round(prev.v * 20)],
      }, c.now));
    }
    return out;
  } },

  /* ── Calls & texts ── */
  { id: 'call_missed_unreturned', category: 'calls', label: 'Missed calls not returned within 15 min', run: (c) => {
    const { missedReturnMin, missedCriticalMin } = c.cfg.calls;
    const real = c.ds.facts.calls.filter((x) => !x.example && x.direction === 'inbound' && c.now - x.at <= 7 * DAY);
    const vms = real.filter((x) => x.outcome === 'voicemail');
    const latest = new Map<string, CallFact>();
    for (const m of real.filter((x) => x.outcome === 'missed')) {
      if ((c.now - m.at) / MIN < missedReturnMin) continue;
      if (vms.some((v) => (v.recordId ? v.recordId === m.recordId : samePhone(v.number, m.number)) && v.at >= m.at && v.at - m.at <= 10 * MIN)) continue; // left a voicemail → voicemail rule
      if (c.contactedAfter(m.recordId, m.at, m.number)) continue;
      const k = m.recordId || phoneKey(m.number) || m.id;
      if (!latest.has(k) || latest.get(k)!.at < m.at) latest.set(k, m);
    }
    const xs = [...latest.values()].sort((a, b) => a.at - b.at);
    if (!xs.length) return [];
    const recs = xs.map((m) => (m.recordKind === 'driver' ? c.driverById.get(m.recordId!) : m.recordKind === 'lead' ? c.leadById.get(m.recordId!) : null));
    const first = recs[0];
    return [mk('call_missed_unreturned', {
      scope: 'all', severity: xs.some((m) => (c.now - m.at) / MIN > missedCriticalMin) ? 'critical' : 'warning', category: 'calls', title: `${plural(xs.length, 'missed call')} not returned`,
      evidence: [...xs.slice(0, 4).map((m, i) => `${recs[i]?.name || formatPhone(m.number)} called ${fmtAge(m.at, c.now)} ago — no call or text back yet.`), `Target: call back within ${missedReturnMin} min.`],
      affected: xs.map((m, i) => (recs[i] ? ref(m.recordKind as 'lead' | 'driver', recs[i], `Missed ${fmtAge(m.at, c.now)} ago`) : { kind: 'lead' as const, id: m.id, name: formatPhone(m.number) })),
      impact: 'A driver who calls in is the warmest lead you have; unreturned calls are usually lost to another carrier.',
      fix: xs.length === 1 && first ? callFix(xs[0].recordKind as 'lead' | 'driver', first, `Call ${firstName(first.name)} back`) : tasksFix(`Create ${xs.length} callback tasks`, xs.map((m, i) => recs[i] ? taskFor(m.recordKind as 'lead' | 'driver', recs[i], `Call back ${recs[i].name} (missed call)`, { priority: 'high', due: isoDay(c.now) }) : { kind: null, id: null, name: formatPhone(m.number), title: `Call back ${formatPhone(m.number)} (missed call)`, assignee: m.recruiterId || MY_ID, priority: 'high' })),
      ownerId: soleOwner(xs.map((m) => m.recruiterId)), fp: xs.map((m) => m.id),
    }, c.now)];
  } },

  { id: 'call_voicemail', category: 'calls', label: 'Voicemails not followed up', run: (c) => {
    const xs = c.ds.facts.calls.filter((x) => !x.example && x.direction === 'inbound' && x.outcome === 'voicemail' && c.now - x.at <= 7 * DAY && (c.now - x.at) / HOUR >= c.cfg.calls.voicemailFollowUpHours && !c.contactedAfter(x.recordId, x.at, x.number));
    if (!xs.length) return [];
    const recs = xs.map((v) => (v.recordKind === 'driver' ? c.driverById.get(v.recordId!) : v.recordKind === 'lead' ? c.leadById.get(v.recordId!) : null));
    const first = recs.find(Boolean);
    return [mk('call_voicemail', {
      scope: 'all', severity: xs.some((v) => c.now - v.at > 4 * HOUR) ? 'critical' : 'warning', category: 'calls', title: `${plural(xs.length, 'voicemail')} waiting for a call back`,
      evidence: xs.slice(0, 4).map((v, i) => `${recs[i]?.name || formatPhone(v.number)} left a voicemail ${fmtAge(v.at, c.now)} ago${v.notes ? `: “${v.notes.replace(/^voicemail:\s*/i, '').slice(0, 90)}”` : ''} — no follow-up since.`).concat([`Follow-up expected within ${c.cfg.calls.voicemailFollowUpHours}h.`]),
      affected: xs.map((v, i) => (recs[i] ? ref(v.recordKind as 'lead' | 'driver', recs[i], `Voicemail ${fmtAge(v.at, c.now)} ago · ${recruiterNameOf(v.recruiterId)}`) : { kind: 'lead' as const, id: v.id, name: formatPhone(v.number) })),
      impact: 'The driver asked for a call back; waiting more than a few hours signals they are not a priority.',
      fix: xs.length === 1 && first ? callFix(xs[0].recordKind as 'lead' | 'driver', first, `Call ${firstName(first.name)} back`) : tasksFix(`Create ${xs.length} callback tasks`, xs.map((v, i) => taskFor(v.recordKind as 'lead' | 'driver', recs[i], `Return voicemail — ${recs[i]?.name}`, { priority: 'high', due: isoDay(c.now) })).filter((t) => t.id)),
      more: first ? [{ label: `Text ${firstName(first.name)}`, actionKind: 'smsDrafts', params: { drafts: [{ kind: xs[0].recordKind, id: first.id, name: first.name, body: `Hi ${firstName(first.name)}, sorry I missed your call — I got your voicemail. When is a good time to call you back today?` }] } }] : undefined,
      ownerId: soleOwner(xs.map((v) => v.recruiterId)), fp: xs.map((v) => v.id),
    }, c.now)];
  } },

  { id: 'call_connect_drop', category: 'calls', label: 'Connect rate drop vs prior period', run: (c) => {
    const { connectPeriodDays: d, connectDropPts, connectMinCalls } = c.cfg.calls;
    const w = windowsOf(c.now, d); const out: Issue[] = [];
    const scopes: { id: string; name: string; f: (x: CallFact) => boolean }[] = [{ id: 'team', name: 'Team', f: (x) => !!x.recruiterId }, ...RECRUITERS.map((r) => ({ id: r.id, name: r.name, f: (x: CallFact) => x.recruiterId === r.id }))];
    for (const s of scopes) {
      const cur = connectRate(c.ds.facts.calls, w.cur, s.f), prev = connectRate(c.ds.facts.calls, w.prev, s.f);
      if (cur.v == null || prev.v == null || cur.n < connectMinCalls || prev.n < connectMinCalls) continue;
      const drop = Math.round((prev.v - cur.v) * 100);
      if (drop < connectDropPts || !significant(cur.v, cur.n, prev.v, prev.n, c.cfg.stats.minZ)) continue;
      const rc = s.id === 'team' ? rootCause(c.ds.facts, 'connect', 'recruiterId', c.now) : null;
      out.push(mk('call_connect_drop', {
        scope: s.id, severity: drop >= connectDropPts * 2 ? 'critical' : 'warning', category: 'calls',
        title: s.id === 'team' ? `Team connect rate down ${drop} pts this week` : `${s.name}'s connect rate down ${drop} pts`,
        evidence: [`${pct(cur.v)} of outbound calls connected in the last ${d} days (${cur.n} calls) vs ${pct(prev.v)} in the ${d} days before (${prev.n} calls)${exNote(cur.ex + prev.ex)}.`, ...(rc?.top ? [`${rc.top.label} accounts for ${Math.round((rc.topShare || 0) * 100)}% of the change.`] : [])],
        affected: s.id === 'team' ? [] : [{ kind: 'recruiter', id: s.id, name: s.name }],
        impact: `About ${Math.round((prev.v - cur.v) * cur.n)} fewer conversations this period at the same call volume.`,
        fix: tasksFix('Create a coaching task', [{ kind: null, id: null, name: s.name, title: s.id === 'team' ? 'Review calling windows with the team (connect rate dropping)' : `Try a new calling window + text-before-call — ${s.name}`, assignee: s.id === 'team' ? MANAGER : s.id }]),
        ownerId: s.id === 'team' ? null : s.id, example: cur.ex + prev.ex > 0, fp: [Math.round(cur.v * 50), Math.round(prev.v * 50)],
      }, c.now));
    }
    return out;
  } },

  { id: 'call_no_notes', category: 'calls', label: 'Calls saved without notes', run: (c) => {
    const since = c.now - c.cfg.calls.notesWindowDays * DAY;
    const noteAfter = (id: string, t: number) => c.ds.facts.notes.some((n) => n.recordId === id && n.at >= t && n.at - t <= DAY);
    const xs = c.ds.facts.calls.filter((x) => !x.example && x.outcome === 'connected' && x.at >= since && !x.noted && x.recordId && !noteAfter(x.recordId, x.at));
    if (!xs.length) return [];
    const byRec = new Map<string, CallFact[]>(); xs.forEach((x) => byRec.set(x.recordId!, [...(byRec.get(x.recordId!) || []), x]));
    const recs = [...byRec.entries()].map(([id, cs]) => ({ id, cs, r: cs[0].recordKind === 'driver' ? c.driverById.get(id) : c.leadById.get(id), kind: cs[0].recordKind as 'lead' | 'driver' })).filter((x) => x.r);
    if (!recs.length) return [];
    const byWho: Record<string, number> = {}; xs.forEach((x) => { const k = recruiterNameOf(x.recruiterId || ownerOf(x.recordKind as any, c.leadById.get(x.recordId!) || c.driverById.get(x.recordId!) || {})); byWho[k] = (byWho[k] || 0) + 1; });
    return [mk('call_no_notes', {
      scope: 'all', severity: 'warning', category: 'calls', title: `${plural(xs.length, 'connected call')} saved without notes`,
      evidence: [`${xs.length} of ${c.ds.facts.calls.filter((x) => !x.example && x.outcome === 'connected' && x.at >= since).length} connected calls in the last ${c.cfg.calls.notesWindowDays} days have no notes on the call or the record afterwards.`, `By recruiter: ${Object.entries(byWho).map(([k, v]) => `${k} ${v}`).join(' · ')}.`],
      affected: recs.map((x) => ref(x.kind, x.r, `${plural(x.cs.length, 'call')} · last ${fmtAge(x.cs[x.cs.length - 1].at, c.now)} ago`)),
      impact: 'Without notes the next recruiter (or Anna) repeats questions, and DOT/FCRA call records are incomplete.',
      fix: tasksFix(`Create ${plural(recs.length, 'note task')}`, recs.map((x) => taskFor(x.kind, x.r, `Add call notes — ${x.r.name}`, { assignee: x.cs[0].recruiterId || ownerOf(x.kind, x.r) }))),
      ownerId: soleOwner(xs.map((x) => x.recruiterId)), fp: xs.map((x) => x.id),
    }, c.now)];
  } },

  { id: 'sms_reply_drop', category: 'calls', label: 'SMS reply rate drop', run: (c) => {
    const { smsPeriodDays: d, smsDropPts, smsMinSent } = c.cfg.calls;
    const w = windowsOf(c.now, d); const out: Issue[] = [];
    for (const s of [{ id: 'team', name: 'Team' }, ...RECRUITERS]) {
      const f = (x: any) => (s.id === 'team' ? !!x.recruiterId : x.recruiterId === s.id);
      const cur = replyRate(c.ds.facts.sms, w.cur, f), prev = replyRate(c.ds.facts.sms, w.prev, f);
      if (cur.v == null || prev.v == null || cur.n < smsMinSent || prev.n < smsMinSent) continue;
      const drop = Math.round((prev.v - cur.v) * 100);
      if (drop < smsDropPts || !significant(cur.v, cur.n, prev.v, prev.n, c.cfg.stats.minZ)) continue;
      out.push(mk('sms_reply_drop', {
        scope: s.id, severity: 'warning', category: 'calls', title: s.id === 'team' ? `Text reply rate down ${drop} pts` : `${s.name}'s text reply rate down ${drop} pts`,
        evidence: [`${pct(cur.v)} of texts got a reply within ${c.cfg.calls.smsReplyWindowHours}h in the last ${d} days (${cur.n} sent) vs ${pct(prev.v)} before (${prev.n} sent)${exNote(cur.ex + prev.ex)}.`],
        affected: s.id === 'team' ? [] : [{ kind: 'recruiter', id: s.id, name: s.name }],
        impact: 'Fewer replies means fewer drivers moving to a call; message wording or send time may have changed.',
        fix: tasksFix('Create a template review task', [{ kind: null, id: null, name: s.name, title: `Review text templates and send times${s.id === 'team' ? '' : ` — ${s.name}`} (reply rate ${pct(prev.v)} → ${pct(cur.v)})`, assignee: s.id === 'team' ? MANAGER : s.id }]),
        ownerId: s.id === 'team' ? null : s.id, example: cur.ex + prev.ex > 0, fp: [Math.round(cur.v * 50), Math.round(prev.v * 50)],
      }, c.now));
    }
    return out;
  } },

  /* ── Pipeline ── */
  { id: 'pipe_past_sla', category: 'pipeline', label: 'Records past stage SLA', run: (c) => {
    const out: Issue[] = [];
    for (const pipe of ['leads', 'hiring', 'active', 'inactive'] as PipeKey[]) {
      const def = c.P[pipe];
      const xs = c.open.filter((o) => o.pipe === pipe && recordSla(def, o.r, c.now) === 'over').map((o) => ({ ...o, days: daysInStage(pipe, o.r, c.now), sla: stageDef(def, stageOf(pipe, o.r))?.maxDays || 0 }))
        .sort((a, b) => b.days / Math.max(1, b.sla) - a.days / Math.max(1, a.sla));
      if (!xs.length) continue;
      const total = c.open.filter((o) => o.pipe === pipe).length;
      out.push(mk('pipe_past_sla', {
        scope: pipe, severity: xs.some((x) => x.days > x.sla * c.cfg.pipeline.slaCriticalFactor) ? 'critical' : 'warning', category: 'pipeline',
        title: `${plural(xs.length, def.noun)} past stage SLA in ${def.label}`,
        evidence: [...xs.slice(0, 4).map((x) => `${x.r.name}: ${x.days}d in ${stageOf(pipe, x.r)} (SLA ${x.sla}d).`), `${xs.length} of ${total} open ${def.noun}s in ${def.label} are over their stage limit.`],
        affected: xs.map((x) => ref(pipeKind(pipe), x.r, `${x.days}d in ${stageOf(pipe, x.r)} · SLA ${x.sla}d`)),
        impact: pipe === 'active' || pipe === 'inactive' ? 'Drivers past their check-in window are the ones most likely to leave without warning.' : 'Records that sit past SLA convert far less often and slow time-to-hire.',
        fix: tasksFix(`Create ${plural(xs.length, 'follow-up task')}`, xs.map((x) => taskFor(pipeKind(pipe), x.r, `${suggestedNextStep(stageOf(pipe, x.r))} — ${x.r.name} (${x.days}d in ${stageOf(pipe, x.r)})`, { priority: x.days > x.sla * 2 ? 'high' : 'normal' }))),
        more: [{ label: 'Set suggested next steps', actionKind: 'setNextSteps', params: { records: xs.filter((x) => !nextStepOf(pipe, x.r)).map((x) => ({ pipe, id: x.r.id, name: x.r.name, title: suggestedNextStep(stageOf(pipe, x.r)) })) } }],
        ownerId: soleOwner(xs.map((x) => x.owner)), fp: xs.map((x) => `${x.r.id}:${stageOf(pipe, x.r)}`),
      }, c.now));
    }
    return out;
  } },

  { id: 'pipe_no_next_step', category: 'pipeline', label: 'Records with no next step', run: (c) => {
    const xs = c.open.filter((o) => !nextStepOf(o.pipe, o.r));
    if (!xs.length) return [];
    const by: Record<string, number> = {}; xs.forEach((x) => { by[c.P[x.pipe].label] = (by[c.P[x.pipe].label] || 0) + 1; });
    return [mk('pipe_no_next_step', {
      scope: 'all', severity: xs.length >= 5 ? 'warning' : 'opportunity', category: 'pipeline', title: `${plural(xs.length, 'open record')} with no next step`,
      evidence: [`${xs.length} of ${c.open.length} open records have no open next step — ${Object.entries(by).map(([k, v]) => `${k} ${v}`).join(' · ')}.`, `Examples: ${names(xs.map((x) => x.r))}.`],
      affected: xs.map((x) => ref(pipeKind(x.pipe), x.r, `${c.P[x.pipe].label} · ${stageOf(x.pipe, x.r)}`)),
      impact: 'Records without a next step are the ones nobody touches; they drift past SLA silently.',
      fix: { label: `Set ${plural(xs.length, 'suggested next step')}`, actionKind: 'setNextSteps', params: { records: xs.map((x) => ({ pipe: x.pipe, id: x.r.id, name: x.r.name, title: suggestedNextStep(stageOf(x.pipe, x.r)) })) }, hint: 'Uses each stage’s standard next step, due tomorrow, owned by the record owner.' },
      ownerId: soleOwner(xs.map((x) => x.owner)), fp: xs.map((x) => x.r.id),
    }, c.now)];
  } },

  { id: 'pipe_conversion_drop', category: 'pipeline', label: 'Stage conversion drop', run: (c) => {
    const { conversionPeriodDays: d, conversionDropPts, conversionMinCohort } = c.cfg.pipeline;
    const w = windowsOf(c.now, d); const L = c.ds.facts.leads; const out: Issue[] = [];
    const steps: { key: string; from: string; to: string; base: (l: any) => boolean; hit: (l: any) => boolean }[] = [
      { key: 'reach', from: 'New lead', to: 'Contacted', base: () => true, hit: (l) => l.reached },
      { key: 'qualify', from: 'Contacted', to: 'Qualified', base: (l) => l.reached, hit: (l) => l.qualified },
      { key: 'handoff', from: 'Qualified', to: 'Hiring', base: (l) => l.qualified, hit: (l) => l.converted },
    ];
    for (const s of steps) {
      const cohort = (a: number, b: number) => L.filter((l) => inRange(l.createdAt, a, b) && s.base(l));
      const cur = cohort(...w.cur), prev = cohort(...w.prev);
      if (cur.length < conversionMinCohort || prev.length < conversionMinCohort) continue;
      const rc = cur.filter(s.hit).length / cur.length, rp = prev.filter(s.hit).length / prev.length;
      const drop = Math.round((rp - rc) * 100);
      if (drop < conversionDropPts || !significant(rc, cur.length, rp, prev.length, c.cfg.stats.minZ)) continue;
      const ex = [...cur, ...prev].filter((l) => l.example).length;
      const why = s.key === 'qualify' ? rootCause(c.ds.facts, 'qualified', 'source', c.now).top : null;
      out.push(mk('pipe_conversion_drop', {
        scope: s.key, severity: 'warning', category: 'pipeline', title: `${s.from} → ${s.to} conversion down ${drop} pts`,
        evidence: [`${pct(rc)} of ${cur.length} leads (created last ${d} days) converted vs ${pct(rp)} of ${prev.length} in the ${d} days before${exNote(ex)}.`, ...(why ? [`Biggest contributor: ${why.label} (${pct(why.prev)} → ${pct(why.cur)}).`] : [])],
        affected: why ? [{ kind: 'source', id: why.key, name: why.label }] : [],
        impact: `At this rate about ${Math.round((rp - rc) * cur.length)} fewer ${s.to === 'Hiring' ? 'applications' : s.to.toLowerCase() + ' leads'} every ${d} days.`,
        fix: tasksFix('Create a funnel review task', [{ kind: null, id: null, name: 'Funnel', title: `Review ${s.from} → ${s.to} drop (${pct(rp)} → ${pct(rc)})${why ? ` — start with ${why.label}` : ''}`, assignee: MANAGER }]),
        example: ex > 0, fp: [Math.round(rc * 30), Math.round(rp * 30)],
      }, c.now));
    }
    return out;
  } },

  { id: 'pipe_bunching', category: 'pipeline', label: 'Records bunching in one stage', run: (c) => {
    const { bunchingShare, bunchingFactor, bunchingMinCount } = c.cfg.pipeline; const out: Issue[] = [];
    for (const pipe of ['leads', 'hiring', 'active', 'inactive'] as PipeKey[]) {
      const def = c.P[pipe]; const stages = openStages(def);
      const counts = stages.map((s) => ({ s, xs: c.open.filter((o) => o.pipe === pipe && stageOf(pipe, o.r) === s.name) }));
      const total = counts.reduce((n, x) => n + x.xs.length, 0);
      if (!total || counts.length < 3) continue;
      const top = counts.slice().sort((a, b) => b.xs.length - a.xs.length)[0];
      const others = counts.filter((x) => x !== top).map((x) => x.xs.length);
      const med = median(others) || 0;
      const share = top.xs.length / total;
      if (top.xs.length < bunchingMinCount || share < bunchingShare || top.xs.length <= bunchingFactor * Math.max(1, med)) continue;
      const avgDays = Math.round(top.xs.reduce((n, x) => n + daysInStage(pipe, x.r, c.now), 0) / top.xs.length);
      const late = top.xs.filter((x) => recordSla(def, x.r, c.now) !== 'ok' && recordSla(def, x.r, c.now) !== 'none');
      out.push(mk('pipe_bunching', {
        scope: `${pipe}:${top.s.name}`, severity: late.length ? 'warning' : 'opportunity', category: 'pipeline', title: `${top.xs.length} ${def.noun}s piling up in ${top.s.name}`,
        evidence: [`${top.s.name} holds ${top.xs.length} of ${total} open ${def.noun}s (${pct(share)}) — ${(top.xs.length / Math.max(1, med)).toFixed(1)}× the median of the other ${def.label} stages (${med}).`, `Average ${avgDays}d in stage (SLA ${top.s.maxDays}d); ${late.length} at or past SLA.`],
        affected: top.xs.map((x) => ref(pipeKind(pipe), x.r, `${daysInStage(pipe, x.r, c.now)}d in stage`)),
        impact: 'A bottleneck stage delays every record behind it; clearing it is usually the fastest way to speed up hires.',
        fix: tasksFix(`Create ${plural(top.xs.length, 'unblock task')}`, top.xs.map((x) => taskFor(pipeKind(pipe), x.r, `${suggestedNextStep(top.s.name)} — ${x.r.name}`))),
        ownerId: soleOwner(top.xs.map((x) => x.owner)), fp: top.xs.map((x) => x.r.id),
      }, c.now));
    }
    return out;
  } },

  { id: 'pipe_backward', category: 'pipeline', label: 'Backward stage moves', run: (c) => {
    const since = c.now - c.cfg.pipeline.backwardWindowDays * DAY;
    const moves: { kind: 'lead' | 'driver'; r: any; from: string; to: string; at: number; by: string }[] = [];
    const scan = (kind: 'lead' | 'driver', r: any, def: PipeDef) => {
      const order = openStages(def).map((s) => s.name);
      for (const a of r.activities || []) {
        if (a.type !== 'stage' || ts(a.at) < since) continue;
        const m = String(a.title || '').match(/^Moved: (.+) → (.+)$/); if (!m) continue;
        const i = order.indexOf(stageKey(m[1])), j = order.indexOf(stageKey(m[2]));
        if (i >= 0 && j >= 0 && j < i) moves.push({ kind, r, from: m[1], to: m[2], at: ts(a.at), by: a.user || '' });
      }
    };
    for (const l of c.ds.leads) if (!l.archived) scan('lead', l, c.P.leads);
    for (const d of c.ds.drivers) if (!d.archived && pipeOfDriver(d) === 'hiring') scan('driver', d, c.P.hiring);
    if (!moves.length) return [];
    return [mk('pipe_backward', {
      scope: 'all', severity: moves.length >= 3 ? 'warning' : 'opportunity', category: 'pipeline', title: `${plural(moves.length, 'record')} moved backward`,
      evidence: [...moves.slice(0, 4).map((m) => `${m.r.name}: ${m.from} → ${m.to} ${fmtAge(m.at, c.now)} ago${m.by ? ` by ${m.by}` : ''}.`), `Window: last ${c.cfg.pipeline.backwardWindowDays} days.`],
      affected: moves.map((m) => ref(m.kind, m.r, `${m.from} → ${m.to}`)),
      impact: 'Backward moves often mean a stage was advanced too early (missing info) — they distort conversion numbers.',
      fix: tasksFix(`Create ${plural(moves.length, 'review task')}`, moves.map((m) => taskFor(m.kind, m.r, `Review why ${m.r.name} moved back to ${m.to}`))),
      more: [openFix(moves[0].kind, moves[0].r)],
      ownerId: soleOwner(moves.map((m) => ownerOf(m.kind, m.r))), fp: moves.map((m) => `${m.r.id}:${m.at}`),
    }, c.now)];
  } },

  /* ── Documents & compliance ── */
  { id: 'doc_expiring', category: 'documents', label: 'DOT medical card / CDL expiring within 30 days', run: (c) => {
    const { expiringDays, expiringCriticalDays } = c.cfg.docs;
    const xs: { d: any; doc: string; days: number; at: number }[] = [];
    for (const d of c.ds.drivers) {
      if (d.archived || pipeOfDriver(d) === 'inactive' || d.stage === HIRING_STAGE.LOST) continue;
      for (const doc of d.documents || []) {
        if (!/medical card|cdl/i.test(doc.name) || !doc.exp) continue;
        const at = ts(doc.exp); if (!isFinite(at)) continue;
        const days = Math.ceil((at - c.now) / DAY);
        if (days <= expiringDays) xs.push({ d, doc: /medical/i.test(doc.name) ? 'DOT medical card' : 'CDL', days, at });
      }
    }
    if (!xs.length) return [];
    xs.sort((a, b) => a.days - b.days);
    const drivers = [...new Map(xs.map((x) => [x.d.id, x.d])).values()];
    return [mk('doc_expiring', {
      scope: 'all', severity: xs.some((x) => x.days <= expiringCriticalDays) ? 'critical' : 'warning', category: 'documents', title: `${plural(xs.length, 'medical card or CDL', 'medical cards / CDLs')} expiring within ${expiringDays} days`,
      evidence: xs.slice(0, 5).map((x) => `${x.d.name} — ${x.doc} ${x.days < 0 ? `expired ${dayFmt(x.at)} (${-x.days}d ago)` : `expires ${dayFmt(x.at)} (${x.days} day${x.days === 1 ? '' : 's'})`}.`),
      affected: xs.map((x) => ref('driver', x.d, `${x.doc} · ${x.days < 0 ? 'expired' : `${x.days}d left`}`)),
      impact: 'A driver cannot legally operate with an expired DOT medical card or CDL (49 CFR 391.41 / 383.23); the carrier is liable.',
      fix: { label: `Request ${plural(drivers.length, 'renewal')}`, actionKind: 'requestDocs', params: { requests: drivers.map((d) => ({ driverId: d.id, name: d.name, docs: [...new Set(xs.filter((x) => x.d.id === d.id).map((x) => (x.doc === 'CDL' ? 'CDL Front' : 'Medical Card')))] })) } },
      more: [tasksFix('Create renewal tasks', xs.map((x) => taskFor('driver', x.d, `${x.doc} renewal — ${x.d.name} (expires ${dayFmt(x.at)})`, { priority: x.days <= expiringCriticalDays ? 'high' : 'normal' })))],
      ownerId: soleOwner(drivers.map((d) => ownerOf('driver', d))), fp: xs.map((x) => `${x.d.id}:${x.doc}:${x.at}`),
    }, c.now)];
  } },

  { id: 'doc_pending_checks', category: 'documents', label: 'Clearinghouse / drug test pending too long', run: (c) => {
    const xs = c.ds.drivers.filter((d) => !d.archived && pipeOfDriver(d) === 'hiring' && d.stage !== HIRING_STAGE.LOST)
      .map((d) => ({ d, items: [d.clearinghouse === 'pending' || d.clearinghouse === 'missing' ? 'Clearinghouse query' : '', ['missing', 'pending', 'scheduled'].includes(d.drugTest) ? 'drug test' : ''].filter(Boolean), days: Math.floor((c.now - ts(d.lastReappliedAt || d.appliedAt || d.stageSince)) / DAY) }))
      .filter((x) => x.items.length && x.days >= c.cfg.docs.pendingDays).sort((a, b) => b.days - a.days);
    if (!xs.length) return [];
    return [mk('doc_pending_checks', {
      scope: 'all', severity: xs.some((x) => x.days >= c.cfg.docs.pendingDays * 2) ? 'critical' : 'warning', category: 'documents', title: `${plural(xs.length, 'candidate')} waiting on Clearinghouse or drug test`,
      evidence: [...xs.slice(0, 4).map((x) => `${x.d.name}: ${x.items.join(' and ')} pending ${x.days} days (${x.d.stage}).`), `Target: both results within ${c.cfg.docs.pendingDays} days of applying.`],
      affected: xs.map((x) => ref('driver', x.d, `${x.items.join(' + ')} · ${x.days}d`)),
      impact: 'A driver cannot be dispatched until the pre-employment Clearinghouse query and drug test are back (49 CFR 382.701 / 382.301).',
      fix: tasksFix(`Create ${plural(xs.length, 'order task')}`, xs.map((x) => taskFor('driver', x.d, `Order ${x.items.join(' & ')} — ${x.d.name}`, { priority: 'high' }))),
      more: [{ label: 'Request consent forms', actionKind: 'requestDocs', params: { requests: xs.map((x) => ({ driverId: x.d.id, name: x.d.name, docs: ['Clearinghouse Consent', 'Drug Test Consent'].filter((n) => (x.d.documents || []).find((y: any) => y.name === n)?.status === 'missing') })).filter((r) => r.docs.length) } }],
      ownerId: soleOwner(xs.map((x) => ownerOf('driver', x.d))), fp: xs.map((x) => `${x.d.id}:${x.items.join()}`),
    }, c.now)];
  } },

  { id: 'doc_dq_incomplete', category: 'documents', label: 'DQ file incomplete past Docs & checks', run: (c) => {
    const DQ = ['Driver Application', 'CDL Front', 'CDL Back', 'Medical Card', 'MVR', 'PSP Report', 'Clearinghouse Consent', 'Drug Test Consent', 'Background Check Authorization'];
    const past = new Set<string>([HIRING_STAGE.OFFER, HIRING_STAGE.ORIENTATION, HIRING_STAGE.HIRED]);
    const xs = c.ds.drivers.filter((d) => !d.archived && (pipeOfDriver(d) === 'active' || (pipeOfDriver(d) === 'hiring' && past.has(d.stage))))
      .map((d) => ({ d, missing: (d.documents || []).filter((x: any) => DQ.includes(x.name) && x.status !== 'collected').map((x: any) => `${x.name}${x.status === 'pending' ? ' (requested)' : ''}`) }))
      .filter((x) => x.missing.length);
    if (!xs.length) return [];
    const active = xs.filter((x) => pipeOfDriver(x.d) === 'active');
    return [mk('doc_dq_incomplete', {
      scope: 'all', severity: active.length ? 'critical' : 'warning', category: 'documents', title: `${plural(xs.length, 'driver')} with an incomplete DQ file`,
      evidence: [...xs.slice(0, 4).map((x) => `${x.d.name} (${pipeOfDriver(x.d) === 'active' ? 'Active' : x.d.stage}): missing ${x.missing.join(', ')}.`), ...(active.length ? [`${plural(active.length, 'is', 'are')} already driving.`] : [])],
      affected: xs.map((x) => ref('driver', x.d, x.missing.join(', '))),
      impact: 'An incomplete driver qualification file is a DOT audit finding (49 CFR 391.51) and blocks a clean hire.',
      fix: { label: `Request missing documents (${xs.length})`, actionKind: 'requestDocs', params: { requests: xs.map((x) => ({ driverId: x.d.id, name: x.d.name, docs: x.missing.map((m: string) => m.replace(' (requested)', '')) })) } },
      ownerId: soleOwner(xs.map((x) => ownerOf('driver', x.d))), fp: xs.map((x) => `${x.d.id}:${x.missing.join()}`),
    }, c.now)];
  } },

  /* ── E-sign ── */
  { id: 'esign_unsigned', category: 'esign', label: 'Envelopes unsigned > 48h', run: (c) => {
    const { unsignedHours, reminderCooldownHours, criticalUnsignedDays } = c.cfg.esign;
    const xs = c.ds.envelopes.filter((e) => !e.deletedAt && IN_FLIGHT.includes(e.status) && !isExpiringSoon(e, c.now)).map((e) => {
      const act = activeRecipients(e).filter((r: any) => r.status !== 'delivered');
      const waitH = act.length ? Math.max(...act.map((r: any) => (c.now - ts(r.sentAt || e.sentAt || e.createdAt)) / HOUR)) : 0;
      const lastNudge = ts(e.reminders?.lastAt);
      return { e, act, waitH, nudged: isFinite(lastNudge) && (c.now - lastNudge) / HOUR < reminderCooldownHours };
    }).filter((x) => x.act.length && x.waitH > unsignedHours && !x.nudged).sort((a, b) => b.waitH - a.waitH);
    if (!xs.length) return [];
    return [mk('esign_unsigned', {
      scope: 'all', severity: xs.some((x) => x.waitH > criticalUnsignedDays * 24) ? 'critical' : 'warning', category: 'esign', title: `${plural(xs.length, 'envelope')} unsigned for over ${unsignedHours}h`,
      evidence: xs.slice(0, 4).map((x) => `${x.e.title}: waiting on ${x.act.map((r: any) => r.name).join(', ')} for ${fmtMinutes(x.waitH * 60)}, not opened; ${plural(x.e.remindersSent || 0, 'reminder')} sent.`),
      affected: xs.map((x) => ({ kind: 'envelope' as const, id: x.e.id, name: x.e.title, detail: `${fmtMinutes(x.waitH * 60)} waiting` })),
      impact: 'Unsigned offer packets are the most common place a ready-to-hire driver goes cold.',
      fix: { label: `Send ${plural(xs.length, 'reminder')}`, actionKind: 'esignRemind', params: { envelopeIds: xs.map((x) => x.e.id) } },
      fp: xs.map((x) => x.e.id),
    }, c.now)];
  } },

  { id: 'esign_viewed', category: 'esign', label: 'Viewed but not signed', run: (c) => {
    const xs = c.ds.envelopes.filter((e) => !e.deletedAt && IN_FLIGHT.includes(e.status)).flatMap((e) => activeRecipients(e).filter((r: any) => r.status === 'delivered' && r.deliveredAt).map((r: any) => ({ e, r, at: ts(r.deliveredAt), d: c.driverById.get(r.driverId || e.driverId) || c.ds.drivers.find((x) => x.name === r.name) })))
      .filter((x) => (c.now - x.at) / HOUR > c.cfg.esign.viewedHours && !c.contactedAfter(x.d?.id, x.at, x.r.phone || x.d?.phone));
    if (!xs.length) return [];
    const first = xs[0];
    return [mk('esign_viewed', {
      scope: 'all', severity: 'warning', category: 'esign', title: `${plural(xs.length, 'signer')} opened the envelope but didn't sign`,
      evidence: xs.slice(0, 4).map((x) => `${x.r.name} viewed “${x.e.title}” ${fmtAge(x.at, c.now)} ago — no signature and no call since.`),
      affected: xs.map((x) => (x.d ? ref('driver', x.d, `Viewed ${fmtAge(x.at, c.now)} ago`) : { kind: 'envelope' as const, id: x.e.id, name: x.e.title })),
      impact: 'Opening without signing usually means a question (pay, start date); a quick call answers it.',
      fix: first.d ? callFix('driver', first.d, `Call ${firstName(first.d.name)}`) : { label: 'Send reminder', actionKind: 'esignRemind', params: { envelopeIds: [first.e.id] } },
      more: [{ label: `Send ${plural(xs.length, 'reminder')}`, actionKind: 'esignRemind', params: { envelopeIds: [...new Set(xs.map((x) => x.e.id))] } }],
      ownerId: soleOwner(xs.map((x) => (x.d ? ownerOf('driver', x.d) : ''))), fp: xs.map((x) => `${x.e.id}:${x.r.id}`),
    }, c.now)];
  } },

  { id: 'esign_declined', category: 'esign', label: 'Declined envelopes', run: (c) => {
    const xs = c.ds.envelopes.filter((e) => !e.deletedAt && e.status === 'declined' && c.now - ts(e.declinedAt || e.updatedAt) <= 30 * DAY).map((e) => {
      const r = e.recipients.find((x: any) => x.status === 'declined');
      const d = c.driverById.get(r?.driverId || e.driverId) || c.ds.drivers.find((x) => x.name === (r?.name || e.driverName));
      const at = ts(e.declinedAt || r?.declinedAt || e.updatedAt);
      const newer = c.ds.envelopes.some((o) => o.id !== e.id && !o.deletedAt && o.status !== 'draft' && (o.driverId === e.driverId || o.driverName === e.driverName) && ts(o.createdAt) > at);
      return { e, r, d, at, done: newer || c.contactedAfter(d?.id, at, r?.phone || d?.phone) };
    }).filter((x) => !x.done);
    if (!xs.length) return [];
    const first = xs[0];
    return [mk('esign_declined', {
      scope: 'all', severity: 'critical', category: 'esign', title: `${plural(xs.length, 'offer', 'envelopes')} declined — no follow-up yet`,
      evidence: xs.slice(0, 4).map((x) => `${x.r?.name || x.e.driverName} declined “${x.e.title}” ${fmtAge(x.at, c.now)} ago — reason: “${x.e.declineReason || x.r?.declineReason || 'not given'}”.`),
      affected: xs.map((x) => (x.d ? ref('driver', x.d, `Declined: ${x.e.declineReason || x.r?.declineReason || '—'}`) : { kind: 'envelope' as const, id: x.e.id, name: x.e.title })),
      impact: 'A decline with a reason is a negotiation, not a no — a same-day call recovers many of them.',
      fix: first.d ? callFix('driver', first.d, `Call ${firstName(first.d.name)} about it`) : tasksFix('Create follow-up task', [{ kind: null, id: null, name: first.e.driverName, title: `Follow up on declined ${first.e.title}`, assignee: MY_ID, priority: 'high' }]),
      more: xs.filter((x) => x.d).length ? [tasksFix('Create follow-up tasks', xs.filter((x) => x.d).map((x) => taskFor('driver', x.d, `Follow up on declined offer — ${x.d.name} (“${x.e.declineReason || ''}”)`, { priority: 'high', due: isoDay(c.now) })))] : undefined,
      ownerId: soleOwner(xs.map((x) => (x.d ? ownerOf('driver', x.d) : ''))), fp: xs.map((x) => x.e.id),
    }, c.now)];
  } },

  { id: 'esign_expiring', category: 'esign', label: 'Envelopes expiring soon', run: (c) => {
    const xs = c.ds.envelopes.filter((e) => !e.deletedAt && isExpiringSoon(e, c.now) && activeRecipients(e).length && !(isFinite(ts(e.reminders?.lastAt)) && (c.now - ts(e.reminders.lastAt)) / HOUR < c.cfg.esign.reminderCooldownHours))
      .map((e) => ({ e, days: Math.max(0, Math.ceil((ts(e.expiresAt) - c.now) / DAY)) })).sort((a, b) => a.days - b.days);
    if (!xs.length) return [];
    return [mk('esign_expiring', {
      scope: 'all', severity: xs.some((x) => x.days <= 2) ? 'critical' : 'warning', category: 'esign', title: `${plural(xs.length, 'envelope')} expiring without a recent reminder`,
      evidence: xs.map((x) => `${x.e.title}: expires ${dayFmt(ts(x.e.expiresAt))} (${x.days} day${x.days === 1 ? '' : 's'}); waiting on ${activeRecipients(x.e).map((r: any) => r.name).join(', ')}; last reminder ${x.e.reminders?.lastAt ? fmtAge(ts(x.e.reminders.lastAt), c.now) + ' ago' : 'never'}.`),
      affected: xs.map((x) => ({ kind: 'envelope' as const, id: x.e.id, name: x.e.title, detail: `Expires in ${x.days}d` })),
      impact: 'An expired envelope has to be re-created and re-sent, restarting the signing clock.',
      fix: { label: `Send ${plural(xs.length, 'reminder')}`, actionKind: 'esignRemind', params: { envelopeIds: xs.map((x) => x.e.id) } },
      fp: xs.map((x) => x.e.id),
    }, c.now)];
  } },

  /* ── Recruiters ── */
  { id: 'team_call_volume', category: 'team', label: 'Call volume below own baseline', run: (c) => {
    const { volumeWindowDays: w, volumeBaselineDays: b, volumeDropShare, minBaselineCallsPerDay } = c.cfg.team; const out: Issue[] = [];
    for (const r of RECRUITERS) {
      const calls = c.ds.facts.calls.filter((x) => x.recruiterId === r.id && x.direction === 'outbound');
      const cur = calls.filter((x) => inRange(x.at, c.now - w * DAY, c.now + 1)), base = calls.filter((x) => inRange(x.at, c.now - (w + b) * DAY, c.now - w * DAY));
      const cpd = cur.length / w, bpd = base.length / b;
      if (bpd < minBaselineCallsPerDay || cpd >= bpd * (1 - volumeDropShare)) continue;
      const ex = [...cur, ...base].filter((x) => x.example).length;
      out.push(mk('team_call_volume', {
        scope: r.id, severity: 'warning', category: 'team', title: `${r.name}'s call volume is ${Math.round((1 - cpd / bpd) * 100)}% below normal`,
        evidence: [`${cpd.toFixed(1)} calls/day over the last ${w} days (${cur.length} calls) vs ${bpd.toFixed(1)}/day in the ${b} days before (${base.length} calls)${exNote(ex)}.`],
        affected: [{ kind: 'recruiter', id: r.id, name: r.name }],
        impact: `About ${Math.round((bpd - cpd) * w)} fewer calls this week — at the usual connect rate that is fewer conversations and applications.`,
        fix: tasksFix('Plan call blocks', [{ kind: null, id: null, name: r.name, title: `Two 45-minute call blocks today — ${r.name}`, assignee: r.id, priority: 'normal', due: isoDay(c.now) }], 'Creates a task for the recruiter; a manager can adjust it.'),
        ownerId: r.id, example: ex > 0, fp: [Math.round(cpd), Math.round(bpd)],
      }, c.now));
    }
    return out;
  } },

  { id: 'team_overdue', category: 'team', label: 'Overdue follow-ups per recruiter', run: (c) => {
    const today = startOfDay(c.now); const out: Issue[] = [];
    for (const r of RECRUITERS) {
      const items: { label: string; days: number; ref?: RecordRef }[] = [];
      for (const o of c.open) {
        if (o.owner !== r.id) continue;
        const n = nextStepOf(o.pipe, o.r); const due = ts(n?.due);
        if (n && isFinite(due) && due < today) items.push({ label: `${n.title} — ${o.r.name}`, days: Math.max(1, Math.floor((today - due) / DAY) + 1), ref: ref(pipeKind(o.pipe), o.r, `Next step: ${n.title}`) });
      }
      for (const t of c.ds.facts.tasks) {
        if (t.example || t.assignee !== r.id) continue;
        const days = taskOverdueDays(t, c.now); if (days > 0) items.push({ label: t.title, days });
      }
      if (!items.length) continue;
      items.sort((a, b) => b.days - a.days);
      const refs = items.map((x) => x.ref).filter(Boolean) as RecordRef[];
      out.push(mk('team_overdue', {
        scope: r.id, severity: items.some((x) => x.days >= c.cfg.team.overdueCriticalDays) ? 'critical' : 'warning', category: 'team', title: `${r.name} has ${plural(items.length, 'overdue follow-up')}`,
        evidence: [...items.slice(0, 4).map((x) => `${x.label} — ${x.days} day${x.days === 1 ? '' : 's'} overdue.`), `Counts open tasks and record next steps past their due date.`],
        affected: [{ kind: 'recruiter', id: r.id, name: r.name }, ...refs],
        impact: 'Overdue follow-ups are promises to drivers that were not kept.',
        fix: { label: `Notify ${firstName(r.name)} + create a focus task`, actionKind: 'notifyOwners', params: { owners: [{ id: r.id, name: r.name, count: items.length, items: items.slice(0, 6).map((x) => x.label) }] } },
        ownerId: r.id, fp: items.map((x) => x.label),
      }, c.now));
    }
    return out;
  } },

  { id: 'team_notes', category: 'team', label: 'Notes not being logged', run: (c) => {
    const w = windowsOf(c.now, c.cfg.calls.notesWindowDays); const out: Issue[] = [];
    for (const r of RECRUITERS) {
      const con = (a: number, b: number) => c.ds.facts.calls.filter((x) => x.recruiterId === r.id && x.outcome === 'connected' && inRange(x.at, a, b));
      const cur = con(...w.cur), prev = con(...w.prev);
      if (cur.length < 10 || prev.length < 10) continue;
      const rc = cur.filter((x) => x.noted).length / cur.length, rp = prev.filter((x) => x.noted).length / prev.length;
      if (rc >= c.cfg.team.notesRateMin || (rp - rc) * 100 < c.cfg.team.notesDropPts || !significant(rc, cur.length, rp, prev.length, c.cfg.stats.minZ)) continue;
      const ex = [...cur, ...prev].filter((x) => x.example).length;
      out.push(mk('team_notes', {
        scope: r.id, severity: 'warning', category: 'team', title: `${r.name} is logging notes on fewer calls`,
        evidence: [`${pct(rc)} of connected calls have notes in the last ${c.cfg.calls.notesWindowDays} days (${cur.length} calls) vs ${pct(rp)} before (${prev.length} calls)${exNote(ex)}. Target ≥ ${pct(c.cfg.team.notesRateMin)}.`],
        affected: [{ kind: 'recruiter', id: r.id, name: r.name }],
        impact: 'Call notes feed the AI call score, handoffs and the DQ conversation record.',
        fix: tasksFix('Create a reminder task', [{ kind: null, id: null, name: r.name, title: `Add notes to this week's connected calls — ${r.name}`, assignee: r.id }]),
        ownerId: r.id, example: ex > 0, fp: [Math.round(rc * 20), Math.round(rp * 20)],
      }, c.now));
    }
    return out;
  } },

  /* ── Active drivers ── */
  { id: 'drv_checkins', category: 'drivers', label: 'Missed 7/30/45/90-day check-ins', run: (c) => {
    const xs = c.ds.drivers.filter((d) => !d.archived && pipeOfDriver(d) === 'active').flatMap((d) => (d.checkIns || []).filter((ci: any) => !ci.doneAt && (c.now - ts(ci.due)) / DAY > c.cfg.active.checkInGraceDays).map((ci: any) => ({ d, ci, late: Math.floor((c.now - ts(ci.due)) / DAY) })))
      .sort((a, b) => b.late - a.late);
    if (!xs.length) return [];
    const drivers = [...new Map(xs.map((x) => [x.d.id, x.d])).values()];
    return [mk('drv_checkins', {
      scope: 'all', severity: 'critical', category: 'drivers', title: `${plural(xs.length, 'onboarding check-in')} missed`,
      evidence: xs.slice(0, 4).map((x) => `${x.d.name} — day ${x.ci.day} check-in was due ${dayFmt(ts(x.ci.due))} (${x.late} days ago).`),
      affected: xs.map((x) => ref('driver', x.d, `Day ${x.ci.day} · ${x.late}d late`)),
      impact: 'Most early quits happen in the first 90 days; the scheduled check-ins are the retention safety net.',
      fix: tasksFix(`Create ${plural(xs.length, 'check-in task')}`, xs.map((x) => taskFor('driver', x.d, `Day ${x.ci.day} check-in call — ${x.d.name}`, { priority: 'high', due: isoDay(c.now) }))),
      more: [callFix('driver', drivers[0], `Call ${firstName(drivers[0].name)}`)],
      ownerId: soleOwner(drivers.map((d) => ownerOf('driver', d))), fp: xs.map((x) => `${x.d.id}:${x.ci.day}`),
    }, c.now)];
  } },

  { id: 'drv_at_risk', category: 'drivers', label: 'At-risk drivers without a retention call', run: (c) => {
    const xs = c.ds.drivers.filter((d) => !d.archived && pipeOfDriver(d) === 'active' && (d.activeStage === ACTIVE_STAGE.AT_RISK || d.riskReason))
      .map((d) => { const since = ts(d.activeSince) || c.now; const call = ts(d.retentionCallAt); return { d, since, called: (isFinite(call) && c.now - call <= c.cfg.active.retentionCallDays * DAY) || c.contactedAfter(d.id, since, d.phone) }; })
      .filter((x) => !x.called).sort((a, b) => a.since - b.since);
    if (!xs.length) return [];
    return [mk('drv_at_risk', {
      scope: 'all', severity: 'critical', category: 'drivers', title: `${plural(xs.length, 'at-risk driver')} without a retention call`,
      evidence: xs.slice(0, 4).map((x) => `${x.d.name} — at risk (${x.d.riskReason || 'no reason'}) for ${Math.max(0, Math.floor((c.now - x.since) / DAY))} days; no retention call or contact since.${x.d.riskNote ? ` Note: “${x.d.riskNote}”` : ''}`),
      affected: xs.map((x) => ref('driver', x.d, `Risk: ${x.d.riskReason || '—'}`)),
      impact: `Replacing a driver costs a full hiring cycle; a retention call within ${c.cfg.active.retentionCallDays} days of the first warning sign is the cheapest fix.`,
      fix: xs.length === 1 ? callFix('driver', xs[0].d, `Call ${firstName(xs[0].d.name)}`) : tasksFix(`Create ${plural(xs.length, 'retention call task')}`, xs.map((x) => taskFor('driver', x.d, `Retention call — ${x.d.name} (risk: ${x.d.riskReason || 'unknown'})`, { priority: 'high', due: isoDay(c.now) }))),
      more: xs.length > 1 ? [callFix('driver', xs[0].d, `Call ${firstName(xs[0].d.name)} first`)] : undefined,
      ownerId: soleOwner(xs.map((x) => ownerOf('driver', x.d))), fp: xs.map((x) => x.d.id),
    }, c.now)];
  } },

  { id: 'drv_negative_notes', category: 'drivers', label: 'Negative words in recent notes', run: (c) => {
    const since = c.now - c.cfg.active.negativeWindowDays * DAY;
    const words = c.cfg.active.negativeWords;
    const re = new RegExp(`\\b(${words.map((w) => w.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&').replace(/ /g, '[\\s-]?')).join('|')})\\b`, 'i');
    const xs: { d: any; text: string; hit: string; at: number; by: string }[] = [];
    for (const d of c.ds.drivers) {
      if (d.archived || pipeOfDriver(d) !== 'active' || d.activeStage === ACTIVE_STAGE.AT_RISK || d.riskReason) continue;
      const notes = (d.activities || []).filter((a: any) => ['note', 'call', 'text'].includes(a.type) && a.detail && ts(a.at) >= since).map((a: any) => ({ text: String(a.detail), at: ts(a.at), by: a.user || '' }));
      for (const call of c.ds.facts.calls) if (!call.example && call.recordId === d.id && call.notes && call.at >= since) notes.push({ text: call.notes, at: call.at, by: recruiterNameOf(call.recruiterId) });
      const hit = notes.sort((a: any, b: any) => b.at - a.at).find((n: any) => re.test(n.text));
      if (hit && !c.contactedAfter(d.id, hit.at + 60e3)) xs.push({ d, text: hit.text, hit: (hit.text.match(re) || [''])[0], at: hit.at, by: hit.by });
    }
    if (!xs.length) return [];
    const reasonOf = (w: string) => (/pay|offer|competitor/i.test(w) ? 'Pay' : /home/i.test(w) ? 'Home time' : /dispatch/i.test(w) ? 'Dispatcher/communication' : 'Other');
    return [mk('drv_negative_notes', {
      scope: 'all', severity: 'warning', category: 'drivers', title: `${plural(xs.length, 'driver')} showing early churn signals`,
      evidence: [...xs.slice(0, 3).map((x) => `${x.d.name}: “${x.text.slice(0, 110)}” (${x.by || 'note'}, ${fmtAge(x.at, c.now)} ago) — mentions “${x.hit}”.`), `Scans the last ${c.cfg.active.negativeWindowDays} days of notes for: ${words.slice(0, 6).join(', ')}…`],
      affected: xs.map((x) => ref('driver', x.d, `Mentions “${x.hit}”`)),
      impact: 'Pay, home time and dispatcher complaints are the top stated quit reasons in your Inactive pipeline.',
      fix: tasksFix(`Create ${plural(xs.length, 'retention call task')}`, xs.map((x) => taskFor('driver', x.d, `Retention check-in — ${x.d.name} (mentioned “${x.hit}”)`, { priority: 'high', due: isoDay(c.now) }))),
      more: [{ label: 'Mark as at risk', actionKind: 'markAtRisk', params: { records: xs.map((x) => ({ id: x.d.id, name: x.d.name, reason: reasonOf(x.hit) })) } }],
      ownerId: soleOwner(xs.map((x) => ownerOf('driver', x.d))), fp: xs.map((x) => `${x.d.id}:${x.at}`),
    }, c.now)];
  } },

  { id: 'opp_winback', category: 'drivers', label: 'Rehire-eligible drivers not contacted', run: (c) => {
    const xs = c.ds.drivers.filter((d) => !d.archived && pipeOfDriver(d) === 'inactive' && d.rehireEligible === true && d.inactiveStage !== INACTIVE_STAGE.DNR)
      .map((d) => ({ d, last: ts(driverLastContact(d)) })).filter((x) => !isFinite(x.last) || (c.now - x.last) / DAY > c.cfg.active.winbackDays);
    if (!xs.length) return [];
    return [mk('opp_winback', {
      scope: 'all', severity: 'opportunity', category: 'drivers', title: `${plural(xs.length, 'rehire-eligible driver')} not contacted in ${c.cfg.active.winbackDays}+ days`,
      evidence: xs.map((x) => `${x.d.name} — left for “${x.d.quitReason || 'unknown'}”, last contact ${isFinite(x.last) ? fmtAge(x.last, c.now) + ' ago' : 'never'}; marked eligible for rehire.`),
      affected: xs.map((x) => ref('driver', x.d, `Left: ${x.d.quitReason || '—'}`)),
      impact: 'Former drivers already know the equipment and lanes — rehires onboard faster than new hires.',
      fix: { label: `Draft ${plural(xs.length, 'win-back text')}`, actionKind: 'smsDrafts', params: { drafts: xs.map((x) => ({ kind: 'driver', id: x.d.id, name: x.d.name, body: `Hi ${firstName(x.d.name)}, it's ${firstName(x.d.ownerName || MY_NAME)} at QuickHire. We've made changes${x.d.quitReason ? ` around ${String(x.d.quitReason).toLowerCase()}` : ''} since you left and would love to have you back. Open to a quick call this week?` })) } },
      ownerId: soleOwner(xs.map((x) => ownerOf('driver', x.d))), fp: xs.map((x) => x.d.id),
    }, c.now)];
  } },

  { id: 'opp_ready', category: 'pipeline', label: 'Ready to advance but not moved', run: (c) => {
    const xs = c.open.filter((o) => o.pipe !== 'active' && readyToAdvance(o.def, o.r, c.now)).map((o) => ({ ...o, to: nextStageOf(o.def, stageOf(o.pipe, o.r)) as string }));
    if (!xs.length) return [];
    return [mk('opp_ready', {
      scope: 'all', severity: 'opportunity', category: 'pipeline', title: `${plural(xs.length, 'record')} ready to move forward`,
      evidence: [...xs.slice(0, 4).map((x) => `${x.r.name}: every ${stageOf(x.pipe, x.r)} requirement is done — next: ${x.to}.`), 'Based on each stage’s exit checklist.'],
      affected: xs.map((x) => ref(pipeKind(x.pipe), x.r, `${stageOf(x.pipe, x.r)} → ${x.to}`)),
      impact: 'Moving ready records the same day shortens time-to-hire at no extra effort.',
      fix: { label: `Advance ${plural(xs.length, 'record')}`, actionKind: 'advance', params: { records: xs.map((x) => ({ pipe: x.pipe, id: x.r.id, name: x.r.name, from: stageOf(x.pipe, x.r), to: x.to })) }, hint: 'Each move is logged on the record timeline and can be undone from Pipelines.' },
      ownerId: soleOwner(xs.map((x) => x.owner)), fp: xs.map((x) => `${x.r.id}:${stageOf(x.pipe, x.r)}`),
    }, c.now)];
  } },

  /* ── Data & system ── */
  { id: 'data_missing_fields', category: 'data', label: 'Records missing key fields', run: (c) => {
    const q = dataQuality(c.ds);
    const gaps = q.gaps.map((g) => ({ ...g, missing: g.missing.filter((m) => m !== 'valid phone') })).filter((g) => g.missing.length);
    if (!gaps.length) return [];
    const recOf = (g: typeof gaps[number]) => (g.kind === 'lead' ? c.leadById.get(g.id) : c.driverById.get(g.id));
    return [mk('data_missing_fields', {
      scope: 'all', severity: 'opportunity', category: 'data', title: `${plural(gaps.length, 'record')} missing key fields`,
      evidence: [`Data quality ${pct(q.pct)} — ${q.filled} of ${q.total} key fields filled across open leads and drivers.`, ...gaps.slice(0, 3).map((g) => `${g.name}: no ${g.missing.join(', ')}.`)],
      affected: gaps.map((g) => ({ kind: g.kind, id: g.id, name: g.name, example: g.example, detail: `Missing ${g.missing.join(', ')}` })),
      impact: 'Missing fields break automations (email reminders, e-sign, truck assignment) and skew source/recruiter reports.',
      fix: tasksFix(`Create ${plural(gaps.length, 'cleanup task')}`, gaps.map((g) => taskFor(g.kind, recOf(g) || { id: g.id, name: g.name }, `Complete record — ${g.name} (missing ${g.missing.join(', ')})`))),
      fp: gaps.map((g) => `${g.id}:${g.missing.join()}`),
    }, c.now)];
  } },

  { id: 'data_phone', category: 'data', label: 'Phone integration in demo mode / not connected', run: (c) => {
    const p = c.ds.phone;
    if (p.mode === 'ringcentral' && p.status !== 'error') return [];
    const week = c.ds.phoneHistory.filter((x) => x && c.now - ts(x.startedAt) <= 7 * DAY).length;
    return [mk('data_phone', {
      scope: p.mode, severity: p.mode === 'ringcentral' ? 'critical' : 'warning', category: 'data',
      title: p.mode === 'ringcentral' ? 'RingCentral phone failed to load' : 'Phone is in demo mode — calls are simulated',
      evidence: p.mode === 'ringcentral' ? [`RingCentral reported: ${p.error || 'unknown error'}.`] : ['No RingCentral Client ID is configured, so the in-app phone uses the demo softphone.', `${plural(week, 'call')} logged through the in-app phone in the last 7 days were not placed on a real line or recorded.`],
      affected: [], impact: 'Call volume, connect rate and recordings in these reports only become real once calls go through RingCentral.',
      fix: { label: 'Open phone settings', actionKind: 'openSettings', params: { section: 'ringcentral' } }, fp: [p.mode, p.status],
    }, c.now)];
  } },

  { id: 'data_tasks_overdue', category: 'data', label: 'Tasks overdue across the team', run: (c) => {
    const xs = c.ds.facts.tasks.filter((t) => !t.example && taskOverdueDays(t, c.now) > 0);
    if (xs.length < c.cfg.data.tasksOverdueMin) return [];
    const by: Record<string, string[]> = {}; xs.forEach((t) => { (by[t.assignee] = by[t.assignee] || []).push(t.title); });
    return [mk('data_tasks_overdue', {
      scope: 'all', severity: xs.length >= c.cfg.data.tasksOverdueMin * 3 ? 'critical' : 'warning', category: 'data', title: `${plural(xs.length, 'task')} overdue across the team`,
      evidence: [`${Object.entries(by).map(([k, v]) => `${recruiterNameOf(k)} ${v.length}`).join(' · ')}.`, `Oldest: ${xs.slice().sort((a, b) => taskOverdueDays(b, c.now) - taskOverdueDays(a, c.now)).slice(0, 2).map((t) => `${t.title} (${taskOverdueDays(t, c.now)}d)`).join(', ')}.`],
      affected: [], impact: 'Overdue tasks hide real work and make the Tasks list untrustworthy.',
      fix: { label: 'Notify owners', actionKind: 'notifyOwners', params: { owners: Object.entries(by).map(([id, items]) => ({ id, name: recruiterNameOf(id), count: items.length, items: items.slice(0, 6) })) } },
      fp: xs.map((t) => t.id),
    }, c.now)];
  } },
];
export { RULES };

const SEV_RANK: Record<Severity, number> = { critical: 0, warning: 1, opportunity: 2 };
/** Run every rule; a rule that throws is skipped (and reported) instead of breaking the page. */
export function runRules(ds: Dataset, cfg: Thresholds = THRESHOLDS, onError?: (ruleId: string, e: unknown) => void): Issue[] {
  let c: Ctx;
  try { c = makeCtx(ds, cfg); } catch (e) { onError?.('context', e); return []; }
  const out: Issue[] = [];
  for (const r of RULES) { try { out.push(...r.run(c)); } catch (e) { onError?.(r.id, e); } }
  return out.sort((a, b) => SEV_RANK[a.severity] - SEV_RANK[b.severity] || b.affected.length - a.affected.length || a.title.localeCompare(b.title));
}
export const ruleById = (id: string) => RULES.find((r) => r.id === id);
export { isTaskDone };
