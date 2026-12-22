
/* Lead quality: how promising a driver is, and why. Pure rules, shared by the pipelines, the phone and Insights.
   Only job-related facts count. Something we don't know never counts against a driver. */
import { normalizePhone } from '../phone/number';

export const QUALITY = ['High quality', 'Medium quality', 'Low quality', 'Not enough info'] as const;
export const QUALITY_META: Record<string, { color: string; bg: string }> = {
  'High quality': { color: '#248A3D', bg: 'rgba(48,209,88,0.14)' }, 'Medium quality': { color: '#A05A00', bg: 'rgba(255,159,10,0.16)' },
  'Low quality': { color: '#C62820', bg: 'rgba(255,69,58,0.12)' }, 'Not enough info': { color: '#6E6E73', bg: '#F2F2F7' },
};

/* Lead quality: how promising a driver is, and why. Pure rules, shared by the board, the lead page and Insights.
   Only job-related facts count. Something we don't know never counts against a driver. */
import { normalizePhone } from '../phone/number';

const canDial = (p: string) => normalizePhone(p || '').dialable;

export const QUALITY = ['High quality', 'Medium quality', 'Low quality', 'Not enough info'] as const;

export type QualityLabel = typeof QUALITY[number];
export type Quality = { score: number; label: QualityLabel; reasons: { text: string; points: number }[]; missing: string[] };

export function licenseClass(l: any): 'A' | 'B' | 'C' | 'none' | '' {
  const s = (l.licenseType || '').trim();
  if (/^(none|no cdl)$/i.test(s)) return 'none';
  return (s.match(/\b([ABC])$/i)?.[1]?.toUpperCase() || '') as any;
}

export function rateLead(l: any): Quality {
  const reasons: Quality['reasons'] = []; const missing: string[] = [];
  const add = (text: string, points: number) => { reasons.push({ text, points }); };
  const cls = licenseClass(l); const years = l.experienceYears; const sc = l.screening || {};
  const talk = (l.activities || []).filter((a: any) => a.type === 'comm');

  if (cls === 'A') add('Class A license', 15); else if (cls === 'B') add('Class B license', 5);
  else if (cls === 'C') add('Class C license only', -15); else if (cls === 'none') add('No CDL', -40); else missing.push('license');
  if (years == null) missing.push('experience');
  else if (years >= 3) add(`${years} years of experience`, 15); else if (years >= 1) add(`${years} ${years === 1 ? 'year' : 'years'} of experience`, 8); else add('Under 1 year of experience', -10);

  if (l.availability === 'immediate') add('Can start now', 8); else if (l.availability === '2weeks') add('Can start in 2 weeks', 5); else if (!l.availability || l.availability === 'unknown') missing.push('start date');

  if (l.availability === 'immediate') add('Can start now', 8); else if (l.availability === '2weeks') add('Can start in 2 weeks', 5); else if (!l.availability) missing.push('start date');

  if (l.interest === 'high') add('High interest', 10); else if (l.interest === 'medium') add('Some interest', 4); else if (l.interest === 'low') add('Low interest', -15);
  if (sc.accidents === 'None') add('No accidents in 3 years', 6); else if (sc.accidents === '1') add('1 accident in 3 years', -5); else if (sc.accidents === '2+') add('2 or more accidents in 3 years', -20); else missing.push('accidents');
  if (sc.cdlValid === true) add('License check passed', 5); else if (sc.cdlValid === false) add('License check failed', -40);
  if (sc.mvrClear === true) add('Driving record is clear', 5); else if (sc.mvrClear === false) add('Problem on driving record', -20);
  if (sc.medical === false) add('Medical check failed', -20);
  if (talk.some((a: any) => a.direction === 'inbound')) add('Got in touch with you', 8);
  else { const tries = talk.filter((a: any) => a.direction === 'outbound' && /no.?answer|voicemail|busy/i.test(a.outcome || '')).length; if (tries >= 3) add(`No answer after ${tries} tries`, -15); }

  let score = Math.max(0, Math.min(100, 50 + reasons.reduce((s, r) => s + r.points, 0)));
  // These outweigh everything else: the driver can't be contacted, or can't do the job.
  const stop = (text: string) => { score = Math.min(score, 20); add(text, -100); };

  if (l.consent?.doNotContact) stop('Do-Not-Contact'); else if (!normalizePhone(l.phone).dialable && !l.email) stop('No working phone number or email');

  if (l.consent?.doNotContact) stop('Do-Not-Contact'); else if (!canDial(l.phone) && !l.email) stop('No working phone number or email');

  if (cls === 'none' || sc.cdlValid === false) score = Math.min(score, 20);

  // A clear problem is enough for "low"; otherwise wait until license and experience are known.
  const known = cls !== '' && years != null;
  const label: QualityLabel = score < 50 ? 'Low quality' : !known ? 'Not enough info' : score >= 75 ? 'High quality' : 'Medium quality';
  return { score, label, reasons: reasons.sort((a, b) => Math.abs(b.points) - Math.abs(a.points)), missing };
}

/** What the answers from a screening call say about the lead. Newer answers win, but "3+ yrs" never erases an exact 8. */
export function fromScreening(l: any, answers: Record<string, string>): any {
  const patch: any = {};
  if (answers.cdl) patch.licenseType = answers.cdl === 'None' ? 'No CDL' : answers.cdl;
  if (answers.years) {
    const [min, max] = answers.years.startsWith('Under') ? [0, 1] : answers.years.startsWith('1') ? [1, 3] : [3, Infinity];
    if (l.experienceYears == null || l.experienceYears < min || l.experienceYears >= max) patch.experienceYears = min;
  }
  if (answers.start) patch.availability = answers.start === 'Now' ? 'immediate' : answers.start === '2 weeks' ? '2weeks' : 'later';
  if (answers.accidents) patch.screening = { ...l.screening, accidents: answers.accidents };
  return patch;
}
