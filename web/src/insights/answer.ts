/* "Ask Anna" — deterministic local answer engine over the computed metrics.
   Intent matching for the common questions (drops / root cause, best / worst
   source, recruiter comparison, overdue, at-risk, goal pacing, speed, issues);
   every answer carries the numbers it is based on. The backend AI (when
   available) rewrites the text from the same compact summary; the chart and
   record list always come from here. */
import { RECRUITERS } from '../pipes/stages';
import { pipeOfDriver } from '../pipes/lifecycle';
import { explain, pacing, sourceTable, scorecards, leaderboard, speedToLead, METRICS, DIMENSIONS, fmtValue, type MetricKey, type Fmt, type RootCause } from './metrics';
import type { Dataset, Issue, RecordRef } from './types';
import { DAY, fmtMinutes, monthLabel, pct, plural, recruiterNameOf } from './util';

export type Intent = 'drop' | 'source' | 'recruiters' | 'overdue' | 'at_risk' | 'goal' | 'speed' | 'issues' | 'help';
export interface AnswerChart { title: string; fmt: Fmt | 'usd'; rows: { label: string; value: number | null; prev?: number | null; highlight?: boolean }[]; legend?: [string, string] }
export interface AnswerItem { label: string; detail?: string; severity?: string }
export interface Answer {
  intent: Intent; title: string; text: string; chart?: AnswerChart; records?: RecordRef[]; items?: AnswerItem[];
  evidence: string[]; example: boolean; suggestions: string[];
}
export interface AnswerCtx { ds: Dataset; issues: Issue[]; goal: number; spend: Record<string, number>; now: number }

export const SUGGESTED = ['Why did hires drop this month?', 'Which source gives the cheapest hires?', 'Who has overdue follow-ups?', 'Are we on track for our hiring goal?', 'Which drivers are at risk?', 'How does the team compare this week?'];

