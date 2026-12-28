/* Under a list that starts with open and recent records: get the ones before that. */
import React from 'react';
import { session } from './session';
import { startedWithout } from './sync';
import { findOlder, useOlderSearch } from './workset';

/** `q` searches all records, also those not loaded yet. */
export function Older({ c, q = '', what }: { c: string; q?: string; what: string }) {
  const [s, set] = React.useState({ before: 0, more: true, busy: false, note: '' });
  const search = useOlderSearch(c, q);
  if (!session) return null;
  const load = async () => {
    set((p) => ({ ...p, busy: true, note: '' }));
    try { const r = await findOlder(c, '', s.before); set({ before: r.before, more: r.more, busy: false, note: r.more ? '' : `That’s all the ${what}.` }); }
    catch { set((p) => ({ ...p, busy: false, note: 'Could not load them. Try again.' })); }
  };
  const looking = q.trim().length > 1;
  return <div data-older={c} role="status" style={{ padding: '14px 8px', textAlign: 'center', fontSize: 12.5, color: '#6E6E73' }}>
    {startedWithout(c) && !looking && <div style={{ marginBottom: 8, color: '#A05A00' }}>There are more open {what} than fit here at once. The newest are shown; search to find any other.</div>}
    {looking ? (search.busy ? `Searching all ${what}…` : null) : <>
      {s.note && <span style={{ marginRight: 8 }}>{s.note}</span>}
      {s.more && <button type="button" onClick={load} disabled={s.busy} style={{ height: 32, padding: '0 14px', borderRadius: 9, border: '1px solid rgba(0,0,0,0.12)', background: '#fff', color: '#0066CC', fontSize: 12.5, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer' }}>{s.busy ? 'Loading…' : `Load older finished ${what}`}</button>}
    </>}
  </div>;
}
