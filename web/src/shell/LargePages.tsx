/* Compliance, Drivers, Reports and the team overview of a large company. The
   figures come from the server; nothing here is worked out from a part of the people. */
import React from 'react';
import { Btn, EmptyState, Input, Select } from '../esign/ui';
import { T } from '../tasks/lib';
import { api, EVERYONE, isManager } from './session';
import { countPeople, findPeople, startOfToday, useAsk } from './workset';
import { PageHeader } from './PageHeader';
import { SOURCES } from '../recruit/store';
import { fmtDay, pipeOfDriver } from '../pipes/lifecycle';
import { appNav } from './nav';
import { CardGrid, HomeCard, HomeHead, HomeLink, HomeRow, Nothing, page, useLayout } from './homeUi';
import { SigningCard } from './MyDay';
import { useEsign } from '../esign/store';
import { downloadCsv } from '../insights/TeamView';
import { WeeklyEmail } from '../insights/ReportsPage';
import { pipes } from '../pipes/service';
import { useInsightsState } from '../insights/state';
import { openStages, titleOf } from '../pipes/lifecycle';

const DAY = 86400; const nowS = () => Date.now() / 1000; const n0 = (n: number) => n.toLocaleString();
const wrap: React.CSSProperties = { maxWidth: 1240, margin: '0 auto', padding: '26px 24px 110px' };
const card: React.CSSProperties = { background: '#fff', border: `1px solid ${T.border}`, borderRadius: 14, overflow: 'hidden' };
const cell: React.CSSProperties = { padding: '10px 14px', textAlign: 'left', fontSize: 13.5, borderTop: `1px solid ${T.hair}`, whiteSpace: 'nowrap' };
const head: React.CSSProperties = { ...cell, borderTop: 0, fontSize: 12, fontWeight: 600, color: T.muted };
const linkBtn: React.CSSProperties = { border: 0, background: 'none', padding: 0, font: 'inherit', fontWeight: 600, color: '#0066CC', cursor: 'pointer' };
const title = (s: string) => s.replace(/\b\w/g, (c) => c.toUpperCase());
const who = (code: string) => EVERYONE.find((m) => m.code === code)?.name || (code ? code : 'No one yet');
const srcName = (s: string) => SOURCES.find((x) => x.key === s)?.label || (s ? title(s) : 'Unknown');
const State = ({ busy, error, again }: { busy: boolean; error: string; again: () => void }) => (error ? <div role="alert" style={{ padding: '10px 0', fontSize: 13, color: '#B3261E' }}>{error} <button type="button" onClick={again} style={linkBtn}>Try again</button></div> : busy ? <div role="status" style={{ padding: '10px 0', fontSize: 13, color: T.muted }}>Loading…</div> : null);
function Pager({ at, size, total, onAt }: { at: number; size: number; total: number; onAt: (n: number) => void }) {
  if (total <= size) return null;
  return <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '14px 0', fontSize: 13, color: T.muted }}><Btn disabled={!at} onClick={() => onAt(Math.max(0, at - size))}>Previous</Btn><span>{n0(at + 1)} to {n0(Math.min(total, at + size))} of {n0(total)}</span><Btn disabled={at + size >= total} onClick={() => onAt(at + size)}>Next</Btn></div>;
}
const Chips = ({ value, onPick, items }: { value: string; onPick: (k: string) => void; items: [string, string, number?][] }) => <div role="group" aria-label="Show" style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 14 }}>{items.map(([k, l, n]) => <button key={k} type="button" aria-pressed={k === value} data-show={k} onClick={() => onPick(k)} style={{ height: 32, padding: '0 13px', borderRadius: 999, border: `1px solid ${k === value ? '#1D1D1F' : T.border}`, background: k === value ? '#1D1D1F' : '#fff', color: k === value ? '#fff' : T.text, fontSize: 12.5, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}>{l}{n != null && ` ${n0(n)}`}</button>)}</div>;

export function LargeCompliance() {
  const [show, setShow] = React.useState('missing'); const [q, setQ] = React.useState(''); const [at, setAt] = React.useState(0);
  const r = useAsk('papers' + JSON.stringify([show, q, at]), () => api('POST', '/people/papers', { f: { show, q }, limit: 50, skip: at })); const s = r.v?.stats; const t = nowS();
  const state = (x: any) => (x.exp && x.exp < t ? ['Expired', '#C62820'] : x.status === 'missing' ? ['Missing', '#C62820'] : x.status === 'pending' ? ['Needs approval', '#A05A00'] : x.exp && x.exp < t + 30 * DAY ? [`${Math.ceil((x.exp - t) / DAY)} days left`, '#A05A00'] : ['On file', '#248A3D']);
  return <div data-testid="compliance-large" style={wrap}>
    <PageHeader title="Compliance" subtitle="Documents of everyone you are hiring and everyone who drives for you." />
    <Chips value={show} onPick={(k) => { setShow(k); setAt(0); }} items={[['missing', 'Missing or expired', s?.missing], ['exp30', 'Expire in 30 days', s?.exp30], ['approval', 'Needs approval', s?.approval], ['missingcdl', 'Missing CDL', s?.missingcdl], ['missingmed', 'Missing Medical Card', s?.missingmed], ['expcdl', 'Expired CDL', s?.expcdl], ['all', 'All', s?.all]]} />
    <Input aria-label="Search driver or document" placeholder="Search driver or document" value={q} onChange={(e: any) => { setQ(e.target.value); setAt(0); }} style={{ maxWidth: 320, marginBottom: 12 }} />
    <State {...r} />{r.v && (!r.v.items.length ? <div style={card}><EmptyState icon="check" title="Nothing here" body="No document matches this." /></div> : <div style={{ ...card, overflowX: 'auto' }}><table style={{ width: '100%', borderCollapse: 'collapse' }}><thead><tr>{['Driver', 'Document', 'Carrier', 'Expires', 'Status'].map((h) => <th key={h} style={head}>{h}</th>)}</tr></thead>
      <tbody>{r.v.items.map((x: any) => { const [label, color] = state(x); return <tr key={x.driverId + x.key} data-paper={x.driverId}><td style={cell}><button type="button" style={linkBtn} onClick={() => appNav().openDriver(x.driverId)}>{title(x.driver)}</button></td><td style={cell}>{x.name}</td><td style={cell}>{x.carrier || '—'}</td><td style={cell}>{x.exp ? new Date(x.exp * 1000).toLocaleDateString() : '—'}</td><td style={{ ...cell, color, fontWeight: 600 }}>{label}</td></tr>; })}</tbody></table></div>)}
    <Pager at={at} size={50} total={r.v?.total || 0} onAt={setAt} />
  </div>;
}

export function LargeDrivers() {
  const [show, setShow] = React.useState('active'); const [q, setQ] = React.useState(''); const [at, setAt] = React.useState(0);
  const r = useAsk('drivers' + JSON.stringify([show, q, at]), () => findPeople({ collection: 'hire.drivers', ...(show === 'all' ? {} : { pipe: show }), q }, { sort: 'name', limit: 50, skip: at }));
  return <div data-testid="drivers-large" style={wrap}>
    <PageHeader title="Drivers" subtitle={r.v?.total != null ? `${n0(r.v.total)} ${r.v.total === 1 ? 'driver' : 'drivers'}` : ' '} action={<Btn onClick={() => appNav().go('carriers')}>Carriers and trucks</Btn>} />
    <Chips value={show} onPick={(k) => { setShow(k); setAt(0); }} items={[['active', 'Active'], ['hiring', 'Being hired'], ['inactive', 'Inactive'], ['all', 'All']]} />
    <Input aria-label="Search drivers" placeholder="Name, phone, email, truck or carrier" value={q} onChange={(e: any) => { setQ(e.target.value); setAt(0); }} style={{ maxWidth: 340, marginBottom: 12 }} />
    <State {...r} />{r.v && (!r.v.items.length ? <div style={card}><EmptyState icon="users" title="No drivers found" body={q ? 'Try another name or phone number.' : 'Drivers appear here once they are hired.'} /></div> : <div style={{ ...card, overflowX: 'auto' }}><table style={{ width: '100%', borderCollapse: 'collapse' }}><thead><tr>{['Name', 'Stage', 'Phone', 'Carrier', 'Truck', 'Recruiter'].map((h) => <th key={h} style={head}>{h}</th>)}</tr></thead>
      <tbody>{r.v.items.map(({ data: d }: any) => <tr key={d.id} data-driver={d.id}><td style={cell}><button type="button" style={linkBtn} onClick={() => appNav().openDriver(d.id)}>{d.name}</button></td><td style={cell}>{pipeOfDriver(d) === 'active' ? d.activeStage : pipeOfDriver(d) === 'inactive' ? d.inactiveStage : d.stage}</td><td style={cell}>{d.phone || '—'}</td><td style={cell}>{d.carrier || '—'}</td><td style={cell}>{d.truckNo || '—'}</td><td style={cell}>{d.ownerName || '—'}</td></tr>)}</tbody></table></div>)}
    <Pager at={at} size={50} total={r.v?.total || 0} onAt={setAt} />
  </div>;
}

type Totals = { leads: number; applications: number; hires: number }; type Report = { totals: Totals; sources: Record<string, Totals>; recruiters: Record<string, Totals> };
const report = (from: number, to: number, f: any = {}): Promise<Report> => api('POST', '/people/report', { from, to, ...f });
const KINDS: [keyof Totals, string, string][] = [['leads', 'New leads', 'created'], ['applications', 'Applications', 'applied'], ['hires', 'Hired', 'hired']];

export function LargeReports() {
  const [days, setDays] = React.useState(30); const [source, setSource] = React.useState(''); const [recruiter, setRecruiter] = React.useState(''); const [list, setList] = React.useState<{ k: string; label: string; col: string; at: number } | null>(null); const [mail, setMail] = React.useState(false);
  const f = { source, recruiter }; const to = startOfToday() + DAY, from = to - days * DAY;
  const r = useAsk('report' + JSON.stringify([days, f]), async () => ({ now: await report(from, to, f), was: await report(from - days * DAY, from, f) }), 60000);
  const people = useAsk(list ? 'people' + JSON.stringify([list, days, f]) : null, () => findPeople({ archived: true, ...(list!.col === 'created' ? { collection: 'recruit.leads' } : {}), [list!.col + 'From']: from, [list!.col + 'To']: to, ...(source ? { source } : {}), ...(recruiter ? { recruiter } : {}) }, { sort: list!.col, down: true, limit: 50, skip: list!.at }), 600000);
  const rows = (g: 'sources' | 'recruiters', name: (k: string) => string) => Object.entries(r.v?.now[g] || {}).map(([k, v]) => ({ name: name(k), ...v })).sort((a, b) => b.hires - a.hires || b.leads - a.leads);
  const table = (label: string, xs: any[]) => <section style={{ ...card, overflowX: 'auto' }}><table style={{ width: '100%', borderCollapse: 'collapse' }}><thead><tr>{[label, 'Leads', 'Applications', 'Hired'].map((h) => <th key={h} style={head}>{h}</th>)}</tr></thead><tbody>{xs.map((x) => <tr key={x.name}><td style={cell}>{x.name}</td><td style={cell}>{n0(x.leads)}</td><td style={cell}>{n0(x.applications)}</td><td style={cell}>{n0(x.hires)}</td></tr>)}</tbody></table></section>;
  const csv = () => downloadCsv('quickhire-report.csv', [['', 'Leads', 'Applications', 'Hired'], ...[...rows('sources', srcName), ...rows('recruiters', who)].map((x) => [x.name, x.leads, x.applications, x.hires].map(String))]);
  return <div data-testid="reports-large" style={wrap}>
    <PageHeader title="Reports" subtitle="Counted over everyone in your company, including archived people." action={<span style={{ display: 'flex', gap: 8 }}>{isManager && <Btn icon="mail" onClick={() => setMail(true)}>Email every Monday</Btn>}<Btn icon="download" disabled={!r.v} onClick={csv}>Export</Btn></span>} />
    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 16 }}>
      <Select aria-label="Dates" value={String(days)} onChange={(v: string) => setDays(+v)} options={[7, 30, 90, 365].map((d) => ({ value: String(d), label: `Last ${d} days` }))} style={{ width: 160 }} />
      <Select aria-label="Source" value={source} onChange={setSource} options={[{ value: '', label: 'Every source' }, ...SOURCES.map((s) => ({ value: s.key, label: s.label }))]} style={{ width: 180 }} />
      <Select aria-label="Recruiter" value={recruiter} onChange={setRecruiter} options={[{ value: '', label: 'Every recruiter' }, { value: 'none', label: 'No one yet' }, ...EVERYONE.map((m) => ({ value: m.code, label: m.name || m.email }))]} style={{ width: 180 }} />
    </div><State {...r} />
    {r.v && <><div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(200px,1fr))', gap: 14, marginBottom: 16 }}>{KINDS.map(([k, label, col]) => { const a = r.v!.now.totals[k], b = r.v!.was.totals[k]; return <button key={k} type="button" data-step={k} onClick={() => setList({ k, label, col, at: 0 })} style={{ ...card, padding: '14px 18px', textAlign: 'left', cursor: 'pointer', fontFamily: 'inherit', color: T.text }}><div style={{ fontSize: 13, color: T.muted }}>{label}</div><div style={{ fontSize: 27, fontWeight: 700 }}>{n0(a)}</div><div style={{ fontSize: 12.5, color: T.muted }}>{n0(b)} in the {days} days before</div></button>; })}</div>
      {list && <section style={{ ...card, padding: '14px 18px', marginBottom: 16 }}><div style={{ display: 'flex', justifyContent: 'space-between' }}><b style={{ fontSize: 14.5 }}>{list.label}</b><Btn onClick={() => setList(null)}>Close</Btn></div><State {...people} />{people.v?.items.map((i: any) => <div key={i.id} data-person={i.data.name} style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 0', borderTop: `1px solid ${T.hair}`, fontSize: 13.5 }}><button type="button" style={linkBtn} onClick={() => (i.c === 'recruit.leads' ? appNav().openLead(i.id) : appNav().openDriver(i.id))}>{i.data.name}</button><span style={{ color: T.muted }}>{fmtDay(list.col === 'hired' ? i.data.hireDate : list.col === 'applied' ? i.data.appliedAt : i.data.createdAt)}</span></div>)}<Pager at={list.at} size={50} total={people.v?.total || 0} onAt={(at) => setList({ ...list, at })} /></section>}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,420px),1fr))', gap: 16 }}>{table('Source', rows('sources', srcName))}{table('Recruiter', rows('recruiters', who))}</div></>}
    {mail && <WeeklyEmail onClose={() => setMail(false)} />}
  </div>;
}

