/* The same people, arranged by when something is due: a board of time columns
   (drag to reschedule) and a month calendar. */
import React from 'react';
import { T, Icon } from '../tasks/lib';
import { PipeDef, dueBucket, isOpen, nextStepOf, stageDef, stageOf, titleOf, fmtDay, suggestedNextStep, ownerOf } from './lifecycle';
import { recruiterName } from './stages';
import { IconButton, PersonAvatar, SmallBtn, BLUE } from './ui';

interface Props { def: PipeDef; rows: any[]; onOpen: (id: string) => void; onPlan: (id: string, title: string, due: Date) => void }
const day = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); d.setHours(9, 0, 0, 0); return d; };
const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();
const planTitle = (def: PipeDef, r: any) => nextStepOf(def.key, r)?.title || suggestedNextStep(stageOf(def.key, r));

function useDrop(onDrop: (id: string, key: string) => void) {
  const [over, setOver] = React.useState<string | null>(null);
  return { over, zone: (key: string) => ({
    onDragOver: (e: React.DragEvent) => { e.preventDefault(); if (over !== key) setOver(key); },
    onDragLeave: (e: React.DragEvent) => { if (!(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node)) setOver(null); },
    onDrop: (e: React.DragEvent) => { e.preventDefault(); setOver(null); const id = e.dataTransfer.getData('text/plain'); if (id) onDrop(id, key); },
  }) };
}

export function ActivityBoard({ def, rows, onOpen, onPlan }: Props) {
  const now = Date.now(); const left = 7 - ((new Date().getDay() + 6) % 7) - 1; // days left in this week (Mon–Sun)
  const COLS: { key: string; label: string; color: string; due: Date | null; test: (d: string | null | undefined, has: boolean) => boolean }[] = [
    { key: 'overdue', label: 'Overdue', color: '#FF5752', due: null, test: (d, h) => h && dueBucket(d ?? null, now) === 'overdue' },
    { key: 'today', label: 'Due today', color: '#7BD500', due: new Date(now + 36e5), test: (d, h) => h && dueBucket(d ?? null, now) === 'today' },
    { key: 'week', label: 'Due this week', color: '#2FC6F6', due: day(Math.max(1, left)), test: (d, h) => h && !!d && dueBucket(d, now) === 'later' && +new Date(d) < +day(left + 1) - 9 * 36e5 },
    { key: 'next', label: 'Due next week', color: '#55D0E0', due: day(left + 1), test: (d, h) => h && !!d && +new Date(d) >= +day(left + 1) - 9 * 36e5 && +new Date(d) < +day(left + 8) - 9 * 36e5 },
    { key: 'far', label: 'After two weeks', color: '#A8ADB4', due: day(left + 8), test: (d, h) => h && (!d || +new Date(d) >= +day(left + 8) - 9 * 36e5) },
    { key: 'idle', label: 'Nothing planned', color: '#FFA900', due: null, test: (_d, h) => !h },
  ];
  const people = rows.filter((r) => isOpen(def, r));
  const { over, zone } = useDrop((id, key) => { const c = COLS.find((x) => x.key === key); const r = people.find((x) => x.id === id); if (c?.due && r) onPlan(id, planTitle(def, r), c.due); });
  return <div data-testid="activities" style={{ flex: 1, minHeight: 0, overflow: 'auto hidden', paddingBottom: 12 }}><div style={{ display: 'flex', height: '100%', width: 'max-content', minWidth: '100%' }}>
    {COLS.map((c) => { const list = people.filter((r) => { const n = nextStepOf(def.key, r); return c.test(n?.due, !!n); }).sort((a, b) => +new Date(nextStepOf(def.key, a)?.due || 0) - +new Date(nextStepOf(def.key, b)?.due || 0));
      return <section key={c.key} {...(c.due ? zone(c.key) : {})} data-due={c.key} aria-label={c.label} style={{ flex: '1 0 220px', maxWidth: 340, display: 'flex', flexDirection: 'column', minHeight: 0, borderRight: '1px solid rgba(0,0,0,0.05)', background: over === c.key ? 'rgba(0,122,255,0.08)' : 'transparent' }}>
        <header style={{ flex: 'none', padding: '4px 10px 10px' }}><div style={{ height: 4, borderRadius: 9, background: c.color, marginBottom: 9 }} /><b style={{ fontSize: 13 }}>{c.label}</b> <span style={{ fontSize: 12.5, color: T.faint }}>({list.length})</span></header>
        <div style={{ flex: 1, overflowY: 'auto', padding: '0 5px 20px', display: 'flex', flexDirection: 'column', gap: 8 }}>
          {list.slice(0, 60).map((r) => { const n = nextStepOf(def.key, r); const st = stageDef(def, stageOf(def.key, r)); return <article key={r.id} draggable onDragStart={(e) => { e.dataTransfer.setData('text/plain', r.id); e.dataTransfer.effectAllowed = 'move'; }} tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter') onOpen(r.id); }} onClick={() => onOpen(r.id)} data-card={r.id} style={{ background: '#fff', borderRadius: 8, borderLeft: `3px solid ${c.color}`, padding: '10px 11px', cursor: 'pointer', boxShadow: '0 1px 2px rgba(0,0,0,0.07)' }}>
            <div style={{ fontSize: 13.5, fontWeight: 650, color: '#0B66C3' }}>{r.name}</div>
            {n ? <div style={{ fontSize: 12.5, marginTop: 5 }}>{n.title}{n.due && <span style={{ color: T.faint }}> · {fmtDay(n.due)}</span>}</div> : <SmallBtn label={`Plan: ${planTitle(def, r)}`} icon="plus" onClick={() => onPlan(r.id, planTitle(def, r), day(1))} style={{ marginTop: 7, height: 26, fontSize: 11.5, maxWidth: '100%', overflow: 'hidden' }} />}
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 8, fontSize: 11.5, color: T.muted }}><span style={{ width: 8, height: 8, borderRadius: 3, background: st?.color }} />{titleOf(st)}<span style={{ flex: 1 }} /><PersonAvatar name={recruiterName(ownerOf(def.key, r))} size={20} /></div>
          </article>; })}
        </div>
      </section>; })}
  </div></div>;
}