const has = (q: string, re: RegExp) => re.test(q);
export function classify(question: string): { intent: Intent; metric?: MetricKey; recruiter?: string } {
  const q = ` ${question.toLowerCase()} `;
  const recruiter = RECRUITERS.find((r) => q.includes(r.name.toLowerCase()) || q.includes(` ${r.name.split(' ')[0].toLowerCase()} `) || q.includes(` ${r.name.split(' ')[0].toLowerCase()}'s`))?.id;
  const metric: MetricKey | undefined = has(q, /qualif|quality/) ? 'qualified' : has(q, /connect|pick(ing)? up|answer rate|reach rate/) ? 'connect' : has(q, /hire|hiring/) ? 'hires' : undefined;
  if (has(q, /overdue|follow[- ]?ups?|past due|late tasks|behind on/)) return { intent: 'overdue', recruiter };
  if (has(q, /\b(risk|quit|quitting|churn|retention|leaving|unhappy|turnover)\b/)) return { intent: 'at_risk', recruiter };
  if (has(q, /\b(goal|target|pac(e|ing)|on track|month[- ]end|projection|projected|forecast)\b/)) return { intent: 'goal', recruiter };
  if (has(q, /\b(sources?|channels?|campaigns?|cheap(est)?|cost|spend|roi|per hire)\b/)) return { intent: 'source', metric, recruiter };
  if (has(q, /\b(why|drop(ped)?|down|fell|fall(ing)?|declin(e|ed|ing)|decreas(e|ed)|lower|worse|slump)\b/)) return { intent: 'drop', metric: metric || 'hires', recruiter };
  if (has(q, /speed|first call|response time|how fast|slow to call/)) return { intent: 'speed', recruiter };
  if (recruiter || has(q, /\b(recruiters?|team|who is|who's|compare|leaderboard|performance|top performer|best)\b/)) return { intent: 'recruiters', recruiter };
  if (has(q, /\b(problems?|issues?|wrong|attention|today|priorit(y|ies)|fix|focus)\b/)) return { intent: 'issues', recruiter };
  return { intent: 'help', recruiter };
}

const usd = (n: number | null) => (n == null ? '—' : `$${Math.round(n).toLocaleString('en-US')}`);
const signed = (n: number) => (n > 0 ? `+${n}` : `${n}`);

function dropAnswer(c: AnswerCtx, metric: MetricKey): Answer {
  const m = METRICS.find((x) => x.key === metric)!;
  const rc: RootCause = explain(c.ds.facts, metric, c.now);
  const fmt: Fmt = rc.kind === 'count' ? 'int' : 'pct';
  const v = (x: number | null) => fmtValue(x, fmt);
  const example = rc.cur.ex + rc.prev.ex > 0;
  const dimLabel = DIMENSIONS.find((d) => d.key === rc.dim)?.label.toLowerCase() || rc.dim;
  const evidence = [`${m.label}: ${m.period}.`, `Sample: ${rc.cur.n} this period, ${rc.prev.n} previous${example ? ' · includes example data' : ''}.`];
  if (rc.delta == null) return { intent: 'drop', title: `${m.label}: not enough data`, text: `There isn't enough ${m.label.toLowerCase()} data in both periods to compare yet.`, evidence, example, suggestions: SUGGESTED.slice(1, 4) };
  const dir = rc.delta < 0 ? 'down' : rc.delta > 0 ? 'up' : 'flat';
  const deltaTxt = rc.kind === 'count' ? signed(Math.round(rc.delta)) : `${signed(Math.round(rc.delta * 100))} pts`;
  let text = `${m.label} ${dir === 'flat' ? 'are flat' : `are ${dir}`}: ${v(rc.cur.v)} vs ${v(rc.prev.v)} (${deltaTxt}; ${m.period.toLowerCase()}).`;
  if (rc.top) {
    const second = rc.segments.find((s) => s !== rc.top && Math.sign(s.contribution) === Math.sign(rc.delta as number));
    text += ` The biggest factor is ${dimLabel} — ${rc.top.label}: ${v(rc.top.prev)} → ${v(rc.top.cur)}, which explains ${Math.min(100, Math.round((rc.topShare || 0) * 100))}% of the change.`;
    if (second) text += ` Next: ${second.label} (${v(second.prev)} → ${v(second.cur)}).`;
    if (metric === 'hires' && rc.top.key === 'ad') {
      const q = explain(c.ds.facts, 'qualified', c.now);
      const adq = q.dim === 'source' ? q.segments.find((s) => s.key === 'ad') : null;
      if (adq) text += ` Upstream, Ad campaign leads qualified at ${pct(adq.cur)} in the last 14 days vs ${pct(adq.prev)} before.`;
    }
  } else if (dir === 'down') text += ' No single segment explains most of the change — the drop is spread across sources and recruiters.';
  return {
    intent: 'drop', title: `Why ${m.label.toLowerCase()} ${dir === 'down' ? 'dropped' : dir === 'up' ? 'rose' : 'held'}`, text, evidence, example,
    chart: { title: `${m.label} by ${dimLabel}`, fmt, legend: ['This period', 'Previous period'], rows: rc.segments.slice(0, 6).map((s) => ({ label: s.label, value: s.cur, prev: s.prev, highlight: s === rc.top })) },
    suggestions: ['Which source gives the cheapest hires?', 'Are we on track for our hiring goal?', 'How does the team compare this week?'],
  };
}

function sourceAnswer(c: AnswerCtx, worstFirst: boolean): Answer {
  const rows = sourceTable(c.ds.facts, c.now, c.spend);
  // a source with no tracked spend has no meaningful cost per hire — report it separately
  const withHires = rows.filter((r) => r.hires > 0 && r.costPerHire != null && r.spend > 0).sort((a, b) => (a.costPerHire as number) - (b.costPerHire as number));
  const free = rows.filter((r) => r.hires > 0 && !(r.spend > 0));
  const exSpend = rows.some((r) => r.spendExample);
  const example = rows.some((r) => r.ex);
  if (!withHires.length) return { intent: 'source', title: 'Not enough hires by source yet', text: 'No source has a hire in the last 30 days, so cost per hire can’t be computed yet.', evidence: [], example, suggestions: SUGGESTED };
  const cheap = withHires[0], dear = withHires[withHires.length - 1];
  const bestQ = rows.filter((r) => r.qualified.v != null && r.qualified.n >= 10).sort((a, b) => (b.qualified.v as number) - (a.qualified.v as number))[0];
  const text = worstFirst
    ? `${dear.label} is the most expensive source: ${usd(dear.costPerHire)} per hire (${plural(dear.hires, 'hire')} on ${usd(dear.spend)} spend, last 30 days). ${cheap.label} is the cheapest at ${usd(cheap.costPerHire)}.`
    : `${cheap.label} gives the cheapest hires: ${usd(cheap.costPerHire)} per hire (${plural(cheap.hires, 'hire')} on ${usd(cheap.spend)} spend, last 30 days). ${dear.label} is the most expensive at ${usd(dear.costPerHire)} per hire.${bestQ ? ` Highest lead quality: ${bestQ.label} (${pct(bestQ.qualified.v)} qualified of ${bestQ.qualified.n} leads).` : ''}`;
  return {
    intent: 'source', title: worstFirst ? 'Most expensive source' : 'Cheapest source per hire', text: text + (free.length ? ` ${free.map((r) => r.label).join(', ')} also produced ${plural(free.reduce((n, r) => n + r.hires, 0), 'hire')} with no tracked spend.` : '') + (exSpend ? ' Spend uses example amounts until you enter real monthly spend on the Goals tab.' : ''),
    evidence: ['Cost per hire = source spend over the last 30 days ÷ hires attributed to that source in the same window.', ...rows.slice(0, 5).map((r) => `${r.label}: ${r.leads} leads · ${pct(r.qualified.v)} qualified · ${r.hires} hires · ${usd(r.spend)} spend${r.spendExample ? ' (example)' : ''}`)],
    example: example || exSpend,
    chart: { title: 'Cost per hire, last 30 days', fmt: 'usd', rows: withHires.map((r) => ({ label: r.label, value: r.costPerHire, highlight: r === (worstFirst ? dear : cheap) })) },
    suggestions: ['Why did hires drop this month?', 'Are we on track for our hiring goal?'],
  };
}

function recruitersAnswer(c: AnswerCtx, rid?: string): Answer {
  const cards = scorecards(c.ds, c.now, 7);
  const ranked = leaderboard(cards);
  const g = (card: typeof cards[number], k: string) => card.layers.flatMap((l) => l.metrics).find((m) => m.key === k)!;
  const example = cards.some((cd) => cd.layers.some((l) => l.metrics.some((m) => m.ex)));
  if (rid) {
    const cd = cards.find((x) => x.id === rid)!;
    const lines = ['callsPerDay', 'connect', 'speed', 'hires', 'overdue'].map((k) => { const m = g(cd, k); return `${m.label}: ${fmtValue(m.value, m.fmt)}${m.prev != null ? ` (prev ${fmtValue(m.prev, m.fmt)})` : ''}`; });
    return {
      intent: 'recruiters', title: `${cd.name} — last 7 days`, text: `${cd.name}: ${lines.join(' · ')}.${cd.flags.length ? ' ' + cd.flags.map((f) => f.text).join(' ') : ''}`,
      evidence: ['Compared with their own previous 7 days. Everyone sees the same numbers.'], example,
      chart: { title: `${cd.name}: calls per day (14 days)`, fmt: 'int', rows: cd.spark.calls.map((v, i) => ({ label: new Date(c.now - (13 - i) * DAY).toLocaleDateString('en-US', { weekday: 'short' }), value: v })) },
      suggestions: ['How does the team compare this week?', 'Who has overdue follow-ups?'],
    };
  }
  const text = `Ranked by hires, then applications, then connect rate (last 7 days): ${ranked.map((cd, i) => `${i + 1}. ${cd.name} — ${plural(cd.rank.hires, 'hire')}, ${plural(cd.rank.applications, 'application')}, ${pct(cd.rank.connect)} connect`).join('; ')}.`;
  const coach = ranked.flatMap((cd) => cd.flags.filter((f) => f.tone === 'coach').slice(0, 1).map((f) => `${cd.name.split(' ')[0]}: ${f.text}`));
  return {
    intent: 'recruiters', title: 'Team comparison', text: text + (coach.length ? ` Coaching focus — ${coach.join(' ')}` : ''),
    evidence: ['Each recruiter is also compared with their own previous 7 days on the Team tab.'], example,
    chart: { title: 'Connect rate, this week vs last week', fmt: 'pct', legend: ['Last 7 days', 'Previous 7 days'], rows: ranked.map((cd) => ({ label: cd.name, value: g(cd, 'connect').value, prev: g(cd, 'connect').prev })) },
    suggestions: ranked.slice(0, 2).map((cd) => `How is ${cd.name.split(' ')[0]} doing?`).concat(['Who has overdue follow-ups?']),
  };
}

function overdueAnswer(c: AnswerCtx, rid?: string): Answer {
  const xs = c.issues.filter((i) => i.ruleId === 'team_overdue' && (!rid || i.ownerId === rid));
  if (!xs.length) return { intent: 'overdue', title: 'No overdue follow-ups', text: rid ? `${recruiterNameOf(rid)} has no overdue follow-ups right now.` : 'Nobody has overdue follow-ups right now.', evidence: ['Checks open tasks and record next steps against their due dates.'], example: false, suggestions: SUGGESTED };
  const counts = xs.map((i) => ({ i, n: Number((i.title.match(/has (\d+)/) || [])[1] || 0) })).sort((a, b) => b.n - a.n);
  const text = counts.map(({ i, n }) => `${recruiterNameOf(i.ownerId || '')} has ${plural(n, 'overdue follow-up')} (oldest: ${i.evidence[0].replace(/\.$/, '')})`).join('. ') + '.';
  return {
    intent: 'overdue', title: 'Overdue follow-ups', text, evidence: ['Open tasks and record next steps past their due date, by owner.'], example: false,
    chart: { title: 'Overdue follow-ups by recruiter', fmt: 'int', rows: counts.map(({ i, n }) => ({ label: recruiterNameOf(i.ownerId || ''), value: n, highlight: n === counts[0].n })) },
    items: xs.flatMap((i) => i.evidence.slice(0, -1).map((e) => ({ label: e, detail: recruiterNameOf(i.ownerId || '') }))),
    records: xs.flatMap((i) => i.affected.filter((a) => a.kind === 'lead' || a.kind === 'driver')),
    suggestions: ['Which drivers are at risk?', 'How does the team compare this week?'],
  };
}

function riskAnswer(c: AnswerCtx): Answer {
  const rel = c.issues.filter((i) => ['drv_at_risk', 'drv_negative_notes', 'drv_checkins'].includes(i.ruleId));
  const records = [...new Map(rel.flatMap((i) => i.affected).filter((a) => a.kind === 'driver').map((a) => [a.id, a])).values()];
  const inactive = c.ds.drivers.filter((d) => !d.archived && pipeOfDriver(d) === 'inactive' && d.quitReason);
  const reasons: Record<string, number> = {}; inactive.forEach((d) => { reasons[d.quitReason] = (reasons[d.quitReason] || 0) + 1; });
  const top = Object.entries(reasons).sort((a, b) => b[1] - a[1]);
  const text = records.length
    ? `${plural(records.length, 'driver needs', 'drivers need')} attention: ${rel.map((i) => i.title.replace(/^\d+ /, (m) => m)).join('; ')}. ${top.length ? `For context, the most common quit reason in Inactive is ${top[0][0]} (${top[0][1]} of ${inactive.length}).` : ''}`
    : 'No active driver is flagged at risk, overdue for a check-in or showing negative words in recent notes.';
  return {
    intent: 'at_risk', title: 'Drivers at risk', text, records, evidence: ['At risk stage or reason · missed 7/30/45/90-day check-ins · pay / home time / quit / dispatcher in notes (last 30 days).'], example: false,
    chart: top.length ? { title: 'Quit reasons in the Inactive pipeline', fmt: 'int', rows: top.map(([k, v], i) => ({ label: k, value: v, highlight: i === 0 })) } : undefined,
    suggestions: ['Who has overdue follow-ups?', 'Why did hires drop this month?'],
  };
}

function goalAnswer(c: AnswerCtx): Answer {
  const p = pacing(c.ds.facts, c.now, c.goal);
  const month = monthLabel(c.now);
  const status = p.status === 'on_track' ? 'on track' : p.status === 'at_risk' ? 'slightly behind' : 'behind';
  let text = `${month}: ${plural(p.count, 'hire')} so far against a goal of ${p.goal} — ${status}. At the current pace you'll finish around ${p.projected} (${p.gap > 0 ? `${p.gap} short` : p.gap < 0 ? `${-p.gap} ahead` : 'right on goal'}).`;
  if (p.remainingDays && p.count < p.goal) text += ` You need ${p.perDayNeeded?.toFixed(1)} hires/day for the remaining ${p.remainingDays} days.`;
  text += ` At this point last month you had ${p.prevSameDay}.`;
  if (p.factor && p.factor.contribution < 0) text += ` Biggest factor: ${p.factor.label} (${p.factor.cur} vs ${p.factor.prev} at this point last month).`;
  return {
    intent: 'goal', title: `${month} hiring pace`, text, evidence: [`Projection = hires so far ÷ ${p.elapsedDays.toFixed(1)} days elapsed × ${p.dim} days.`, `Goal ${p.goal} (editable on the Goals tab).`], example: p.ex > 0,
    chart: { title: 'Hires this month', fmt: 'int', rows: [{ label: 'So far', value: p.count, highlight: true }, { label: 'Expected by today', value: Math.round(p.expectedByNow) }, { label: 'Projected', value: p.projected }, { label: 'Goal', value: p.goal }, { label: 'Same point last month', value: p.prevSameDay }] },
    suggestions: ['Why did hires drop this month?', 'Which source gives the cheapest hires?'],
  };
}

function speedAnswer(c: AnswerCtx): Answer {
  const w: [number, number] = [c.now - 30 * DAY, c.now + 1];
  const team = speedToLead(c.ds.facts.leads, w);
  const rows = RECRUITERS.map((r) => ({ r, m: speedToLead(c.ds.facts.leads, w, (l) => l.ownerId === r.id) })).filter((x) => x.m.v != null).sort((a, b) => (a.m.v as number) - (b.m.v as number));
  return {
    intent: 'speed', title: 'Speed-to-lead', text: `Team median time to first call is ${fmtMinutes(team.v)} (last 30 days, ${team.n} leads). ${rows.map((x) => `${x.r.name}: ${fmtMinutes(x.m.v)}`).join(' · ')}.`,
    evidence: ['Minutes from lead creation to the first outbound call or text.'], example: team.ex > 0,
    chart: { title: 'Median minutes to first call', fmt: 'min', rows: rows.map((x, i) => ({ label: x.r.name, value: x.m.v, highlight: i === rows.length - 1 })) },
    suggestions: ['Who has overdue follow-ups?', 'How does the team compare this week?'],
  };
}

function issuesAnswer(c: AnswerCtx): Answer {
  const top = c.issues.slice(0, 5);
  return {
    intent: 'issues', title: 'What needs attention', text: top.length ? `${plural(c.issues.length, 'open issue')}. Start with: ${top.slice(0, 3).map((i) => i.title).join('; ')}.` : 'Nothing needs attention right now.',
    items: top.map((i) => ({ label: i.title, detail: i.evidence[0], severity: i.severity })), evidence: ['Ordered by severity, then by how many records are affected.'], example: top.some((i) => i.example),
    suggestions: SUGGESTED.slice(0, 3),
  };
}

export function answer(question: string, c: AnswerCtx): Answer {
  const q = question.trim();
  const { intent, metric, recruiter } = classify(q);
  switch (intent) {
    case 'drop': return dropAnswer(c, metric || 'hires');
    case 'source': return sourceAnswer(c, /worst|expensive|most cost|highest cost/i.test(q));
    case 'recruiters': return recruitersAnswer(c, recruiter);
    case 'overdue': return overdueAnswer(c, recruiter);
    case 'at_risk': return riskAnswer(c);
    case 'goal': return goalAnswer(c);
    case 'speed': return speedAnswer(c);
    case 'issues': return issuesAnswer(c);
    default: return { intent: 'help', title: 'Try one of these', text: 'I can explain drops in hires, qualified % or connect rate, compare sources and recruiters, list overdue follow-ups and at-risk drivers, and check goal pacing.', evidence: [], example: false, suggestions: SUGGESTED };
  }
}

/** Compact metrics summary (aggregates + top issue lines) sent to the backend AI with a question. */
export function compactSummary(c: AnswerCtx) {
  const p = pacing(c.ds.facts, c.now, c.goal);
  const rc = (m: MetricKey) => { const r = explain(c.ds.facts, m, c.now); return { cur: r.cur.v, prev: r.prev.v, n: [r.cur.n, r.prev.n], top: r.top ? { dim: r.dim, segment: r.top.label, cur: r.top.cur, prev: r.top.prev, share: r.topShare } : null }; };
  const cards = scorecards(c.ds, c.now, 7).map((cd) => ({ name: cd.name, ...Object.fromEntries(cd.layers.flatMap((l) => l.metrics).filter((m) => ['callsPerDay', 'connect', 'speed', 'hires', 'apps', 'overdue', 'noNext'].includes(m.key)).map((m) => [m.key, { now: m.value == null ? null : +m.value.toFixed(3), prev: m.prev == null ? null : +m.prev.toFixed(3) }])) }));
  return {
    asOf: new Date(c.now).toISOString(), includesExampleData: c.ds.exampleHistory,
    goal: { monthly: p.goal, hiresSoFar: p.count, projected: p.projected, sameDayLastMonth: p.prevSameDay, lastMonthTotal: p.prevTotal, status: p.status, biggestFactor: p.factor },
    changes: { hires: rc('hires'), qualifiedRate: rc('qualified'), connectRate: rc('connect') },
    sources: sourceTable(c.ds.facts, c.now, c.spend).map((s) => ({ source: s.label, leads30d: s.leads, qualifiedRate: s.qualified.v == null ? null : +s.qualified.v.toFixed(3), hires30d: s.hires, costPerHire: s.costPerHire == null ? null : Math.round(s.costPerHire), spendIsExample: s.spendExample })),
    recruiters: cards,
    openIssues: c.issues.slice(0, 12).map((i) => ({ severity: i.severity, title: i.title, evidence: i.evidence.slice(0, 2) })),
  };
}
