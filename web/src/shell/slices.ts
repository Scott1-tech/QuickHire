/* Which parts of each local store are shared with the team, as flat records.
   Anything not listed (notifications, unread counts, drafts of preferences)
   stays on this device. */
export type Rec = { c: string; id: string; data: any };
export interface Slice { key: string; cols: string[]; read: (v: any) => Rec[]; write: (v: any, get: (c: string) => Map<string, any>) => any }

const when = (x: any) => String(x?.createdAt || x?.at || x?.startedAt || x?.createdDate || x?.appliedAt || '');
/** Keep local order; records new to this device go in by date, newest first. */
export function arrange(prev: any[], now: Map<string, any>): any[] {
  const kept = prev.filter((x) => now.has(x.id)).map((x) => now.get(x.id));
  const have = new Set(kept.map((x) => x.id));
  const fresh = [...now.values()].filter((x) => !have.has(x.id));
  if (!fresh.length) return kept;
  if (!kept.length) return fresh.map((x, i) => ({ x, i })).sort((a, b) => when(b.x).localeCompare(when(a.x)) || a.i - b.i).map((o) => o.x);
  return [...fresh.sort((a, b) => when(b).localeCompare(when(a))), ...kept];
}
const list = (c: string, arr: any): Rec[] => (Array.isArray(arr) ? arr : []).filter((x) => x && x.id != null).map((x) => ({ c, id: String(x.id), data: x }));

function object(key: string, lists: Record<string, string>, config?: { c: string; pick: (v: any) => any; put: (v: any, cfg: any) => any }, blank: any = {}): Slice {
  return {
    key, cols: [...Object.values(lists), ...(config ? [config.c] : [])],
    read: (v) => { const s = v || {}; return [...Object.entries(lists).flatMap(([f, c]) => list(c, s[f])), ...(config && v ? [{ c: config.c, id: 'main', data: config.pick(s) }] : [])]; },
    write: (v, get) => {
      let out = { ...blank, ...(v || {}) };
      for (const [f, c] of Object.entries(lists)) out[f] = arrange(out[f] || [], get(c));
      const cfg = config && get(config.c).get('main');
      if (cfg) out = config!.put(out, cfg);
      return out;
    },
  };
}
const flat = (key: string, c: string, clean: (x: any) => any = (x) => x, restore: (next: any, prev: any) => any = (n) => n): Slice => ({
  key, cols: [c], read: (v) => list(c, v).map((r) => ({ ...r, data: clean(r.data) })),
  write: (v, get) => { const prev = new Map((v || []).map((x: any) => [x.id, x])); return arrange(v || [], get(c)).map((x) => restore(x, prev.get(x.id))); },
});

/** A log of what happened. Nobody deletes from it: when a record is missing here, this
    browser has only let go of an old one, and teammates must keep theirs. */
export const LOGS = new Set(['comms.messages', 'phone.calls', 'shell.activities']);

const MANAGED = ['assigned', 'in_progress', 'ignored'];
export const SLICES: Slice[] = [
  // first, so custom stages are known before the people in them arrive
  { key: 'qh_pipe_config_v1', cols: ['pipes.config'], read: (v) => Object.values(v || {}).filter((p: any) => p?.id).map((p: any) => ({ c: 'pipes.config', id: p.id, data: p })), write: (_v, get) => Object.fromEntries(get('pipes.config')) },
  object('qh_recruit_v1', { leads: 'recruit.leads' }, { c: 'recruit.config', pick: (s) => ({ stages: s.stages, automations: s.automations }), put: (s, c) => ({ ...s, ...c }) },
    { schema: 2, meta: { examplesV2: true, linkedV2: true } }),
  object('qh_hire_v1', { drivers: 'hire.drivers', carriers: 'hire.carriers', trucks: 'hire.trucks' }, undefined, { schema: 2 }),
  flat('qh_tasks_v1', 'tasks.items'),
  object('qh_esign_v2', { envelopes: 'esign.envelopes', templates: 'esign.templates', powerforms: 'esign.powerforms', batches: 'esign.batches' }, {
    c: 'esign.config',
    // the sender is whoever is signed in, so only the company part is shared
    pick: (s) => { const { sender, simulationMode, ...rest } = s.settings || {}; return { folders: s.folders || [], settings: { ...rest, company: sender?.company || '' } }; },
    put: (s, c) => { const { company, ...rest } = c.settings || {}; return { ...s, folders: c.folders || [], settings: { ...(s.settings || {}), ...rest, sender: { ...(s.settings?.sender || {}), ...(company ? { company } : {}) } } }; },
  }, { v: 2 }),
  // file bytes travel separately (shell/files.ts); the record is only name, type and size
  flat('qh_files_v1', 'files.items', ({ dataUrl, persisted, uploaded, ...x }) => x, (n, p) => ({ ...n, dataUrl: p?.dataUrl || '', persisted: true, uploaded: p ? p.uploaded : true })),
  object('qh_shell_v1', { records: 'shell.records', activities: 'shell.activities' }, undefined, { notifications: [] }),
  object('qh_comms_v1', { messages: 'comms.messages' }),
  object('qh_phone_v1', { history: 'phone.calls' }),
  {
    key: 'qh_insights_v1', cols: ['insights.config'],
    read: (v) => (v ? [
      { c: 'insights.config', id: 'main', data: { goals: v.goals, spend: v.spend } },
      // open and resolved are worked out by every browser; only people's decisions are shared
      ...Object.entries(v.issues || {}).filter(([, s]: any) => MANAGED.includes(s.status)).map(([id, s]) => ({ c: 'insights.config', id: 'issue:' + id, data: s })),
    ] : []).filter((r) => /^[\w.:@-]{1,120}$/.test(r.id)),
    write: (v, get) => {
      const m = get('insights.config'); const out = { ...(v || {}) };
      const issues: any = {};
      for (const [id, s] of Object.entries<any>(out.issues || {})) if (!MANAGED.includes(s.status) || m.has('issue:' + id)) issues[id] = s;
      for (const [k, s] of m) if (k.startsWith('issue:')) issues[k.slice(6)] = s;
      return { ...out, ...(m.get('main') || {}), issues };
    },
  },
];
export const DATA_KEYS = [...SLICES.map((s) => s.key), 'qh_ext_tasks_v1', 'qh_ext_tasks_gone_v1', 'qh_esign_v1', 'qh_onboarding_v1', 'qh_recent_v1', 'qh_insights_seed_v1'];
