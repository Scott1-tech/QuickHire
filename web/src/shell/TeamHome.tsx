/* The manager's home: are we hiring enough, where are people stuck, who needs
   help. Every number opens the place it comes from. */
import React from 'react';
import { session } from './session';
import { Avatar, T, Icon } from '../tasks/lib';
import { useInsightsEngine } from '../insights/useEngine';
import { ACTIVE } from '../insights/state';
import { makeDataset } from '../insights/dataset';
import { rawFromStores } from '../insights/collect';
import { pacing, speedToLead, windowsOf } from '../insights/metrics';
import { SEVERITY_META } from '../insights/config';
import * as S from '../pipes/service';
import { PipeKey } from '../pipes/stages';
import { useEsign } from '../esign/store';
import { docRows } from '../live';
import { appNav } from './nav';
import { requestIntent } from './intents';
import { activeChange, stageCounts, teamRows } from './home';
import { CardGrid, HomeCard, HomeHead, HomeLink, HomeRow, Nothing, page, useLayout } from './homeUi';
import { SigningCard } from './MyDay';
import { GetStartedCard } from './GetStarted';

const DAYS = [{ v: 7, label: '7 days' }, { v: 30, label: '30 days' }, { v: 90, label: '90 days' }];
const mins = (m: number | null) => (m == null ? 'No data' : m < 60 ? `${Math.max(1, Math.round(m))} min` : m < 1440 ? `${(m / 60).toFixed(m < 600 ? 1 : 0)} hr` : `${Math.round(m / 1440)} days`);

