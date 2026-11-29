/* Recently opened records/pages/commands, newest first (persisted). Feeds the
   palette's "Recent" group and boosts recent items in ranking. */
export interface RecentItem { id: string; title: string; subtitle?: string; icon?: string; at: string }

const LS = 'qh_recent_v1';
const MAX = 12;

function load(): RecentItem[] { try { const r = JSON.parse(localStorage.getItem(LS) || '[]'); return Array.isArray(r) ? r.filter((x) => x && x.id && x.title) : []; } catch { return []; } }
let items: RecentItem[] = typeof localStorage !== 'undefined' ? load() : [];

export function pushRecent(it: Omit<RecentItem, 'at'>) {
  items = [{ ...it, at: new Date().toISOString() }, ...items.filter((x) => x.id !== it.id)].slice(0, MAX);
  try { localStorage.setItem(LS, JSON.stringify(items)); } catch { /* quota */ }
}
export const recentItems = () => items.slice();
export const recentIds = () => items.map((x) => x.id);
export function clearRecent() { items = []; try { localStorage.removeItem(LS); } catch { /* ignore */ } }
