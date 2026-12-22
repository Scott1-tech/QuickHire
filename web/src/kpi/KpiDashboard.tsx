/* KPI dashboard: the numbers that say how hiring is going, against the period before. */
import { useTeam } from '../team/store';
import React from 'react';
import { Hover } from '../lib/dc';
import { T } from '../tasks/lib';
import { Card } from '../esign/ui';
import { fmtAgo, hydrateRemote, owner, SCORE_META, sourceMeta, useRecruit } from '../recruit/store';
import { rateLead } from '../recruit/quality';
import { loadCalls, openPhone, usePhone } from '../calls/store';
import { axisTop, bestToCall, Bucket, CALL_HISTORY_DAYS, duration, Employee, employees, Kpi, kpis, ownedBy, PERIODS, Row } from './model';

const BLUE = '#007AFF';
const day = (ms: number) => new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

export default function KpiDashboard({ go }: { go: (page: string) => void }) {
  const { members } = useTeam();
  const all = (useRecruit().leads as any[]).map((l) => (owner(l.ownerId) ? l : { ...l, ownerId: '' })); const phone = usePhone();
  const [who, setWho] = React.useState('');
  const [days, setDays] = React.useState(30);
  React.useEffect(() => { hydrateRemote(); loadCalls(); }, []);
  const { leads, calls } = who ? ownedBy(who, all, phone.calls) : { leads: all, calls: phone.calls };
  const k = kpis(leads, calls, days); const best = bestToCall(leads, calls);
  const count = (n: number) => String(n);

  return <div style={{ maxWidth: 1180, margin: '0 auto', padding: '28px 32px 64px' }}>
    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', justifyContent: 'space-between', gap: 14, marginBottom: 20 }}>
      <div>
        <h1 style={{ margin: 0, fontSize: 28, fontWeight: 700, letterSpacing: '-0.02em' }}>KPIs</h1>
        <p style={{ margin: '4px 0 0', fontSize: 14, color: T.muted }}>{day(k.from)} to today, compared with the {days} days before</p>
      </div>
 <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
      <select aria-label="Employee" value={who} onChange={(e) => setWho(e.target.value)} style={{ height: 36, padding: '0 10px', borderRadius: 10, border: `1px solid ${T.border}`, background: '#fff', color: T.text, fontFamily: 'inherit', fontSize: 13, fontWeight: 600 }}>
        <option value="">Whole team</option>{members.filter((u) => u.active).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
      </select>
      <div role="group" aria-label="Period" style={{ display: 'flex', gap: 2, padding: 3, background: '#E9E9EE', borderRadius: 10 }}>
        {PERIODS.map((d) => <button key={d} aria-pressed={d === days} onClick={() => setDays(d)} style={{ height: 30, padding: '0 14px', border: 'none', borderRadius: 8, cursor: 'pointer', fontFamily: 'inherit', fontSize: 13, fontWeight: 600, color: T.text, background: d === days ? '#fff' : 'transparent', boxShadow: d === days ? '0 1px 3px rgba(0,0,0,0.12)' : 'none' }}>{d} days</button>)}
      </div>
     </div>
    </div>

    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 14 }}>
      <Tile label="Hires" kpi={k.hires} show={count} better="up" />
      <Tile label="New leads" kpi={k.leads} show={count} better="up" />
      <Tile label="Hire rate" kpi={k.hireRate} show={(n) => `${Math.round(n)}%`} better="up" note="Of leads received in this period" empty="No leads yet" />
      <Tile label="Time to first contact" kpi={k.firstContactHours} show={duration} better="down" note={`Typical. ${k.contacted} of ${k.received} new leads contacted`} empty="No one contacted yet" />
      <Tile label="Time to hire" kpi={k.daysToHire} show={(n) => duration(n * 24)} better="down" note="Typical, from lead to Hired" empty="No hires yet" />
      <Tile label="Calls made" kpi={k.calls} show={count} better="up" note={phone.historyError || (days > CALL_HISTORY_DAYS ? `Last ${CALL_HISTORY_DAYS} days only` : days * 2 > CALL_HISTORY_DAYS ? 'No earlier calls to compare' : '')} />
    </div>

    <Card style={{ padding: 18, marginTop: 16 }}>
      <h2 style={h2}>New leads per {days > 30 ? 'week' : 'day'}</h2>
      <Columns buckets={k.buckets} />
    </Card>

    <Card style={{ padding: 18, marginTop: 16 }}>
      <h2 style={h2}>Employees</h2>
      {!members.some((u) => u.active) && <div style={{ fontSize: 13, marginBottom: 12 }}>No team yet. <button onClick={() => go('team')} style={{ border: 'none', background: 'none', padding: 0, fontFamily: 'inherit', fontSize: 13, fontWeight: 650, color: '#0062CC', cursor: 'pointer' }}>Add your team</button> to see results for each person.</div>}
      <Employees rows={employees([...members.map((u) => u.id), ''], all, phone.calls, days).filter((r) => owner(r.key)?.active || r.leads || r.hires || r.calls)} selected={who} onSelect={(id) => setWho(id === who ? '' : id)} />
      <p style={hint}>Leads, calls and hires count for whoever owns the lead. Hire rate covers only leads received in this period, so it can differ from hires. Overdue is right now. Compare people with a similar number of high-quality leads.{days > CALL_HISTORY_DAYS ? ` Calls cover the last ${CALL_HISTORY_DAYS} days.` : ''}</p>
    </Card>

    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 16, marginTop: 16, alignItems: 'start' }}>
      <Card style={{ padding: 18 }}>
        <h2 style={h2}>Quality of new leads</h2>
        {!k.received ? <div style={{ fontSize: 13, color: T.muted }}>No leads in this period.</div> : k.quality.map((q) => <div key={q.label} style={{ marginBottom: 12, fontSize: 13 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>{q.label}</span><b>{q.leads}</b></div>
          <div aria-hidden style={{ height: 8, marginTop: 5, width: `${(q.leads / k.received) * 100}%`, background: BAR[q.label], borderRadius: '0 4px 4px 0' }} />
        </div>)}
        <p style={hint}>Rated on license, experience, start date, interest, accidents and replies. Open a lead to see its reasons.</p>
      </Card>
      <Card style={{ padding: 18 }}><h2 style={h2}>Which sources bring good leads</h2><Sources rows={k.sources} /></Card>
    </div>

    <Card style={{ padding: 18, marginTop: 16 }}>
      <h2 style={h2}>Good leads nobody has contacted{best.length ? ` (${best.length})` : ''}</h2>
      {!best.length && <div style={{ fontSize: 13, color: T.muted }}>None right now.</div>}
      {best.slice(0, 5).map((l) => { const q = rateLead(l); return <div key={l.id} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px 14px', padding: '10px 0', borderTop: `1px solid ${T.hair}`, fontSize: 13 }}>
        <div style={{ flex: '1 1 240px', minWidth: 0 }}><b>{l.name}</b><div style={{ fontSize: 12.5, color: T.muted }}>{q.reasons.filter((r) => r.points > 0).slice(0, 3).map((r) => r.text).join(' · ')}</div></div>
        <span style={{ fontSize: 12, fontWeight: 600, padding: '3px 9px', borderRadius: 999, color: SCORE_META[q.label].color, background: SCORE_META[q.label].bg }}>{q.label}</span>
        <span style={{ fontSize: 12.5, color: T.muted, width: 80 }}>{fmtAgo(l.createdAt)}</span>
        {l.phone && <Hover as="button" aria-label={`Call ${l.name}`} onClick={() => openPhone({ number: l.phone, name: l.name, leadId: l.id })} style={{ height: 30, padding: '0 14px', borderRadius: 8, border: `1px solid ${T.border}`, background: '#fff', color: T.text, fontFamily: 'inherit', fontSize: 12.5, fontWeight: 600, cursor: 'pointer' }} hover={{ background: T.hover }}>Call</Hover>}
      </div>; })}
    </Card>

    <Card style={{ padding: 18, marginTop: 16 }}>
      <h2 style={h2}>Right now</h2>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 10 }}>
        {[['Open leads', k.openLeads], ['Waiting for review', k.toReview], ['Overdue follow-ups', k.overdue]].map(([label, n]) =>
          <Hover key={label} as="button" onClick={() => go('recruiting')} style={{ textAlign: 'left', padding: '12px 14px', borderRadius: 10, border: `1px solid ${T.hair}`, background: '#fff', cursor: 'pointer', fontFamily: 'inherit', color: T.text }} hover={{ background: T.hover }}>
            <div style={{ fontSize: 20, fontWeight: 700 }}>{n}</div><div style={{ fontSize: 12.5, color: T.muted }}>{label}</div>
          </Hover>)}
      </div>
    </Card>
  </div>;
}

