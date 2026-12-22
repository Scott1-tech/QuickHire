/* List, Activities and Calendar views of the same filtered leads. */
import React from 'react';
import { Icon, T } from '../tasks/lib';
import { Select, ghostBtn } from '../esign/ui';
import { svc, daysInStage, fmtDate, sourceMeta } from './store';
import { BUCKETS, Sort, addDays, bucketOf, dayKey, hasActivity, localDay, monthGrid, stageColor, textOn } from './boardModel';
import { ActivityLine, Check, OwnerDot, ViewProps, dragSet } from './parts';

/* ── list ── */
const COLS: [string, string][] = [['name', 'Lead'], ['stageName', 'Stage'], ['activity', 'Activity'], ['score', 'Score'], ['source', 'Source'], ['phone', 'Phone'], ['ownerId', 'Responsible'], ['created', 'Created']];

export function LeadList({ leads, selected, toggle, onOpen, move, sort, setSort, selectAll }: ViewProps & { sort: Sort; setSort: (s: Sort) => void; selectAll: (on: boolean) => void }) {
  const all = leads.length > 0 && leads.every((l) => selected.has(l.id));
  const td: React.CSSProperties = { padding: '9px 12px', borderTop: `1px solid ${T.hair}`, fontSize: 13, whiteSpace: 'nowrap' };
  return <div style={{ flex: 1, minHeight: 0, overflow: 'auto', background: '#fff', borderRadius: 12, border: `1px solid ${T.border}` }}>
    <table style={{ width: '100%', borderCollapse: 'collapse' }}>
      <thead><tr>
        <th style={{ ...th, width: 20 }}><Check on={all} onClick={() => selectAll(!all)} label="Select all leads" /></th>
        {COLS.map(([key, label]) => <th key={key} style={th} aria-sort={sort.key === key ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}><button onClick={() => setSort({ key, dir: sort.key === key && sort.dir === 1 ? -1 : 1 })} style={{ border: 'none', background: 'none', padding: 0, font: 'inherit', color: 'inherit', cursor: 'pointer' }}>{label}{sort.key === key ? (sort.dir === 1 ? ' ↑' : ' ↓') : ''}</button></th>)}
      </tr></thead>
      <tbody>{leads.map((l) => <tr key={l.id} data-lead={l.id} style={{ background: selected.has(l.id) ? '#EAF4FF' : 'transparent' }}>
        <td style={td}><Check on={selected.has(l.id)} onClick={() => toggle(l.id)} label={`Select ${l.name}`} /></td>
        <td style={td}><button onClick={() => onOpen(l.id)} style={{ border: 'none', background: 'none', padding: 0, fontSize: 13.5, fontWeight: 650, color: '#1F6FA8', cursor: 'pointer' }}>{l.name}</button></td>
        <td style={td}><span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}><i style={{ width: 10, height: 10, borderRadius: 3, background: stageColor(svc.stages().find((s: any) => s.name === l.stageName)) }} /><Select value={l.stageName} onChange={(v: string) => move([l.id], v)} options={svc.stages().map((s: any) => ({ value: s.name, label: s.name }))} style={{ width: 190, height: 32 }} /></span></td>
        <td style={{ ...td, maxWidth: 240 }}><ActivityLine l={l} /></td>
        <td style={td}>{l.score} · {l.scoreLabel}</td><td style={td}>{sourceMeta(l.source).label}</td><td style={td}>{l.phone || '—'}</td>
        <td style={td}><OwnerDot id={l.ownerId} /></td><td style={td}>{fmtDate(l.createdAt)}</td>
      </tr>)}</tbody>
    </table>
    {!leads.length && <div style={{ padding: 40, textAlign: 'center', color: T.muted, fontSize: 13 }}>No leads match this filter.</div>}
  </div>;
}
const th: React.CSSProperties = { position: 'sticky', top: 0, zIndex: 1, background: '#F6F8F9', textAlign: 'left', padding: '10px 12px', fontSize: 12, fontWeight: 650, color: '#535C69', whiteSpace: 'nowrap' };

