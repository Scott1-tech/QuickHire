/* KPI dashboard: the numbers that say how hiring is going, against the period before. */
import React from 'react';
import { Hover } from '../lib/dc';
import { T } from '../tasks/lib';
import { Card } from '../esign/ui';
import { hydrateRemote, owner, sourceMeta, useRecruit } from '../recruit/store';
import { loadCalls, usePhone } from '../calls/store';
import { axisTop, Bucket, CALL_HISTORY_DAYS, duration, Kpi, kpis, PERIODS, Row } from './model';

const BLUE = '#007AFF';
const day = (ms: number) => new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

export default function KpiDashboard({ go }: { go: (page: string) => void }) {
  const { leads } = useRecruit(); const phone = usePhone();
  const [days, setDays] = React.useState(30);
  React.useEffect(() => { hydrateRemote(); loadCalls(); }, []);
  const k = kpis(leads, phone.calls, days);
  const count = (n: number) => String(n);

  return <div style={{ maxWidth: 1180, margin: '0 auto', padding: '28px 32px 64px' }}>
    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', justifyContent: 'space-between', gap: 14, marginBottom: 20 }}>
      <div>
        <h1 style={{ margin: 0, fontSize: 28, fontWeight: 700, letterSpacing: '-0.02em' }}>KPIs</h1>
        <p style={{ margin: '4px 0 0', fontSize: 14, color: T.muted }}>{day(k.from)} to today, compared with the {days} days before</p>
      </div>
      <div role="group" aria-label="Period" style={{ display: 'flex', gap: 2, padding: 3, background: '#E9E9EE', borderRadius: 10 }}>
        {PERIODS.map((d) => <button key={d} aria-pressed={d === days} onClick={() => setDays(d)} style={{ height: 30, padding: '0 14px', border: 'none', borderRadius: 8, cursor: 'pointer', fontFamily: 'inherit', fontSize: 13, fontWeight: 600, color: T.text, background: d === days ? '#fff' : 'transparent', boxShadow: d === days ? '0 1px 3px rgba(0,0,0,0.12)' : 'none' }}>{d} days</button>)}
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

    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 16, marginTop: 16, alignItems: 'start' }}>
      <Card style={{ padding: 18 }}><h2 style={h2}>Where leads come from</h2><Table first="Source" rows={k.sources} name={(s) => sourceMeta(s).label} /></Card>
      <Card style={{ padding: 18 }}><h2 style={h2}>Recruiters</h2><Table first="Recruiter" rows={k.recruiters} name={(id) => owner(id)?.name || 'Unassigned'} /></Card>
    </div>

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

function Table({ first, rows, name }: { first: string; rows: Row[]; name: (key: string) => string }) {
  if (!rows.length) return <div style={{ fontSize: 13, color: T.muted }}>No leads or hires in this period.</div>;
  const most = Math.max(...rows.map((r) => r.leads), 1);
  const num: React.CSSProperties = { textAlign: 'right', width: 60, fontVariantNumeric: 'tabular-nums' };
  return <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
    <thead><tr style={{ fontSize: 12, color: T.muted }}><th style={{ textAlign: 'left', fontWeight: 600, paddingBottom: 8 }}>{first}</th><th style={{ ...num, fontWeight: 600, paddingBottom: 8 }}>Leads</th><th style={{ ...num, fontWeight: 600, paddingBottom: 8 }}>Hires</th></tr></thead>
    <tbody>{rows.map((r) => <tr key={r.key} style={{ borderTop: `1px solid ${T.hair}` }}>
      <td style={{ padding: '9px 0' }}>{name(r.key)}<div aria-hidden style={{ height: 6, marginTop: 5, width: `${(r.leads / most) * 100}%`, background: BLUE, borderRadius: '0 4px 4px 0' }} /></td>
      <td style={num}>{r.leads}</td><td style={{ ...num, fontWeight: 650 }}>{r.hires}</td></tr>)}</tbody>
  </table>;
}