const BAR: Record<string, string> = { 'High quality': '#1F9D45', 'Medium quality': '#D98200', 'Low quality': '#D93A30', 'Not enough info': '#8E8E93' };
const hint: React.CSSProperties = { margin: '12px 0 0', fontSize: 12.5, color: T.muted, lineHeight: 1.5 };
const h2: React.CSSProperties = { margin: '0 0 14px', fontSize: 15, fontWeight: 650 };

function Tile({ label, kpi, show, better, note, empty }: { label: string; kpi: Kpi; show: (n: number) => string; better: 'up' | 'down'; note?: string; empty?: string }) {
  const { value, before } = kpi;
  const change = value === null || before === null ? null : value - before;
  const same = change !== null && show(value!) === show(before!);
  const good = change !== null && (better === 'up' ? change > 0 : change < 0);
  return <Card style={{ padding: 16 }}>
    <div style={{ fontSize: 13, color: T.muted }}>{label}</div>
    <div style={{ fontSize: 28, fontWeight: 700, letterSpacing: '-0.02em', margin: '4px 0 2px' }}>{value === null ? '—' : show(value)}</div>
    {value === null ? <div style={{ fontSize: 12.5, color: T.muted }}>{empty}</div> : <>
      {change !== null && <div style={{ fontSize: 12.5, fontWeight: 600, color: same ? T.muted : good ? '#1E7B34' : '#C62820' }}>
        {same ? 'Same as before' : `${change > 0 ? '▲' : '▼'} ${good ? 'Better' : 'Worse'}, was ${show(before!)}`}</div>}
      {note && <div style={{ fontSize: 12, color: T.muted, marginTop: 2 }}>{note}</div>}
    </>}
  </Card>;
}

