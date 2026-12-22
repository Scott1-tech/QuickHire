/* Small pieces shared by the pipeline views. */
import { initials } from '../team/store';
import React from 'react';
import { Icon, T } from '../tasks/lib';
import { owner, svc, dueLabel } from './store';
import { BUCKETS, OUTCOMES, bucketOf, hasActivity, outcomeOf, stageColor, textOn } from './boardModel';

/** What every view needs from the pipeline page. */
export type ViewProps = {
  leads: any[];
  selected: Set<string>;
  toggle: (id: string) => void;
  onOpen: (id: string) => void;
  /** Moves leads to a stage; outcomes that need a reason ask for it first. */
  move: (ids: string[], stageName: string) => void;
  toast: (message: string, kind?: string) => void;
};

/** Dragging a selected lead drags the whole selection. */
export const dragSet = (id: string, selected: Set<string>) => (selected.has(id) ? [...selected] : [id]);

export function OwnerDot({ id, size = 24 }: { id: string; size?: number }) {
  return <span title={owner(id)?.name || 'Unassigned'} style={{ width: size, height: size, flex: 'none', borderRadius: 999, background: owner(id) ? '#5B7C99' : '#8E9AA5', color: '#fff', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: size * 0.42, fontWeight: 700 }}>{owner(id) ? initials(owner(id)!.name) : '?'}</span>;
}

export function Check({ on, onClick, label }: any) {
  return <button role="checkbox" aria-checked={on} aria-label={label} onClick={(e) => { e.stopPropagation(); onClick(); }} style={{ width: 18, height: 18, flex: 'none', padding: 0, borderRadius: 5, border: `1.5px solid ${on ? '#007AFF' : '#B8C0C8'}`, background: on ? '#007AFF' : '#fff', color: '#fff', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>{on && <Icon name="check" size={12} />}</button>;
}

/** Planned activity with its red (overdue) / green (today) counter. */
export function ActivityLine({ l }: { l: any }) {
  const b = bucketOf(l); const tone = b === 'overdue' ? '#C62820' : b === 'today' ? '#2F7D00' : T.muted;
  if (!hasActivity(l)) return <span style={{ fontSize: 12, color: T.faint }}>No activity planned</span>;
  return <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 0, fontSize: 12, color: tone }}>
    {(b === 'overdue' || b === 'today') && <span aria-label={b} style={{ minWidth: 16, height: 16, flex: 'none', borderRadius: 999, background: b === 'overdue' ? '#E0352B' : '#3E8E00', color: '#fff', fontSize: 10.5, fontWeight: 700, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>1</span>}
    <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{l.nextAction.title}{l.nextAction.due ? ` · ${dueLabel(l.nextAction.due)}` : ''}</span>
  </span>;
}

/** Clickable stage bar. Filled up to the lead's current stage; hover previews a move. */
export function StageBar({ l, move }: { l: any; move: ViewProps['move'] }) {
  const [hover, setHover] = React.useState(-1);
  const stages = svc.stages().filter((s: any) => !outcomeOf(s.name));
  const done = outcomeOf(l.stageName); const at = stages.findIndex((s: any) => s.name === l.stageName);
  const upTo = hover >= 0 ? hover : done ? stages.length : at;
  const color = done && hover < 0 ? done.color : stageColor(stages[Math.max(0, Math.min(upTo, stages.length - 1))]);
  return <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 14 }}>
    <div onMouseLeave={() => setHover(-1)} style={{ flex: 1, minWidth: 0, display: 'flex', gap: 2 }}>
      {stages.map((s: any, i: number) => <button key={s.id} title={s.name} aria-current={i === at ? 'step' : undefined} onMouseEnter={() => setHover(i)} onClick={() => move([l.id], s.name)}
        style={{ flex: '1 1 0', minWidth: 0, height: 32, border: 'none', cursor: 'pointer', padding: '0 14px 0 16px', fontSize: 12, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', background: i <= upTo ? color : '#E6EAED', color: i <= upTo ? textOn(color) : '#535C69', clipPath: `polygon(0 0, calc(100% - 9px) 0, 100% 50%, calc(100% - 9px) 100%, 0 100%${i ? ', 9px 50%' : ''})` }}>{s.name}</button>)}
    </div>
    <div style={{ flex: 'none', display: 'flex', gap: 4 }}>
      {OUTCOMES.map((o) => <button key={o.stage} aria-pressed={done === o} onClick={() => move([l.id], o.stage)} style={{ height: 32, padding: '0 10px', borderRadius: 8, border: `1px solid ${o.color}`, background: done === o ? o.color : '#fff', color: done === o ? '#fff' : o.color, fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>{o.label}</button>)}
    </div>
  </div>;
}

