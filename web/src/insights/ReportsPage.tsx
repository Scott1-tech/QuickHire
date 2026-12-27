/* Reports: choose dates, a source or a recruiter, and open any number to see
   the people behind it. */
import React from 'react';
import { Btn, Drawer, EmptyState, Field, Input, Modal, Select, Toggle, useWidth } from '../esign/ui';
import { T, Avatar } from '../tasks/lib';
import { api, isManager, session, TEAM, EVERYONE } from '../shell/session';
import { store as hire, useHire } from '../hire/store';
import { useRecruit, store as recruit } from '../recruit/store';
import { useEsign } from '../esign/store';
import { usePersistentState } from '../shell/prefs';
import { rawFromStores } from './collect';
import { buildFacts } from './facts';
import { useInsightsState } from './state';
import { recruiterIdOf } from './util';
import { downloadCsv } from './TeamView';
import { buildReport, minutes, money, Preset, PRESETS, rangeOf, reportCsv, sourceName, Who } from './report';

const card: React.CSSProperties = { background: '#fff', border: `1px solid ${T.border}`, borderRadius: 14, padding: 18, minWidth: 0 };
const num: React.CSSProperties = { border: 0, background: 'none', padding: 0, font: 'inherit', color: '#0066CC', cursor: 'pointer', fontVariantNumeric: 'tabular-nums' };
type Show = (title: string, people: Who[]) => void;
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