function Columns({ buckets }: { buckets: Bucket[] }) {
  const [hover, setHover] = React.useState<number | null>(null);
  const top = axisTop(Math.max(...buckets.map((b) => b.leads))); const every = Math.ceil(buckets.length / 7);
  const name = (b: Bucket) => { const last = b.to - 1; return day(b.from) === day(last) ? day(b.from) : `${day(b.from)} – ${day(last)}`; };
  const tip = hover === null ? null : buckets[hover];
  return <div style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', columnGap: 10, fontSize: 11.5, color: T.muted }}>
    <div aria-hidden style={{ height: 194, display: 'flex', flexDirection: 'column', justifyContent: 'space-between', textAlign: 'right', margin: '-7px 0' }}>{[top, top / 2, 0].map((n) => <span key={n} style={{ lineHeight: '14px' }}>{n}</span>)}</div>
    <div style={{ position: 'relative', height: 180 }} onMouseLeave={() => setHover(null)}>
      {[0, 50, 100].map((y) => <div key={y} style={{ position: 'absolute', left: 0, right: 0, top: `${y}%`, height: 1, background: 'rgba(0,0,0,0.08)' }} />)}
      <div role="list" aria-label="New leads" style={{ position: 'absolute', inset: 0, display: 'flex' }}>
        {buckets.map((b, i) => <div key={b.from} role="listitem" tabIndex={0} aria-label={`${name(b)}: ${b.leads} leads`} onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)} onBlur={() => setHover(null)}
          style={{ flex: 1, minWidth: 0, padding: '0 1px', display: 'flex', alignItems: 'flex-end', justifyContent: 'center', background: hover === i ? 'rgba(0,0,0,0.04)' : 'transparent' }}>
          <div style={{ width: '100%', maxWidth: 24, height: `${(b.leads / top) * 100}%`, background: BLUE, borderRadius: '4px 4px 0 0' }} />
        </div>)}
      </div>
      {tip && <div style={{ position: 'absolute', top: -6, left: `${((hover! + 0.5) / buckets.length) * 100}%`, transform: `translateX(${hover! < buckets.length / 2 ? '8px' : 'calc(-100% - 8px)'})`, padding: '7px 10px', borderRadius: 8, background: '#fff', border: `1px solid ${T.border}`, boxShadow: '0 4px 14px rgba(0,0,0,0.12)', whiteSpace: 'nowrap', pointerEvents: 'none', zIndex: 1 }}>
        <div style={{ fontSize: 14, fontWeight: 700, color: T.text }}>{tip.leads} {tip.leads === 1 ? 'lead' : 'leads'}</div>{name(tip)}</div>}
    </div>
    <span />
    <div aria-hidden style={{ display: 'flex', marginTop: 8 }}>{buckets.map((b, i) => <span key={b.from} style={{ flex: 1, minWidth: 0, display: 'flex', justifyContent: 'center', whiteSpace: 'nowrap' }}>{i % every === 0 ? day(b.from) : ''}</span>)}</div>
  </div>;
}

