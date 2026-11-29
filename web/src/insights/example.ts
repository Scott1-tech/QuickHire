/* Example baseline history — clearly labelled "Example data" everywhere it is
   shown. A new workspace has days of activity, not months, so trend rules
   (connect rate vs last week, hires vs last month, source quality) would have
   nothing to compare against. These synthetic facts give the demo a meaningful
   baseline; every one carries `example: true`, the UI marks each number that
   uses them, and the "Example history" switch removes them entirely.

   The generator is deterministic per calendar day (seeded PRNG), so numbers do
   not jump around between reloads. It only produces events older than the last
   24 hours so recency rules (uncontacted leads, missed calls) always run on real
   data. The built-in story: Ad-campaign lead quality fell in the last 14 days,
   Sam Pike's call volume dropped this week, Dana Reed's connect and note rates
   dropped this week, Nina Patel's SMS reply rate dropped — and hires are pacing
   behind last month, mostly from fewer Ad-campaign hires. */
import type { CallFact, Facts, HireFact, LeadFact, NoteFact, OfferFact, SmsFact, TaskFact } from './types';
import { DAY, HOUR, MIN, daysInMonth, hash, prevMonthStart, prng, startOfDay, startOfMonth } from './util';

const RECRUITERS = ['NP', 'DR', 'SP'];
const SOURCES: [string, number][] = [['website', 3], ['ad', 3.4], ['referral', 1.2], ['anna', 2], ['manual', 0.5]];
const STATES: [string, number][] = [['TX', 0.45], ['FL', 0.17], ['GA', 0.15], ['OK', 0.12], ['IL', 0.11]];
const CARRIERS: [string, number][] = [['GRAND ONE LLC', 0.65], ['DT NATIONAL', 0.35]];

function pick<T>(r: () => number, xs: [T, number][]): T {
  const total = xs.reduce((s, x) => s + x[1], 0); let u = r() * total;
  for (const [v, w] of xs) { u -= w; if (u <= 0) return v; }
  return xs[xs.length - 1][0];
}
const count = (r: () => number, mean: number) => Math.max(0, Math.floor(mean + (r() - 0.5) * Math.max(1, mean * 0.5) + 0.5));
const isWeekend = (t: number) => { const d = new Date(t).getDay(); return d === 0 || d === 6; };

/** Lead quality per source; Ad campaign quality falls inside the last 14 days. */
const QUALIFIED: Record<string, number> = { website: 0.36, ad: 0.46, referral: 0.55, anna: 0.4, manual: 0.3 };
const FIRST_CONTACT: Record<string, [number, number]> = { NP: [2, 12], DR: [4, 22], SP: [18, 85] };

const NOTE_TEMPLATES = {
  full: ['Confirmed CDL-A, 4 yrs OTR experience. Explained $0.62/mi pay + home time. Next step: send application today.', 'Asked about CDL class and years of experience; walked through pay and benefits. Scheduled follow-up call tomorrow.', 'Has CDL-A with 6 years experience. Reviewed weekly pay. Will send documents — follow up Friday.'],
  partial: ['Interested in regional. Asked about pay, will think about it.', 'Driver has CDL-A. Call back later.', 'Talked through the role.'],
  thin: ['Left info', 'Spoke briefly', 'OK'],
};