export function LargeInsights() {
  return <div style={wrap}><PageHeader title="Insights" subtitle="Problem finding and team performance." /><div style={card}><EmptyState icon="chart" title="Not available for a company this size yet" body="Insights reads every record in your browser, which only works for up to 1,500 people. Reports and the team overview count everyone." action={<Btn kind="primary" onClick={() => appNav().go('reports')}>Open Reports</Btn>} /></div></div>;
}

export function LargeTeamHome({ headerRight }: { headerRight?: React.ReactNode }) {
  const nav = appNav(); const es = useEsign(); const goal = useInsightsState().goals.monthly; const month = new Date(); month.setDate(1); month.setHours(0, 0, 0, 0); const end = startOfToday() + DAY;
  const r = useAsk('home' + end, async () => { const [m, now, was, all, papers, leads, hiring] = await Promise.all([report(+month / 1000, end), report(end - 30 * DAY, end), report(end - 60 * DAY, end - 30 * DAY), api('GET', '/people/pipes'), api('POST', '/people/papers', { f: { show: 'exp30' }, limit: 6 }), countPeople({ pipe: 'leads' }, {}), countPeople({ pipe: 'hiring' }, {})]); return { m, now, was, all, papers, late: leads.overdue + hiring.overdue, noPlan: leads.noNext + hiring.noNext }; }, 60000);
  const v = r.v; const defs = pipes(); const sum = (p: string) => Object.values<number>(v?.all[p] || {}).reduce((a, b) => a + b, 0);
  const signing = es.envelopes.filter((e) => ['sent', 'viewed', 'partially_signed'].includes(e.status) && !e.deletedAt).sort((a, b) => +new Date(a.sentAt || 0) - +new Date(b.sentAt || 0));
  const fig = (label: string, value: number, note: string, go: string) => <button key={label} type="button" data-figure={label} onClick={() => nav.go(go)} style={{ border: 0, background: 'none', textAlign: 'left', padding: '16px 18px', cursor: 'pointer', fontFamily: 'inherit', color: T.text }}><span style={{ display: 'block', fontSize: 13, color: T.muted }}>{label}</span><b style={{ display: 'block', fontSize: 27, margin: '4px 0' }}>{n0(value)}</b><span style={{ fontSize: 12.5, color: T.muted }}>{note}</span></button>;
  const { menu, shown } = useLayout('teamlarge', !v ? [] : [
    { key: 'numbers', title: 'Key numbers', wide: true, render: () => <section style={{ ...card, display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,190px),1fr))' }}>{fig('Hired this month', v.m.totals.hires, `Goal: ${n0(goal)}`, 'reports')}{fig('New leads, 30 days', v.now.totals.leads, `${n0(v.was.totals.leads)} in the 30 days before`, 'reports')}{fig('Active drivers', sum('active'), 'Working now', 'drivers')}{fig('Follow-ups overdue', v.late, `${n0(v.noPlan)} people without a next step`, 'pipelines')}</section> },
    { key: 'pipeline', title: 'Where people are', render: () => <HomeCard id="pipeline" title="Where people are" action={<HomeLink onClick={() => nav.go('pipelines')}>Open pipelines</HomeLink>}>{(['leads', 'hiring'] as const).flatMap((p) => openStages(defs[p]).map((s) => <HomeRow key={p + s.name} title={titleOf(s)} sub={defs[p].label} onClick={() => nav.go('pipelines')} right={<b>{n0(v.all[p]?.[s.name] || 0)}</b>} />))}</HomeCard> },
    { key: 'team', title: 'Team, 30 days', render: () => <HomeCard id="team" title="Team, 30 days" action={<HomeLink onClick={() => nav.go('reports')}>Reports</HomeLink>}>{Object.entries(v.now.recruiters).sort((a, b) => b[1].hires - a[1].hires).slice(0, 10).map(([k, x]) => <HomeRow key={k} title={who(k)} sub={`${n0(x.leads)} leads`} onClick={() => nav.go('reports')} right={<b>{n0(x.hires)} hired</b>} />)}</HomeCard> },
    { key: 'papers', title: 'Papers running out', render: () => <HomeCard id="papers" title="Papers running out" count={v.papers.total} action={<HomeLink onClick={() => nav.go('compliance')}>Compliance</HomeLink>}>{!v.papers.items.length ? <Nothing>Nothing expires in the next 30 days.</Nothing> : v.papers.items.map((x: any) => <HomeRow key={x.driverId + x.key} title={title(x.driver)} sub={x.name} onClick={() => nav.openDriver(x.driverId)} right={new Date(x.exp * 1000).toLocaleDateString()} />)}</HomeCard> },
    { key: 'sign', title: 'Out for signature', render: () => <SigningCard list={signing} /> },
  ]);
  return <div data-team-home style={page}><HomeHead title="Team overview" sub={new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })} right={<>{menu}{headerRight}</>} /><State {...r} /><CardGrid cards={shown} /></div>;
}
