/* Everything a card can show. Each team picks which lines appear, and in what
   order, under Customize → Card fields. */
import { T } from '../tasks/lib';
import { SOURCES } from '../recruit/store';

import { QUALITY_META, rateLead } from '../recruit/quality';

import { rateLead } from '../recruit/quality';

import { ACTIVE_STAGE, HIRING_STAGE, PipeKey, recruiterName } from './stages';
import {
  docsProgress, daysBetween, esignStatus, fmtDay, fmtDuration, fmtShortAgo, lastContactOf, leadAttempts, nextCheckIn, ownerOf, speedToLeadMin, tenureDays,
} from './lifecycle';
import { CustomField, pipeCfg } from './config';

export interface CardValue { text: string; color?: string; bar?: number }
export interface CardField { key: string; label: string; get: (r: any, now: number) => CardValue | null }
const RED = '#C62820', AMBER = '#A05A00', GREEN = '#248A3D';
const v = (x: any, color?: string): CardValue | null => (x == null || x === '' ? null : { text: String(x), color });
const f = (key: string, label: string, get: CardField['get']): CardField => ({ key, label, get });
const pipeShared = (pipe: PipeKey) => [
  f('phone', 'Phone', (r) => v(r.phone)), f('email', 'Email', (r) => v(r.email)),
  f('carrier', 'Carrier', (r) => v(r.carrier)), f('lane', 'Lane', (r) => v(r.lane)), f('location', 'Location', (r) => v(r.location || r.address)),
  f('experience', 'Experience', (r) => (r.experienceYears == null ? null : v(`${r.experienceYears} yr${+r.experienceYears === 1 ? '' : 's'}`))),
  f('score', 'Fit score', (r) => (r.score == null ? null : v(r.score, +r.score >= 85 ? GREEN : undefined))),
  f('owner', 'Responsible', (r) => pipe === 'leads' && !r.ownerId ? v('No one yet', AMBER) : v(recruiterName(ownerOf(pipe, r)))),
  f('contact', 'Last contact', (r, now) => { const c = lastContactOf(pipe, r); return c ? v(fmtShortAgo(c, now)) : v('None yet', T.faint); }),
];
const docs = f('docs', 'Documents', (r) => { const d = docsProgress(r); return d.total ? { text: `${d.have} of ${d.total}`, color: d.have === d.total ? GREEN : undefined, bar: d.have / d.total } : null; });