export function TeamHome({ headerRight }: { headerRight?: React.ReactNode }) {
  const { res, state, watcher } = useInsightsEngine(); const es = useEsign(); const nav = appNav();
  const [days, setDays] = React.useState(30); const now = Date.now();
  // a live workspace never counts the example history
  const facts = React.useMemo(() => (session ? makeDataset(rawFromStores(), { exampleHistory: false }).facts : res.ds.facts), [res]);
  const p = React.useMemo(() => pacing(facts, now, state.goals.monthly), [facts, state.goals.monthly]); // eslint-disable-line react-hooks/exhaustive-deps
  const w = windowsOf(now, days); const inWin = (t: number, [a, b]: [number, number]) => t >= a && t < b; const leads = facts.leads.filter((l) => inWin(l.createdAt, w.cur)).length, before = facts.leads.filter((l) => inWin(l.createdAt, w.prev)).length;
  const speed = speedToLead(facts.leads, w.cur).v, speedWas = speedToLead(facts.leads, w.prev).v; const fleet = activeChange(S.allDrivers(), now); const defs = S.pipes();
  const issues = res.issues.filter((i) => ACTIVE.includes(i.state?.status || 'open') && (!session || !i.example)); const team = teamRows(defs, S.records, facts, now); const papers = docRows().filter((r) => r.left != null && r.left <= 45).sort((a, b) => a.left! - b.left!);
  const signing = es.envelopes.filter((e) => ['sent', 'viewed', 'partially_signed'].includes(e.status) && !e.deletedAt).sort((a, b) => +new Date(a.sentAt || 0) - +new Date(b.sentAt || 0));
  const openPipe = (k: PipeKey) => { nav.go('pipelines'); requestIntent('openPipe', k); };
  const word = { on_track: 'On track', at_risk: 'Slightly behind', behind: 'Behind' }[p.status];

  const { menu, shown } = useLayout('team', [
    { key: 'numbers', title: 'Key numbers', wide: true, render: () => <section data-home-card="numbers" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 210px), 1fr))', background: '#fff', border: `1px solid ${T.border}`, borderRadius: 14, overflow: 'hidden' }}>
      <Figure label="Hired this month" value={`${p.count}`} of={`of ${p.goal}`} note={`${word}. On pace for ${p.projected}.`} tone={p.status === 'behind' ? 'bad' : p.status === 'on_track' ? 'good' : undefined} bar={p.goal ? p.count / p.goal : 0} mark={p.goal ? p.expectedByNow / p.goal : 0} onClick={() => nav.go('insights')} />
      <Figure label={`New leads, ${days} days`} value={String(leads)} note={before ? `${leads === before ? 'Same as' : `${Math.abs(leads - before)} ${leads > before ? 'more' : 'fewer'} than`} the ${days} days before` : 'Nothing to compare with yet'} tone={before && leads < before * 0.8 ? 'bad' : undefined} onClick={() => openPipe('leads')} />
      <Figure label="First call to a new lead" value={mins(speed)} note={speed == null ? 'Shows once leads are called' : speedWas == null ? 'Half are called faster than this' : `Was ${mins(speedWas)} before`} tone={speed != null && speed > 60 ? 'bad' : speed != null && speed <= 15 ? 'good' : undefined} onClick={() => nav.go('insights')} />
      <Figure label="Active drivers" value={String(fleet.active)} note={`${fleet.joined} joined, ${fleet.left} left in 30 days`} tone={fleet.left > fleet.joined ? 'bad' : undefined} onClick={() => openPipe('active')} />
    </section> },
    { key: 'pipeline', title: 'Where people are', wide: true, render: () => <HomeCard id="pipeline" title="Where people are" action={<HomeLink onClick={() => nav.go('pipelines')}>Open pipelines</HomeLink>}><div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 330px), 1fr))', gap: '6px 32px', padding: '4px 16px 18px' }}>{(['leads', 'hiring'] as PipeKey[]).map((k) => { const rows = stageCounts(defs[k], S.records(k), now); const max = Math.max(1, ...rows.map((r) => r.n)); return <div key={k} role="group" aria-label={defs[k].label}><div style={{ fontSize: 13, fontWeight: 650, color: T.muted, margin: '4px 0 6px' }}>{defs[k].label}</div>{rows.map((r) => <button key={r.key} type="button" onClick={() => openPipe(k)} data-stage-row={r.key} style={{ display: 'grid', gridTemplateColumns: '132px 1fr auto', gap: 10, alignItems: 'center', width: '100%', padding: '6px 0', border: 0, background: 'none', cursor: 'pointer', fontFamily: 'inherit', color: T.text, textAlign: 'left' }}><span style={{ fontSize: 13.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.title}</span><span style={{ height: 14, borderRadius: 4, background: '#F0F1F4' }}><span style={{ display: 'block', height: 14, width: `${(r.n / max) * 100}%`, borderRadius: 4, background: '#3B82F6' }} /></span><span style={{ fontSize: 13, fontVariantNumeric: 'tabular-nums', minWidth: 92, textAlign: 'right' }}><b>{r.n}</b>{r.late > 0 && <span style={{ color: '#C62820' }}>, {r.late} too long</span>}</span></button>)}</div>; })}</div></HomeCard> },
    { key: 'issues', title: 'Problems to fix', render: () => <HomeCard id="issues" title="Problems to fix" count={issues.length} action={<HomeLink onClick={() => nav.go('insights')}>All problems</HomeLink>}>{!issues.length ? <Nothing>No problems found right now.</Nothing> : issues.slice(0, 5).map((i) => { const m = SEVERITY_META[i.severity]; return <HomeRow key={i.id} data-home-issue={i.id} lead={<Icon name={m.icon} size={17} style={{ color: m.color }} />} title={i.title} sub={i.suggestedFix?.label || i.evidence[0]} onClick={() => { nav.go('insights'); requestIntent('openIssue', i.id); }} right={<Icon name="chevronRight" size={15} style={{ color: T.faint }} />} />; })}</HomeCard> },
    { key: 'team', title: 'Team', render: () => <HomeCard id="team" title="Team" action={<HomeLink onClick={() => nav.go('insights')}>Performance</HomeLink>}><div style={{ overflowX: 'auto' }}><table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13.5, fontVariantNumeric: 'tabular-nums' }}><thead><tr>{['', 'Open', 'Late', 'Calls, 7 days', 'Hired'].map((h, i) => <th key={h || 'n'} style={{ padding: '6px 10px 8px', paddingLeft: i ? 10 : 16, paddingRight: i === 4 ? 16 : 10, textAlign: i ? 'right' : 'left', fontSize: 12.5, fontWeight: 600, color: T.faint, whiteSpace: 'nowrap' }}>{h}</th>)}</tr></thead><tbody>{team.map((m) => <tr key={m.id} style={{ borderTop: `1px solid ${T.hair}` }}><td style={{ padding: '9px 10px 9px 16px' }}><span style={{ display: 'inline-flex', gap: 9, alignItems: 'center', fontWeight: 600, whiteSpace: 'nowrap' }}><Avatar name={m.name} size={26} />{m.name}</span></td><td style={num}>{m.open}</td><td style={{ ...num, color: m.overdue ? '#C62820' : T.faint, fontWeight: m.overdue ? 650 : 400 }}>{m.overdue}</td><td style={num}>{m.calls}</td><td style={{ ...num, paddingRight: 16 }}>{m.hires}</td></tr>)}</tbody></table></div></HomeCard> },
    { key: 'papers', title: 'Papers running out', render: () => <HomeCard id="papers" title="Papers running out" count={papers.length} action={<HomeLink onClick={() => nav.go('compliance')}>Compliance</HomeLink>}>{!papers.length ? <Nothing>Nothing expires in the next 45 days.</Nothing> : papers.slice(0, 6).map((r) => <HomeRow key={r.id} title={r.driver} sub={r.doc} onClick={() => nav.openDriver(r.driverId)} right={<span style={{ fontSize: 13, fontWeight: 600, color: r.left! < 0 ? '#C62820' : r.left! <= 14 ? '#A05A00' : T.muted, whiteSpace: 'nowrap' }}>{r.left! < 0 ? 'Expired' : r.left === 0 ? 'Today' : `${r.left} days`}</span>} />)}</HomeCard> },
    { key: 'sign', title: 'Out for signature', render: () => <SigningCard list={signing} /> },
  ]);
  return <div data-team-home style={page}>{watcher}
    <HomeHead title="Team overview" sub={<>{new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}{!session && '. Includes example history.'}</>} right={<><select aria-label="Period" value={days} onChange={(e) => setDays(+e.target.value)} style={{ height: 32, borderRadius: 9, border: `1px solid ${T.border}`, background: '#fff', padding: '0 8px', fontSize: 13, fontFamily: 'inherit', color: T.text }}>{DAYS.map((d) => <option key={d.v} value={d.v}>{d.label}</option>)}</select>{menu}{headerRight}</>} />
    <GetStartedCard />
    <CardGrid cards={shown} />
  </div>;
}
const num: React.CSSProperties = { padding: '9px 10px', textAlign: 'right' };
function Figure({ label, value, of, note, tone, bar, mark, onClick }: { label: string; value: string; of?: string; note: string; tone?: 'good' | 'bad'; bar?: number; mark?: number; onClick: () => void }) {
  return <button type="button" onClick={onClick} data-figure={label} style={{ display: 'flex', flexDirection: 'column', textAlign: 'left', border: 0, boxShadow: `1px 1px 0 ${T.hair}`, background: 'none', padding: '16px 18px', cursor: 'pointer', fontFamily: 'inherit', color: T.text }}>
    <span style={{ display: 'block', fontSize: 13, color: T.muted }}>{label}</span><span style={{ display: 'block', margin: '4px 0 3px', fontSize: 27, fontWeight: 700, letterSpacing: '-0.02em' }}>{value}{of && <span style={{ fontSize: 15, fontWeight: 500, color: T.faint, letterSpacing: 0 }}> {of}</span>}</span>
    {bar != null && <span style={{ position: 'relative', display: 'block', height: 6, borderRadius: 6, background: '#E8EAEE', margin: '4px 0 7px' }}><span style={{ display: 'block', height: 6, borderRadius: 6, width: `${Math.min(100, bar * 100)}%`, background: '#3B82F6' }} /><span title="Where you should be today" style={{ position: 'absolute', top: -3, bottom: -3, width: 2, background: '#1D1D1F', left: `${Math.min(100, (mark || 0) * 100)}%` }} /></span>}
    <span style={{ display: 'block', fontSize: 12.5, lineHeight: 1.4, color: tone === 'bad' ? '#C62820' : tone === 'good' ? '#248A3D' : T.muted }}>{note}</span></button>;
}
