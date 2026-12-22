/* Mapping between backend intake leads (Meta / Indeed / Zapier / CSV) and the
   recruiting board's lead shape. Pure functions; syncing lives in store.ts. */

/** Lead fields owned by the candidate record or derived — never saved as board state. */
const NOT_BOARD = new Set(['id', 'name', 'email', 'phone', 'source', 'campaign', 'createdAt', 'score', 'scoreLabel', 'remote', 'review', 'submittedAt', 'stageId']);

export function boardState(l: any): any {
  return Object.fromEntries(Object.entries(l).filter(([k]) => !NOT_BOARD.has(k)));
}

const pick = (cf: any, re: RegExp) => { const k = Object.keys(cf).find((x) => re.test(x)); return k ? String(cf[k]) : ''; };

/** The visible stage a lead belongs in. The id survives renames; a lead whose stage is gone goes to the first one. */
export function resolveStage(stages: any[], ref: { stageId?: string; stageName?: string }): string {
  const open = stages.filter((s) => !s.disabled).sort((a, b) => a.order - b.order);
  return (open.find((s) => s.id === ref.stageId) || open.find((s) => s.name === ref.stageName) || open[0]).name;
}

export function fromRemote(r: any, stages: any[]): any {
  const cf = r.customFields || {};
  const cdl = pick(cf, /cdl|licen[sc]e/i).match(/\b(?:class[\s_-]*)?([abc])\b/i);
  const years = pick(cf, /experience/i).match(/\d+/);
  const l: any = {
    // Unknown facts stay blank: never invent a location, licence or experience.
    location: pick(cf, /^location$/i) || [pick(cf, /^city$/i), pick(cf, /^state$/i)].filter(Boolean).join(', '),
    licenseType: cdl ? `Class ${cdl[1].toUpperCase()}` : '',
    experienceYears: years ? parseInt(years[0], 10) : null,
    availability: '', ownerId: 'NP', carrier: 'GRAND ONE LLC', interest: 'unknown',
    consent: { status: 'not_asked', at: null, channel: null, doNotContact: false },
    nextAction: { title: 'Review lead', assignee: 'NP', due: r.createdAt, priority: 'normal', status: 'open' },
    annaSummary: '', screening: { cdlValid: null, mvrClear: null, medical: null, notes: '' },
    documents: ['Driver Application', 'CDL', 'Medical Card'].map((name) => ({ name, status: 'missing' })),
    tasks: [], decision: null, closeReason: null, archived: false, archiveReport: null, canContactAgain: true,
    previousApplication: null, flags: [], stageSince: r.createdAt,
    activities: [{ id: `intake_${r.id}`, type: 'lead', title: `Lead received from ${r.source}`, detail: r.campaign ? `Campaign: ${r.campaign}` : '', at: r.createdAt, user: 'System' }],
    ...(r.board || {}),
    id: r.id, name: r.name || 'Unnamed lead', email: r.email || '', phone: r.phone || '',
    source: r.source, campaign: r.campaign, createdAt: r.createdAt, submittedAt: r.submittedAt,
    remote: true, review: r.subStatus === 'new_unreviewed',
  };
  l.stageName = resolveStage(stages, r.board || {});
  return l;
}