export function exampleFacts(now: number): Facts {
  const today = startOfDay(now);
  const leads: LeadFact[] = []; const hires: HireFact[] = []; const offers: OfferFact[] = [];
  const calls: CallFact[] = []; const sms: SmsFact[] = []; const notes: NoteFact[] = []; const tasks: TaskFact[] = [];
  const cutoff = now - DAY;

  /* leads — 56 days */
  for (let k = 56; k >= 1; k--) {
    const day = today - k * DAY;
    const r = prng(hash(`leads:${day}`));
    const wk = isWeekend(day) ? 0.4 : 1;
    for (const [src, base] of SOURCES) {
      if (src === 'website' && k <= 1) continue; // website form goes quiet (real leads decide recency)
      const n = count(r, base * wk);
      for (let i = 0; i < n; i++) {
        const createdAt = day + (8 + r() * 10) * HOUR;
        if (createdAt > cutoff) continue;
        const owner = pick(r, [['NP', 0.4], ['DR', 0.35], ['SP', 0.25]]);
        const [lo, hi] = FIRST_CONTACT[owner];
        const contacted = r() > 0.07;
        const reached = contacted && r() < 0.72;
        const q = src === 'ad' && k <= 14 ? 0.2 : QUALIFIED[src];
        const qualified = reached && r() < q / 0.72;
        const converted = qualified && r() < 0.6;
        leads.push({
          id: `ex_lead_${day}_${src}_${i}`, name: 'Example lead', createdAt, source: src, ownerId: owner, state: pick(r, STATES), carrier: pick(r, CARRIERS),
          position: r() < 0.85 ? 'Company Driver' : 'Owner Operator', firstContactMin: contacted ? Math.round(lo + (hi - lo) * r() * r() * 1.6) : null,
          reached, qualified, converted, convertedAt: converted ? Math.min(cutoff, createdAt + (1 + r() * 5) * DAY) : null, lost: reached && !qualified && r() < 0.5, example: true,
        });
      }
    }
  }

  /* hires — two full previous months + the current month (pacing behind) */
  const SRC = {
    prev2: ['ad', 'referral', 'website', 'ad', 'anna', 'ad', 'website', 'referral', 'ad', 'anna', 'manual'],
    prev: ['ad', 'ad', 'referral', 'website', 'ad', 'anna', 'ad', 'website', 'referral', 'ad', 'anna', 'manual'],
    cur: ['referral', 'website', 'anna', 'referral', 'ad', 'website', 'anna', 'referral', 'manual', 'website', 'ad', 'anna'],
  };
  const REC = {
    prev2: ['NP', 'DR', 'SP', 'NP', 'DR', 'SP', 'NP', 'SP', 'DR', 'NP', 'DR'],
    prev: ['SP', 'NP', 'DR', 'SP', 'NP', 'DR', 'SP', 'NP', 'DR', 'SP', 'NP', 'DR'],
    cur: ['NP', 'SP', 'DR', 'NP', 'SP', 'DR', 'NP', 'DR', 'NP', 'SP', 'DR', 'NP'],
  };
  const monthHires = (key: 'prev2' | 'prev' | 'cur', start: number, n: number, span: number) => {
    const r = prng(hash(`hires:${key}:${start}`));
    for (let i = 0; i < n; i++) {
      const at = start + ((i + 0.5) / n) * span * DAY + (9 + r() * 7) * HOUR;
      if (at > cutoff) continue;
      const states = ['TX', 'TX', 'FL', 'GA', 'TX', 'OK', 'IL', 'TX', 'GA', 'FL', 'TX', 'OK'];
      hires.push({ id: `ex_hire_${key}_${i}`, name: `Example hire ${i + 1}`, at, recruiterId: REC[key][i % REC[key].length], source: SRC[key][i % SRC[key].length], carrier: i % 3 === 2 ? 'DT NATIONAL' : 'GRAND ONE LLC', position: i % 6 === 5 ? 'Owner Operator' : 'Company Driver', state: states[i % states.length], daysToHire: 9 + Math.round(r() * 9), example: true });
    }
  };
  const m0 = startOfMonth(now), m1 = prevMonthStart(now), m2 = prevMonthStart(m1);
  monthHires('prev2', m2, 11, daysInMonth(m2));
  monthHires('prev', m1, 12, daysInMonth(m1));
  const elapsed = Math.max(0, (today - m0) / DAY);
  monthHires('cur', m0, Math.round(12 * 0.55 * (elapsed / daysInMonth(now))), Math.max(1, elapsed));
  // offers: every example hire accepted; a few declines (two this month)
  for (const h of hires) offers.push({ id: `ex_offer_${h.id}`, at: h.at - 2 * DAY, recruiterId: h.recruiterId, accepted: true, example: true });
  [[m1 + 6 * DAY, 'NP'], [m1 + 19 * DAY, 'DR'], [m0 + 3 * DAY, 'SP'], [m0 + 11 * DAY, 'DR']].forEach(([at, rid], i) => { if ((at as number) < cutoff) offers.push({ id: `ex_offer_decline_${i}`, at: at as number, recruiterId: rid as string, accepted: false, example: true }); });

  /* calls, texts, notes, tasks — 35 days per recruiter */
  for (let k = 35; k >= 1; k--) {
    const day = today - k * DAY;
    const thisWeek = k <= 7;
    const wk = isWeekend(day) ? 0.3 : 1;
    for (const rid of RECRUITERS) {
      const r = prng(hash(`calls:${day}:${rid}`));
      const base = { NP: 22, DR: 18, SP: 16 }[rid]! * (rid === 'SP' && thisWeek ? 0.55 : 1);
      const connectP = rid === 'DR' ? (thisWeek ? 0.17 : 0.4) : rid === 'NP' ? 0.36 : 0.33;
      const noteP = rid === 'DR' ? (thisWeek ? 0.45 : 0.82) : rid === 'NP' ? 0.88 : 0.72;
      const quality = rid === 'NP' ? 'full' : rid === 'DR' ? 'partial' : 'thin';
      const n = count(r, base * wk);
      for (let i = 0; i < n; i++) {
        const at = day + (8 + r() * 9) * HOUR;
        if (at > cutoff) continue;
        const connected = r() < connectP;
        const noted = connected && r() < noteP;
        const bank = NOTE_TEMPLATES[r() < 0.7 ? quality : 'partial'];
        const text = noted ? bank[Math.floor(r() * bank.length)] : '';
        calls.push({ id: `ex_call_${day}_${rid}_${i}`, at, direction: 'outbound', recruiterId: rid, outcome: connected ? 'connected' : r() < 0.5 ? 'voicemail' : 'no_answer', talkSec: connected ? Math.round(150 + r() * 330) : Math.round(r() * 25), noted, notes: text, recordKind: null, recordId: null, name: 'Example driver', number: '', source: pick(r, SOURCES.map(([s, w]) => [s, w] as [string, number])), carrier: pick(r, CARRIERS), position: 'Company Driver', state: pick(r, STATES), origin: 'example', example: true });
      }
      // one missed inbound call per working day, returned after the recruiter's usual delay
      if (wk === 1) {
        const at = day + (10 + r() * 6) * HOUR;
        const delay = ({ NP: 9, DR: 14, SP: 38 } as Record<string, number>)[rid] * (0.6 + r() * 0.8);
        const rec = `ex_rec_${day}_${rid}`;
        if (at + delay * MIN < cutoff) {
          calls.push({ id: `ex_missed_${day}_${rid}`, at, direction: 'inbound', recruiterId: rid, outcome: 'missed', talkSec: 0, noted: false, notes: '', recordKind: null, recordId: rec, name: 'Example driver', number: '', source: 'unknown', carrier: 'Unknown', position: 'Company Driver', state: 'Unknown', origin: 'example', example: true });
          calls.push({ id: `ex_callback_${day}_${rid}`, at: at + delay * MIN, direction: 'outbound', recruiterId: rid, outcome: 'connected', talkSec: 200, noted: true, notes: 'Returned missed call — answered questions about pay and next step.', recordKind: null, recordId: rec, name: 'Example driver', number: '', source: 'unknown', carrier: 'Unknown', position: 'Company Driver', state: 'Unknown', origin: 'example', example: true });
        }
      }
      const replyP = rid === 'NP' ? (thisWeek ? 0.24 : 0.46) : rid === 'DR' ? 0.4 : 0.37;
      const ns = count(r, ({ NP: 10, DR: 8, SP: 7 } as Record<string, number>)[rid] * wk);
      for (let i = 0; i < ns; i++) {
        const at = day + (8 + r() * 10) * HOUR; if (at > cutoff) continue;
        sms.push({ id: `ex_sms_${day}_${rid}_${i}`, at, direction: 'outbound', recruiterId: rid, recordId: null, name: 'Example driver', failed: r() < 0.02, replied: r() < replyP, example: true });
      }
      const nn = count(r, ({ NP: 4, DR: thisWeek ? 1.5 : 3.5, SP: 2.5 } as Record<string, number>)[rid] * wk);
      for (let i = 0; i < nn; i++) { const at = day + (9 + r() * 8) * HOUR; if (at < cutoff) notes.push({ id: `ex_note_${day}_${rid}_${i}`, at, recruiterId: rid, recordId: null, text: 'Example note', example: true }); }
      const nt = count(r, ({ NP: 5, DR: 4, SP: 3 } as Record<string, number>)[rid] * wk);
      for (let i = 0; i < nt; i++) { const at = day + (9 + r() * 8) * HOUR; if (at < cutoff) tasks.push({ id: `ex_task_${day}_${rid}_${i}`, title: 'Example task', assignee: rid, due: null, status: 'complete', related: null, tags: ['Follow-up'], doneAt: at, example: true }); }
    }
  }
  return { leads, hires, offers, calls, sms, notes, tasks };
}

/** Example monthly spend per source (used for cost-per-hire until a real
    spend is entered on the Goals tab). */
export const EXAMPLE_SPEND: Record<string, number> = { ad: 4800, website: 650, referral: 1500, anna: 900, manual: 0 };