const cell: React.CSSProperties = { textAlign: 'right', padding: '9px 0 9px 12px', fontVariantNumeric: 'tabular-nums' };
function DataTable({ head, children }: { head: string[]; children: React.ReactNode }) {
  return <div style={{ overflowX: 'auto' }}><table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
    <thead><tr style={{ fontSize: 12, color: T.muted }}>{head.map((h, i) => <th key={h} style={{ ...cell, fontWeight: 600, paddingTop: 0, ...(i ? {} : { textAlign: 'left', paddingLeft: 0 }) }}>{h}</th>)}</tr></thead>
    <tbody>{children}</tbody></table></div>;
}
function Sources({ rows }: { rows: Row[] }) {
  if (!rows.length) return <div style={{ fontSize: 13, color: T.muted }}>No leads or hires in this period.</div>;
  return <DataTable head={['Source', 'Leads', 'High quality', 'Hires']}>{rows.map((r) => <tr key={r.key} style={{ borderTop: `1px solid ${T.hair}` }}>
    <td style={{ padding: '9px 0' }}>{sourceMeta(r.key).label}</td><td style={cell}>{r.leads}</td>
    <td style={cell}>{r.high}{r.leads > 0 && <span style={{ color: T.muted }}> ({Math.round((r.high / r.leads) * 100)}%)</span>}</td><td style={{ ...cell, fontWeight: 650 }}>{r.hires}</td></tr>)}</DataTable>;
}
function Employees({ rows, selected, onSelect }: { rows: Employee[]; selected: string; onSelect: (id: string) => void }) {
  return <DataTable head={['Employee', 'Leads', 'High quality', 'Contacted', 'First contact', 'Calls', 'Hires', 'Hire rate', 'Overdue']}>{rows.map((r) => <tr key={r.key} style={{ borderTop: `1px solid ${T.hair}`, background: (!!r.key && r.key === selected) ? '#EAF4FF' : undefined }}>
    <td style={{ padding: '9px 0', whiteSpace: 'nowrap' }}>{owner(r.key)?.active ? <button aria-pressed={(!!r.key && r.key === selected)} onClick={() => onSelect(r.key)} style={{ border: 'none', background: 'none', padding: 0, fontFamily: 'inherit', fontSize: 13, fontWeight: 650, color: '#0062CC', cursor: 'pointer' }}>{owner(r.key)?.name}</button> : <span style={{ color: T.muted }}>{owner(r.key) ? `${owner(r.key)!.name} (left)` : 'Unassigned'}</span>}</td>
    <td style={cell}>{r.leads}</td><td style={cell}>{r.high}</td><td style={cell}>{r.leads ? `${Math.round((r.contacted / r.leads) * 100)}%` : '—'}</td>
    <td style={{ ...cell, whiteSpace: 'nowrap' }}>{r.firstContactHours === null ? '—' : duration(r.firstContactHours)}</td><td style={cell}>{r.calls}</td><td style={{ ...cell, fontWeight: 650 }}>{r.hires}</td>
    <td style={cell}>{r.hireRate === null ? '—' : `${Math.round(r.hireRate)}%`}</td><td style={{ ...cell, color: r.overdue ? '#C62820' : T.text }}>{r.overdue}</td></tr>)}</DataTable>;
}