export function PlanCalendar({ def, rows, onOpen, onPlan }: Props) {
  const [month, setMonth] = React.useState(() => { const d = new Date(); d.setDate(1); d.setHours(9, 0, 0, 0); return d; });
  const { over, zone } = useDrop((id, key) => { const r = rows.find((x) => x.id === id); if (r) onPlan(id, planTitle(def, r), new Date(+key)); });
  const start = new Date(month); start.setDate(1 - ((month.getDay() + 6) % 7));
  const days = Array.from({ length: 42 }, (_, i) => { const d = new Date(start); d.setDate(start.getDate() + i); return d; });
  const planned = rows.filter((r) => isOpen(def, r) && nextStepOf(def.key, r)?.due);
  const step = (n: number) => setMonth((m) => { const d = new Date(m); d.setMonth(d.getMonth() + n); return d; });
  return <div data-testid="plan-calendar" style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', background: '#fff', borderRadius: 12, marginBottom: 14, overflow: 'hidden' }}>
    <div style={{ flex: 'none', display: 'flex', alignItems: 'center', gap: 4, padding: '10px 14px' }}><b style={{ fontSize: 15, minWidth: 150 }}>{month.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</b><IconButton icon="chevronLeft" label="Previous month" onClick={() => step(-1)} /><IconButton icon="chevronRight" label="Next month" onClick={() => step(1)} /><SmallBtn label="Today" onClick={() => { const d = new Date(); d.setDate(1); d.setHours(9, 0, 0, 0); setMonth(d); }} /></div>
    <div style={{ flex: 'none', display: 'grid', gridTemplateColumns: 'repeat(7,1fr)', fontSize: 11.5, color: T.faint, padding: '0 0 6px', textAlign: 'center' }}>{days.slice(0, 7).map((d) => <span key={+d}>{d.toLocaleDateString(undefined, { weekday: 'short' })}</span>)}</div>
    <div style={{ flex: 1, minHeight: 0, overflow: 'auto', display: 'grid', gridTemplateColumns: 'repeat(7,minmax(0,1fr))', gridAutoRows: 'minmax(92px,1fr)' }}>
      {days.map((d) => { const list = planned.filter((r) => sameDay(new Date(nextStepOf(def.key, r)!.due!), d)); const today = sameDay(d, new Date()); const key = String(+d);
        return <div key={key} {...zone(key)} style={{ borderTop: `1px solid ${T.hair}`, borderRight: `1px solid ${T.hair}`, padding: 5, minWidth: 0, background: over === key ? 'rgba(0,122,255,0.08)' : d.getMonth() === month.getMonth() ? '#fff' : '#FAFAFB' }}>
          <span style={{ display: 'inline-flex', minWidth: 21, height: 21, alignItems: 'center', justifyContent: 'center', borderRadius: 99, fontSize: 12, fontWeight: today ? 700 : 500, background: today ? BLUE : 'transparent', color: today ? '#fff' : d.getMonth() === month.getMonth() ? T.text : T.faint }}>{d.getDate()}</span>
          {list.slice(0, 4).map((r) => <button key={r.id} type="button" draggable onDragStart={(e) => e.dataTransfer.setData('text/plain', r.id)} onClick={() => onOpen(r.id)} title={`${r.name}: ${nextStepOf(def.key, r)!.title}`} style={{ display: 'block', width: '100%', marginTop: 3, padding: '3px 6px', border: 0, borderRadius: 5, borderLeft: `3px solid ${stageDef(def, stageOf(def.key, r))?.color}`, background: '#F2F5F8', fontSize: 11.5, textAlign: 'left', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', cursor: 'pointer', fontFamily: 'inherit', color: T.text }}>{r.name}</button>)}
          {list.length > 4 && <div style={{ fontSize: 11, color: T.faint, padding: '3px 6px' }}>{list.length - 4} more</div>}
        </div>; })}
    </div>
    {!planned.length && <div style={{ flex: 'none', padding: 14, textAlign: 'center', fontSize: 13, color: T.muted }}><Icon name="calendar" size={14} style={{ verticalAlign: -2 }} /> Nothing is planned yet. Use “Activity” on a card to plan a call.</div>}
  </div>;
}