const BUILT_IN: Record<PipeKey, CardField[]> = {
  leads: [
    f('source', 'Source', (r) => v(SOURCES.find((s) => s.key === r.source)?.label || r.source)),
    f('speed', 'First contact', (r, now) => {
      const s = speedToLeadMin(r); if (s != null) return v(`in ${fmtDuration(s)}`, s <= 15 ? GREEN : s <= 60 ? AMBER : RED);
      const m = (now - +new Date(r.createdAt)) / 6e4; return v(`waiting ${fmtDuration(m)}`, m > 60 ? RED : m > 5 ? AMBER : undefined);
    }),
    f('quality', 'Lead quality', (r) => { const q = rateLead(r); return v(q.label === 'Not enough info' ? 'Not enough info' : q.label.replace(' quality', ''), q.label === 'High quality' ? GREEN : q.label === 'Low quality' ? RED : q.label === 'Medium quality' ? undefined : T.faint); }),
    f('attempts', 'Attempts', (r) => v(leadAttempts(r))),
    f('quality', 'Quality', (r) => { const q = rateLead(r); return v(q.label, QUALITY_META[q.label].color); }),
    f('license', 'License', (r) => v(r.licenseType)),
  ],
  hiring: [
    docs,
    f('missing', 'Missing', (r) => v((r.documents || []).find((x: any) => x.required && x.status === 'missing')?.name, RED)),
    f('esign', 'E-sign', (r) => { const s = esignStatus(r); const late = [HIRING_STAGE.OFFER, HIRING_STAGE.ORIENTATION, HIRING_STAGE.HIRED].includes(r.stage); return s === 'none' && !late ? null : v({ none: 'Not sent', sent: 'Sent', viewed: 'Viewed', completed: 'Signed' }[s], s === 'completed' ? GREEN : undefined); }),
    f('rehire', 'Rehire', (r) => (r.reapplyCount > 0 ? v(`#${r.reapplyCount}`) : null)),
    f('truck', 'Truck', (r) => (r.truckNo ? v(`Unit ${r.truckNo}`) : null)),
  ],
  active: [
    f('truck', 'Truck', (r) => v(r.truckNo ? `Unit ${r.truckNo}` : 'Not assigned', r.truckNo ? undefined : AMBER)),
    f('tenure', 'Tenure', (r, now) => { const t = tenureDays(r, now); return t == null ? null : v(r.activeStage === ACTIVE_STAGE.FIRST90 ? `Day ${t} of 90` : `${t} days`); }),
    f('checkin', 'Check-in', (r, now) => {
      const n = r.activeStage === ACTIVE_STAGE.FIRST90 ? nextCheckIn(r) : null;
      if (n) { const d = Math.ceil((+new Date(n.due) - now) / 864e5); return v(`Day ${n.day}, ${d < 0 ? `${-d}d overdue` : d === 0 ? 'today' : `in ${d}d`}`, d < 0 ? RED : undefined); }
      return r.lastCheckIn ? v(fmtShortAgo(r.lastCheckIn, now), daysBetween(r.lastCheckIn, now) > 30 ? RED : undefined) : v('None yet', AMBER);
    }),
    f('risk', 'Risk', (r) => v(r.riskReason, RED)),
    f('return', 'Returns', (r) => (r.activeStage === ACTIVE_STAGE.LEAVE ? v(r.returnDate ? fmtDay(r.returnDate) : 'Date not set', r.returnDate ? undefined : AMBER) : null)),
  ],
  inactive: [
    f('reason', 'Left because', (r) => v(r.quitReason || 'Not recorded', r.quitReason ? undefined : AMBER)),
    f('since', 'Inactive since', (r) => (r.inactiveSince ? v(fmtDay(r.inactiveSince)) : null)),
    f('eligible', 'Rehire', (r) => (r.rehireEligible === true ? v('Eligible', GREEN) : r.rehireEligible === false ? v('Not eligible', RED) : v('Not reviewed', AMBER))),
  ],
};
const DEFAULTS: Record<PipeKey, string[]> = {

  leads: ['source', 'quality', 'speed', 'attempts', 'location'],

  leads: ['source', 'quality', 'speed', 'location'],

  hiring: ['docs', 'missing', 'esign', 'carrier'],
  active: ['truck', 'tenure', 'checkin', 'risk'],
  inactive: ['reason', 'since', 'eligible', 'contact'],
};
export function customValue(c: CustomField, r: any): string {
  const x = r.custom?.[c.id]; if (x == null || x === '') return '';
  return c.type === 'date' ? fmtDay(x + 'T12:00:00') : c.type === 'yesno' ? (x === 'yes' ? 'Yes' : 'No') : String(x);
}
/** All fields a pipeline can show, custom ones last. */
export function fieldCatalog(pipe: PipeKey, id: string): CardField[] {
  const own = BUILT_IN[pipe]; const have = new Set(own.map((x) => x.key));
  return [...own, ...pipeShared(pipe).filter((x) => !have.has(x.key)), ...(pipeCfg(id).custom || []).map((c) => f(c.id, c.label, (r) => v(customValue(c, r))))];
}
export const shownFields = (pipe: PipeKey, id: string): string[] => pipeCfg(id).fields || DEFAULTS[pipe];
export function cardLines(pipe: PipeKey, id: string, r: any, now: number) {
  const cat = new Map(fieldCatalog(pipe, id).map((x) => [x.key, x]));
  return shownFields(pipe, id).flatMap((k) => { const d = cat.get(k); const x = d?.get(r, now); return d && x ? [{ key: k, label: d.label, ...x }] : []; });
}