/* ── activities ── */
export function ActivityBoard({ leads, selected, onOpen, toast }: ViewProps) {
  const drag = React.useRef<string[]>([]);
  return <div style={{ flex: 1, minHeight: 0, overflowX: 'auto', overflowY: 'hidden' }}><div style={{ display: 'flex', height: '100%', minWidth: 'max-content' }}>
    {BUCKETS.map((b) => { const items = leads.filter((l) => bucketOf(l) === b.key);
      return <section key={b.key} aria-label={b.label} onDragOver={(e) => { if (b.shift !== null) e.preventDefault(); }} onDrop={(e) => { e.preventDefault(); if (b.shift === null || !drag.current.length) return; const day = dayKey(addDays(new Date(), b.shift)); drag.current.forEach((id) => svc.planActivity(id, day)); drag.current = []; toast(`Planned for ${fmtDate(localDay(day).toISOString())}`, 'success'); }}
        style={{ width: 246, flex: 'none', height: '100%', display: 'flex', flexDirection: 'column', borderRight: '1px solid #DDE3E7' }}>
        <div style={{ flex: 'none', height: 34, marginBottom: 8, padding: '0 14px', display: 'flex', alignItems: 'center', background: b.color, color: textOn(b.color), fontSize: 13, fontWeight: 650 }}>{b.label} ({items.length})</div>
        <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '0 8px 16px', display: 'flex', flexDirection: 'column', gap: 8 }}>
          {items.map((l) => <div key={l.id} data-lead={l.id} draggable onDragStart={(e) => { e.dataTransfer.setData('text/plain', 'lead'); drag.current = dragSet(l.id, selected); }} style={{ flex: 'none', background: '#fff', borderRadius: 8, padding: '11px 12px', boxShadow: '0 1px 2px rgba(0,0,0,0.10)' }}>
            <div style={{ display: 'flex', gap: 8 }}><button onClick={() => onOpen(l.id)} style={{ flex: 1, textAlign: 'left', border: 'none', background: 'none', padding: 0, fontSize: 14, fontWeight: 650, color: '#1F6FA8', cursor: 'pointer' }}>{l.name}</button><OwnerDot id={l.ownerId} size={22} /></div>
            <div style={{ fontSize: 12, color: T.muted, margin: '4px 0 8px' }}>{l.stageName} · {daysInStage(l)}d</div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}><span style={{ flex: 1, minWidth: 0, display: 'flex' }}><ActivityLine l={l} /></span>
              {hasActivity(l) && <button aria-label={`Complete activity for ${l.name}`} title="Mark done" onClick={() => { svc.completeNextAction(l.id); toast('Activity completed', 'success'); }} style={{ border: `1px solid ${T.border}`, background: '#fff', borderRadius: 6, width: 24, height: 24, padding: 0, color: '#2F7D00', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}><Icon name="check" size={13} /></button>}</div>
          </div>)}
        </div>
      </section>; })}
  </div></div>;
}

/* ── calendar ── */
export function LeadCalendar({ leads, selected, onOpen, toast }: ViewProps) {
  const [month, setMonth] = React.useState(() => new Date());
  const drag = React.useRef<string[]>([]);
  const shift = (n: number) => setMonth(new Date(month.getFullYear(), month.getMonth() + n, 1));
  const byDay: Record<string, any[]> = {};
  leads.filter((l) => hasActivity(l) && l.nextAction.due).forEach((l) => { (byDay[dayKey(localDay(l.nextAction.due))] ||= []).push(l); });
  const today = dayKey(new Date()); const nav = { ...ghostBtn, height: 32, padding: '0 10px' };
  return <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
    <div style={{ flex: 'none', display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
      <button aria-label="Previous month" onClick={() => shift(-1)} style={nav}><Icon name="chevronLeft" size={15} /></button><button onClick={() => setMonth(new Date())} style={nav}>Today</button><button aria-label="Next month" onClick={() => shift(1)} style={nav}><Icon name="chevronRight" size={15} /></button>
      <h2 style={{ margin: '0 0 0 8px', fontSize: 16, fontWeight: 650 }}>{month.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</h2>
    </div>
    <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gridTemplateRows: 'auto', gridAutoRows: 'minmax(92px, auto)', background: '#fff', border: `1px solid ${T.border}`, borderRadius: 12 }}>
      {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => <div key={d} style={{ padding: '7px 10px', fontSize: 12, fontWeight: 650, color: '#535C69', background: '#F6F8F9' }}>{d}</div>)}
      {monthGrid(month).map((d) => { const key = dayKey(d); const inMonth = d.getMonth() === month.getMonth();
        return <div key={key} data-day={key} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); if (!drag.current.length) return; drag.current.forEach((id) => svc.planActivity(id, key)); drag.current = []; toast(`Planned for ${fmtDate(d.toISOString())}`, 'success'); }}
          style={{ minWidth: 0, padding: 6, borderTop: `1px solid ${T.hair}`, borderLeft: `1px solid ${T.hair}`, background: key === today ? '#F0F8FF' : inMonth ? '#fff' : '#FAFBFC' }}>
          <div style={{ fontSize: 12, fontWeight: key === today ? 750 : 500, color: key === today ? '#0066CC' : inMonth ? T.text : '#7A7A80', marginBottom: 4 }}>{d.getDate()}</div>
          {(byDay[key] || []).map((l) => { const late = key < today; return <button key={l.id} data-lead={l.id} draggable onDragStart={(e) => { e.dataTransfer.setData('text/plain', 'lead'); drag.current = dragSet(l.id, selected); }} onClick={() => onOpen(l.id)} title={`${l.name} — ${l.nextAction.title}`} style={{ display: 'block', width: '100%', textAlign: 'left', marginBottom: 3, padding: '3px 7px', border: 'none', borderRadius: 5, background: late ? '#FDE7E5' : '#E1F0FF', color: late ? '#B3261E' : '#0058B0', fontSize: 11.5, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', cursor: 'pointer' }}>{l.name} · {l.nextAction.title}</button>; })}
        </div>; })}
    </div>
  </div>;
}
