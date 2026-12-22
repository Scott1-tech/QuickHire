/* The row of arrows across the top of a record: click a stage to move there. */
import React from 'react';
import { PipeDef, openStages, stageDef, titleOf } from './lifecycle';

/** Black or white text, whichever reads better on a stage colour. */
export function inkOn(hex: string): string {
  const n = parseInt(hex.slice(1), 16); const c = [n >> 16, (n >> 8) & 255, n & 255].map((x) => { const s = x / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
  const L = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  return (L + 0.05) / 0.053 > 1.05 / (L + 0.05) * 1.35 ? '#1D1D1F' : '#fff';
}
export const arrow = (first: boolean, tip = 10) => `polygon(0 0, calc(100% - ${tip}px) 0, 100% 50%, calc(100% - ${tip}px) 100%, 0 100%${first ? '' : `, ${tip}px 50%`})`;

export function StageBar({ def, stage, onMove }: { def: PipeDef; stage: string; onMove: (s: string) => void }) {
  const open = openStages(def); const cur = stageDef(def, stage);
  const at = open.findIndex((s) => s.name === stage); const [hover, setHover] = React.useState(-1);
  const closed = cur?.final; const color = closed === 'lost' ? '#8E8E93' : hover >= 0 ? open[hover].color : cur?.color || '#8E8E93';
  const upTo = hover >= 0 ? hover : closed ? open.length - 1 : at;
  const ref = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => { ref.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'center' }); }, [stage]);
  return <div ref={ref} role="group" aria-label="Stage" data-stage-bar onMouseLeave={() => setHover(-1)} style={{ display: 'flex', gap: 0, overflowX: 'auto', scrollbarWidth: 'none' }}>
    {open.map((s, i) => { const on = i <= upTo; return <button key={s.name} type="button" aria-current={i === at ? 'step' : undefined} title={i === at ? `Now in ${titleOf(s)}` : `Move to ${titleOf(s)}`} onMouseEnter={() => setHover(i)} onClick={() => s.name !== stage && onMove(s.name)}
      style={{ flex: '1 0 auto', minWidth: 96, height: 32, marginLeft: i ? -6 : 0, padding: '0 18px', border: 0, clipPath: arrow(i === 0), background: on ? color : '#E9ECF0', color: on ? inkOn(color) : '#5D6B7E', fontSize: 12.5, fontWeight: i === at ? 700 : 550, whiteSpace: 'nowrap', cursor: 'pointer', borderRadius: i === 0 ? '6px 0 0 6px' : 0, fontFamily: 'inherit' }}>{titleOf(s)}</button>; })}
  </div>;
}