export function ReportsPage({ openDriver, openLead, go }: { openDriver?: (id: string) => void; openLead?: (id: string) => void; go?: (p: string) => void }) {
  useHire(); useRecruit(); useEsign(); const st = useInsightsState(); const narrow = useWidth() < 760;
  const [f, setF] = usePersistentState<{ preset: Preset; from: string; to: string; source: string; recruiter: string }>('qh_reports_v1', { preset: '30', from: today(), to: today(), source: '', recruiter: '' }, (v: any) => v && typeof v.preset === 'string');
  const set = (p: Partial<typeof f>) => setF((x: any) => ({ ...x, ...p })); const [list, setList] = React.useState<{ title: string; people: Who[] } | null>(null); const [mail, setMail] = React.useState(false);
  const facts = buildFacts(rawFromStores()); const r = buildReport(facts, hire.drivers, rangeOf(f.preset, f), { source: f.source, recruiter: f.recruiter }, st.spend, (d) => recruiterIdOf(d.ownerName));
  const show: Show = (title, people) => people.length && setList({ title, people });
  const sources = [...new Set([...recruit.leads.map((l: any) => l.source), ...hire.drivers.map((d: any) => d.source)])].filter(Boolean) as string[];
  const top = Math.max(1, ...r.steps.map((s) => s.people.length)); const empty = r.steps.every((s) => !s.people.length && !s.prev);
  return <div data-testid="reports" style={{ maxWidth: 1240, margin: '0 auto', padding: narrow ? '18px 16px 110px' : '26px 28px 110px' }}>
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', marginBottom: 16 }}><h1 style={{ fontSize: narrow ? 24 : 28, fontWeight: 700, letterSpacing: '-0.02em', margin: 0, flex: '1 1 200px' }}>Reports</h1>
      {session && isManager && <Btn icon="mail" onClick={() => setMail(true)}>Email every Monday</Btn>}<Btn icon="download" onClick={() => downloadCsv('quickhire-report.csv', reportCsv(r))}>Export</Btn></div>
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 18 }}>
      <Select aria-label="Dates" value={f.preset} onChange={(v: Preset) => set({ preset: v })} options={PRESETS.map(([value, label]) => ({ value, label }))} style={{ width: 160 }} />
      {f.preset === 'own' && <><Input type="date" aria-label="From" value={f.from} max={f.to} onChange={(e: any) => set({ from: e.target.value })} style={{ width: 150 }} /><Input type="date" aria-label="To" value={f.to} min={f.from} onChange={(e: any) => set({ to: e.target.value })} style={{ width: 150 }} /></>}
      <Select aria-label="Source" value={f.source} onChange={(v: string) => set({ source: v })} options={[{ value: '', label: 'Every source' }, ...sources.map((s) => ({ value: s, label: sourceName(s) }))]} style={{ width: 180 }} />
      <Select aria-label="Recruiter" value={f.recruiter} onChange={(v: string) => set({ recruiter: v })} options={[{ value: '', label: 'Every recruiter' }, ...EVERYONE.map((m) => ({ value: m.code, label: m.name || m.email }))]} style={{ width: 180 }} />
    </div>
    {empty ? <div style={card}><EmptyState icon="chart" title="Nothing in these dates" body="Choose a longer period, or clear the source and recruiter." /></div> : <>
      <div style={{ display: 'grid', gridTemplateColumns: narrow ? 'minmax(0,1fr)' : 'minmax(0,1.6fr) minmax(0,1fr)', gap: 16 }}>
        <section style={card}><h2 style={h2}>From lead to hire</h2><p style={sub}>Each step counts what happened in these dates, next to the same length of time before.</p>
          {r.steps.map((s) => <div key={s.key} data-step={s.key} style={{ display: 'grid', gridTemplateColumns: '104px minmax(60px,1fr) 92px', gap: 12, alignItems: 'center', padding: '9px 0' }}>
            <span style={{ fontSize: 13.5 }}>{s.label}</span><span aria-hidden style={{ height: 18, background: '#F0F1F4', borderRadius: 4, overflow: 'hidden' }}><span style={{ display: 'block', height: '100%', width: `${(s.people.length / top) * 100}%`, background: '#2A78D6', borderRadius: '0 4px 4px 0' }} /></span>
            <span style={{ textAlign: 'right', fontSize: 12.5, color: T.muted }}><Num n={s.people.length} label={s.label} onClick={() => show(s.label, s.people)} big /> <Change now={s.people.length} prev={s.prev} /></span></div>)}</section>
        <div style={{ display: 'grid', gap: 16, alignContent: 'start' }}>
          <Figure title="Days from application to hire" value={r.daysToHire.v == null ? '—' : String(Math.round(r.daysToHire.v))} before={r.daysToHire.prev == null ? '' : `${Math.round(r.daysToHire.prev)} before`} onOpen={() => show('Days to hire', r.daysToHire.people)} n={r.daysToHire.people.length} />
          <Figure title="Time to first contact" value={minutes(r.firstContact.v)} before={r.firstContact.prev == null ? '' : `${minutes(r.firstContact.prev)} before`} onOpen={() => show('First contact, slowest first', r.firstContact.people)} n={r.firstContact.people.length} />
          <Figure title="Cost per hire" value={money(r.costPerHire)} before={r.costPerHire == null ? (Object.keys(st.spend).length ? 'No hires from sources with spend' : 'Enter what you spend per source in Insights, Goals') : r.missingSpend.length ? `Not counted, no spend entered: ${r.missingSpend.join(', ')}` : ''} />
        </div>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: narrow ? 'minmax(0,1fr)' : 'repeat(2,minmax(0,1fr))', gap: 16, marginTop: 16 }}>
        <section style={card}><h2 style={h2}>Where people come from</h2><Table head={['Source', 'Leads', 'Hires', 'Cost per hire']} rows={r.sources.map((s) => [s.label, <Num key="l" n={s.leads.length} label={`${s.label} leads`} onClick={() => show(`Leads from ${s.label}`, s.leads)} />, <Num key="h" n={s.hires.length} label={`${s.label} hires`} onClick={() => show(`Hired from ${s.label}`, s.hires)} />, money(s.cost)])} /></section>
        <section style={card}><h2 style={h2}>By recruiter</h2><Table head={['Recruiter', 'Leads', 'Hires']} rows={r.recruiters.map((x) => [x.label, <Num key="l" n={x.leads.length} label={`${x.label} leads`} onClick={() => show(`${x.label}: leads`, x.leads)} />, <Num key="h" n={x.hires.length} label={`${x.label} hires`} onClick={() => show(`${x.label}: hired`, x.hires)} />])} /></section>
      </div>
      {r.weeks.length > 1 && <section style={{ ...card, marginTop: 16 }}><h2 style={h2}>Hires per week</h2><Weeks weeks={r.weeks} show={show} /></section>}
    </>}
    {list && <Drawer title={list.title} subtitle={`${list.people.length} ${list.people.length === 1 ? 'person' : 'people'}`} onClose={() => setList(null)} width={420}>{list.people.map((p, i) => <button key={p.kind + p.id + i} type="button" data-person={p.name} onClick={() => { setList(null); if (p.kind === 'lead') openLead ? openLead(p.id) : go?.('pipelines'); else openDriver?.(p.id); }} style={{ display: 'flex', alignItems: 'center', gap: 11, width: '100%', border: 0, borderTop: i ? `1px solid ${T.hair}` : 0, background: 'none', padding: '11px 2px', textAlign: 'left', cursor: 'pointer', fontFamily: 'inherit', color: T.text }}><Avatar name={p.name} size={30} /><span style={{ flex: 1, minWidth: 0 }}><strong style={{ display: 'block', fontSize: 14 }}>{p.name}</strong><span style={{ fontSize: 12.5, color: T.muted }}>{p.note}</span></span></button>)}</Drawer>}
    {mail && <WeeklyEmail onClose={() => setMail(false)} />}
  </div>;
}
const h2: React.CSSProperties = { fontSize: 15.5, fontWeight: 650, margin: '0 0 6px' }; const sub: React.CSSProperties = { fontSize: 13, color: T.muted, margin: '0 0 8px' };
function Num({ n, label, onClick, big }: { n: number; label: string; onClick: () => void; big?: boolean }) { return n ? <button type="button" aria-label={`${label}: ${n}. Show people`} onClick={onClick} style={{ ...num, fontWeight: 650, fontSize: big ? 17 : 13.5 }}>{n}</button> : <span style={{ fontSize: big ? 17 : 13.5, color: T.faint }}>0</span>; }
function Change({ now, prev }: { now: number; prev: number }) { const d = now - prev; return <span style={{ color: d > 0 ? '#248A3D' : d < 0 ? '#C62820' : T.muted }}>{d > 0 ? `+${d}` : d < 0 ? `−${-d}` : 'same'}</span>; }
function Figure({ title, value, before, onOpen, n }: { title: string; value: string; before: string; onOpen?: () => void; n?: number }) {
  return <section style={{ ...card, padding: '14px 18px' }}><div style={{ fontSize: 13, color: T.muted }}>{title}</div><div style={{ fontSize: 26, fontWeight: 700, letterSpacing: '-0.02em', margin: '2px 0' }}>{value}</div>{before && <div style={{ fontSize: 12.5, color: T.muted }}>{before}</div>}{!!n && <button type="button" onClick={onOpen} style={{ ...num, fontSize: 13, fontWeight: 600, marginTop: 4 }}>Show {n === 1 ? 'the person' : `${n} people`}</button>}</section>;
}
function Table({ head, rows }: { head: string[]; rows: React.ReactNode[][] }) {
  if (!rows.length) return <p style={sub}>Nobody in these dates.</p>;
  return <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13.5 }}><thead><tr>{head.map((x, i) => <th key={x} style={{ textAlign: i ? 'right' : 'left', fontWeight: 600, fontSize: 12.5, color: T.muted, padding: '6px 0' }}>{x}</th>)}</tr></thead><tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} style={{ textAlign: j ? 'right' : 'left', padding: '9px 0', borderTop: `1px solid ${T.hair}` }}>{c}</td>)}</tr>)}</tbody></table>;
}
function Weeks({ weeks, show }: { weeks: { label: string; people: Who[] }[]; show: Show }) {
  const max = Math.max(1, ...weeks.map((w) => w.people.length)); const skip = Math.ceil(weeks.length / 9);
  return <div style={{ display: 'flex', gap: 6, alignItems: 'flex-end', height: 150, marginTop: 14 }}>{weeks.map((w, i) => <button key={i} type="button" disabled={!w.people.length} title={`Week of ${w.label}: ${w.people.length} hired`} aria-label={`Week of ${w.label}: ${w.people.length} hired`} onClick={() => show(`Hired in the week of ${w.label}`, w.people)} style={{ flex: 1, minWidth: 0, height: '100%', border: 0, background: 'none', padding: 0, display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', alignItems: 'center', cursor: w.people.length ? 'pointer' : 'default', fontFamily: 'inherit', fontSize: 12, color: T.muted }}>
    <span style={{ fontWeight: 650, color: T.text }}>{w.people.length || ''}</span><span style={{ width: '100%', maxWidth: 30, height: `${(w.people.length / max) * 100}px`, minHeight: 2, background: w.people.length ? '#2A78D6' : '#E4E6EA', borderRadius: '4px 4px 0 0', margin: '3px 0 6px' }} /><span style={{ whiteSpace: 'nowrap', height: 16 }}>{i % skip === 0 ? w.label : ''}</span></button>)}</div>;
}

export function WeeklyEmail({ onClose }: { onClose: () => void }) {
  const [v, setV] = React.useState<{ enabled: boolean; to: string[]; canEmail: boolean } | null>(null); const [err, setErr] = React.useState(''); const [busy, setBusy] = React.useState(false);
  React.useEffect(() => { api('GET', '/reports/weekly').then(setV).catch((e) => setErr(e?.message || 'Could not be loaded')); }, []);
  const save = async () => { setBusy(true); setErr(''); try { await api('PUT', '/reports/weekly', { enabled: v!.enabled, to: v!.to, tz: Intl.DateTimeFormat().resolvedOptions().timeZone }); onClose(); } catch (e: any) { setErr(e?.message || 'It could not be saved'); setBusy(false); } };
  return <Modal title="Email every Monday" subtitle="Last week’s leads, applications and hires, next to the week before." onClose={onClose} footer={<><Btn onClick={onClose}>Cancel</Btn><Btn kind="primary" disabled={!v || busy} onClick={save}>Save</Btn></>}>
    {v && <><label style={{ display: 'flex', alignItems: 'center', gap: 12, fontSize: 14, marginBottom: 16 }}><Toggle on={v.enabled} onChange={() => setV({ ...v, enabled: !v.enabled })} label="Send the email" />Send it on Monday mornings</label>
      <Field label="Who gets it">{TEAM.map((m) => { const on = v.to.includes(m.id); return <label key={m.id} style={{ display: 'flex', gap: 9, alignItems: 'center', padding: '6px 0', fontSize: 14 }}><input type="checkbox" checked={on} onChange={() => setV({ ...v, to: on ? v.to.filter((x) => x !== m.id) : [...v.to, m.id] })} />{m.name}</label>; })}</Field>
      {!v.canEmail && <p style={{ fontSize: 13, color: '#A05A00' }}>Email isn’t connected on the server yet, so nothing will be sent.</p>}</>}
    {err && <p role="alert" style={{ color: '#C62820', fontSize: 13.5 }}>{err}</p>}
  </Modal>;
}
