/* Pure logic behind the pipeline views (Kanban / List / Activities / Calendar).
   No React and no store access, so every rule here can be tested on its own. */

const DAY = 864e5;

/** Stages that end a lead's journey. They are drop zones, not columns. */
export const OUTCOMES = [
  { stage: 'Hired', label: 'Hired', decision: 'hired', color: '#1E9E4A' },
  { stage: 'Rejected', label: 'Rejected', decision: 'not_acceptable', color: '#D93A30' },
  { stage: 'Refused / Not Interested', label: 'Not interested', decision: 'refused', color: '#B25E00' },
  { stage: 'Archived', label: 'Archive', decision: 'archived', color: '#6E6E73' },
];
export const outcomeOf = (stageName: string) => OUTCOMES.find((o) => o.stage === stageName);

/* ── stage colours ── */
export const STAGE_COLORS = ['#39A8EF', '#2FC6F6', '#55D0E0', '#47E4C2', '#7BD500', '#C3E300', '#FFD54A', '#FFA900', '#FF8B5A', '#F1629B', '#A77BF3', '#8E99A8'];
export const stageColor = (st: any) => st?.color || outcomeOf(st?.name)?.color || STAGE_COLORS[(st?.order || 0) % (STAGE_COLORS.length - 1)];
/** Black or white, whichever reads better on the given background. */
export function textOn(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => { const c = parseInt(hex.slice(i, i + 2), 16) / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179 ? '#1D1D1F' : '#FFFFFF';
}

/* ── dates: a due date is a calendar day in the recruiter's own time zone ── */
export function localDay(d: string | Date): Date {
  // new Date('2026-01-05') is UTC midnight, which is the 4th in the Americas.
  if (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d)) { const [y, m, day] = d.split('-').map(Number); return new Date(y, m - 1, day); }
  const x = new Date(d); return new Date(x.getFullYear(), x.getMonth(), x.getDate());
}
export const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
export const dayKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const daysUntil = (due: string, now = new Date()) => Math.round((+localDay(due) - +localDay(now)) / DAY);

/* ── planned activity ── */
export const hasActivity = (l: any) => !!l.nextAction?.title && l.nextAction.status !== 'done';
/** `shift` is how many days from today a lead dropped on the column is planned for. */
export const BUCKETS = [
  { key: 'overdue', label: 'Overdue', color: '#FF5752', shift: null },
  { key: 'today', label: 'Today', color: '#7BD500', shift: 0 },
  { key: 'tomorrow', label: 'Tomorrow', color: '#2FC6F6', shift: 1 },
  { key: 'week', label: 'Next 7 days', color: '#39A8EF', shift: 3 },
  { key: 'later', label: 'Later', color: '#A77BF3', shift: 8 },
  { key: 'nodate', label: 'No due date', color: '#FFA900', shift: null },
  { key: 'none', label: 'No activity', color: '#8E99A8', shift: null },
];
export function bucketOf(l: any, now = new Date()): string {
  if (!hasActivity(l)) return 'none';
  if (!l.nextAction.due) return 'nodate';
  const d = daysUntil(l.nextAction.due, now);
  return d < 0 ? 'overdue' : d === 0 ? 'today' : d === 1 ? 'tomorrow' : d <= 7 ? 'week' : 'later';
}

/* ── filter + sort ── */
export const PRESETS = [{ value: 'progress', label: 'In progress' }, { value: 'mine', label: 'My leads' }, { value: 'closed', label: 'Closed' }, { value: 'all', label: 'All leads' }];
export const NO_FILTER = { preset: 'progress', q: '', source: 'all', owner: 'all', score: 'all', bucket: '' };
export const isClosed = (l: any) => !!l.archived || !!outcomeOf(l.stageName);

export function matches(l: any, f: typeof NO_FILTER, me: string): boolean {
  if (f.preset === 'closed' ? !isClosed(l) : f.preset !== 'all' && isClosed(l)) return false;
  if (f.preset === 'mine' && l.ownerId !== me) return false;
  if (f.q) {
    const q = f.q.trim().toLowerCase(); const digits = q.replace(/\D/g, '');
    const text = `${l.name} ${l.phone} ${l.location} ${l.email}`.toLowerCase().includes(q);
    const phone = digits.length >= 3 && !/[a-z@]/.test(q) && String(l.phone || '').replace(/\D/g, '').includes(digits);
    if (!text && !phone) return false;
  }
  return (f.source === 'all' || l.source === f.source) && (f.owner === 'all' || l.ownerId === f.owner)
    && (f.score === 'all' || l.scoreLabel === f.score) && (!f.bucket || bucketOf(l) === f.bucket);
}

export type Sort = { key: string; dir: 1 | -1 };
export function compareBy({ key, dir }: Sort) {
  const value = (l: any): string | number => key === 'created' ? +new Date(l.createdAt) : key === 'activity' ? (hasActivity(l) && l.nextAction.due ? +localDay(l.nextAction.due) : Infinity)
    : key === 'score' ? l.score : String(l[key] ?? '').toLowerCase();
  return (a: any, b: any) => { const x = value(a), y = value(b); return x === y ? 0 : (x < y ? -1 : 1) * dir; };
}

/** Six weeks of days covering the month that contains `month`. */
export function monthGrid(month: Date): Date[] {
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  return Array.from({ length: 42 }, (_, i) => addDays(first, i - first.getDay()));
}
