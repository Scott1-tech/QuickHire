/* Hand-written SVG charts for Insights. Quiet by construction: one axis, thin
   marks (≤ 24px bars with a 4px rounded data-end, square at the baseline),
   2px lines, hairline solid grids, a legend whenever there are ≥ 2 series, a
   hover tooltip on every mark, and text in text inks (never the series color). */
import React from 'react';
import { T } from '../tasks/lib';
import { PALETTE } from './config';

export const INK = { primary: '#1D1D1F', secondary: '#6E6E73', faint: '#8E8E93', grid: 'rgba(0,0,0,0.07)', surface: '#ffffff' };
/** Current period = series blue; previous period = a lighter step of the same ramp. */
export const CUR = PALETTE[0];
export const PREV = '#84b9f3';

export type ChartFmt = 'int' | 'num' | 'pct' | 'min' | 'days' | 'usd' | 'score';
export function fmtChart(v: number | null | undefined, fmt: ChartFmt): string {
  if (v == null || !isFinite(v)) return '—';
  switch (fmt) {
    case 'pct': return `${Math.round(v * 100)}%`;
    case 'usd': return `$${Math.round(v).toLocaleString('en-US')}`;
    case 'min': return v < 60 ? `${Math.round(v)}m` : `${(v / 60).toFixed(1).replace(/\.0$/, '')}h`;
    case 'days': return `${Math.round(v)}d`;
    case 'int': case 'score': return Math.round(v).toLocaleString('en-US');
    default: return v >= 10 ? String(Math.round(v)) : v.toFixed(1).replace(/\.0$/, '');
  }
}

/** Bar path: square at the baseline (x0), 4px rounded data-end. */
function hbar(x0: number, y: number, w: number, h: number, r = 4) {
  if (w <= 0) return '';
  const rr = Math.min(r, w, h / 2);
  return `M${x0},${y} H${x0 + w - rr} Q${x0 + w},${y} ${x0 + w},${y + rr} V${y + h - rr} Q${x0 + w},${y + h} ${x0 + w - rr},${y + h} H${x0} Z`;
}
function vbar(x: number, yBase: number, w: number, h: number, r = 4, roundTop = true) {
  if (h <= 0) return '';
  const rr = roundTop ? Math.min(r, h, w / 2) : 0;
  const y = yBase - h;
  return `M${x},${yBase} V${y + rr} Q${x},${y} ${x + rr},${y} H${x + w - rr} Q${x + w},${y} ${x + w},${y + rr} V${yBase} Z`;
}

export function Legend({ items }: { items: { label: string; color: string; dash?: boolean; line?: boolean }[] }) {
  return <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, fontSize: 11.5, color: INK.secondary, marginBottom: 8 }}>
    {items.map((i) => <span key={i.label} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
      {i.line ? <svg width="18" height="8" aria-hidden><line x1="1" y1="4" x2="17" y2="4" stroke={i.color} strokeWidth="2" strokeLinecap="round" strokeDasharray={i.dash ? '3 3' : undefined} /></svg>
        : <span style={{ width: 10, height: 10, borderRadius: 3, background: i.color, display: 'inline-block' }} />}
      {i.label}
    </span>)}
  </div>;
}

/** Track a container's pixel width so SVG text stays at its true size (no viewBox scaling). */
function useWidthOf(ref: React.RefObject<HTMLElement>, fallback = 560) {
  const [w, setW] = React.useState(fallback);
  React.useLayoutEffect(() => {
    const el = ref.current; if (!el) return;
    const set = () => setW(Math.max(220, Math.round(el.clientWidth || fallback)));
    set();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(set); ro.observe(el); return () => ro.disconnect();
  }, [ref, fallback]);
  return w;
}

/* Floating tooltip shared by the charts. */
function useTip() {
  const [tip, setTip] = React.useState<{ x: number; y: number; lines: string[] } | null>(null);
  const ref = React.useRef<HTMLDivElement>(null);
  const show = (e: React.MouseEvent | React.FocusEvent, lines: string[]) => {
    const box = ref.current?.getBoundingClientRect(); if (!box) return;
    const p = 'clientX' in e ? { x: e.clientX, y: e.clientY } : (() => { const r = (e.target as Element).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top }; })();
    setTip({ x: p.x - box.left, y: p.y - box.top, lines });
  };
  const node = tip ? <div role="tooltip" style={{ position: 'absolute', left: Math.min(Math.max(8, tip.x + 12), (ref.current?.clientWidth || 300) - 180), top: Math.max(0, tip.y - 40), pointerEvents: 'none', background: '#1D1D1F', color: '#fff', borderRadius: 8, padding: '6px 9px', fontSize: 11.5, lineHeight: 1.45, boxShadow: '0 6px 18px rgba(0,0,0,0.18)', zIndex: 5, maxWidth: 200, whiteSpace: 'normal' }}>{tip.lines.map((l, i) => <div key={i} style={{ fontWeight: i === 0 ? 650 : 400 }}>{l}</div>)}</div> : null;
  return { ref, show, hide: () => setTip(null), node };
}

/** Paired horizontal bars (this vs previous period), one row per segment. */
export function PairedBars({ rows, fmt, legend = ['This period', 'Previous period'], max: maxIn, labelWidth = 120 }: { rows: { label: string; value: number | null; prev?: number | null; highlight?: boolean; note?: string }[]; fmt: ChartFmt; legend?: [string, string] | null; max?: number; labelWidth?: number }) {
  const t = useTip();
  const paired = rows.some((r) => r.prev != null);
  const max = maxIn ?? Math.max(1e-9, ...rows.flatMap((r) => [r.value || 0, r.prev || 0]));
  const barH = paired ? 9 : 14, gap = 2, rowH = paired ? 34 : 30;
  const W = 320, valW = 52;
  return <div ref={t.ref} style={{ position: 'relative' }}>
    {paired && legend && <Legend items={[{ label: legend[0], color: CUR }, { label: legend[1], color: PREV }]} />}
    <div role="table" aria-label="Bar chart" style={{ display: 'flex', flexDirection: 'column' }}>
      {rows.map((r) => {
        const lines = [r.label, `${paired ? legend?.[0] || 'Now' : 'Value'}: ${fmtChart(r.value, fmt)}`, ...(paired ? [`${legend?.[1] || 'Before'}: ${fmtChart(r.prev, fmt)}`] : []), ...(r.note ? [r.note] : [])];
        return <div key={r.label} role="row" tabIndex={0} onMouseMove={(e) => t.show(e, lines)} onMouseLeave={t.hide} onFocus={(e) => t.show(e, lines)} onBlur={t.hide}
          style={{ display: 'flex', alignItems: 'center', gap: 10, height: rowH, borderRadius: 8, padding: '0 6px', background: r.highlight ? 'rgba(37,125,224,0.07)' : 'transparent', outline: 'none' }}>
          <div role="cell" style={{ width: labelWidth, flex: 'none', fontSize: 12.5, color: INK.primary, fontWeight: r.highlight ? 650 : 500, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={r.label}>{r.label}</div>
          <div role="cell" aria-hidden style={{ flex: 1, minWidth: 40, display: 'flex', flexDirection: 'column', gap, borderLeft: `1px solid ${INK.grid}`, padding: '4px 0' }}>
            <div style={{ height: barH, width: `${Math.max(0, ((r.value || 0) / max) * 100)}%`, minWidth: r.value ? 2 : 0, background: CUR, borderRadius: '0 4px 4px 0' }} />
            {paired && <div style={{ height: barH, width: `${Math.max(0, ((r.prev || 0) / max) * 100)}%`, minWidth: r.prev ? 2 : 0, background: PREV, borderRadius: '0 4px 4px 0' }} />}
          </div>
          <div role="cell" style={{ width: valW, flex: 'none', textAlign: 'right', fontSize: 12.5, fontVariantNumeric: 'tabular-nums', color: INK.primary, fontWeight: 600 }}>
            {fmtChart(r.value, fmt)}{paired && <div style={{ fontSize: 10.5, color: INK.faint, fontWeight: 500 }}>{fmtChart(r.prev, fmt)}</div>}
          </div>
        </div>;
      })}
    </div>
    {t.node}
  </div>;
}

/** Vertical columns, optionally stacked (real + example), single y axis. */
export function Columns({ data, height = 150, stackLabels, fmt = 'int' }: { data: { label: string; parts: number[]; tip?: string }[]; height?: number; stackLabels?: string[]; fmt?: ChartFmt }) {
  const t = useTip();
  const colors = [CUR, PREV];
  const max = Math.max(1, ...data.map((d) => d.parts.reduce((a, b) => a + b, 0)));
  const step = max <= 5 ? 1 : max <= 12 ? 2 : Math.ceil(max / 5);
  const top = Math.ceil(max / step) * step;
  const W = useWidthOf(t.ref), padL = 26, padB = 20, H = height, plotH = H - padB - 6;
  const band = (W - padL) / data.length; const bw = Math.min(24, band * 0.56);
  const y = (v: number) => 6 + plotH - (v / top) * plotH;
  return <div ref={t.ref} style={{ position: 'relative' }}>
    {stackLabels && stackLabels.length > 1 && <Legend items={stackLabels.map((l, i) => ({ label: l, color: colors[i] }))} />}
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} style={{ display: 'block', overflow: 'visible', maxWidth: '100%' }} role="img" aria-label="Column chart">
      {Array.from({ length: top / step + 1 }, (_, i) => i * step).map((v) => <g key={v}>
        <line x1={padL} x2={W} y1={y(v)} y2={y(v)} stroke={INK.grid} strokeWidth="1" />
        <text x={padL - 6} y={y(v) + 3.5} textAnchor="end" fontSize="10" fill={INK.faint}>{v}</text>
      </g>)}
      {data.map((d, i) => {
        const x = padL + band * i + (band - bw) / 2;
        let acc = 0; const total = d.parts.reduce((a, b) => a + b, 0);
        const lines = [d.label, ...(stackLabels ? d.parts.map((p, j) => `${stackLabels[j]}: ${fmtChart(p, fmt)}`) : [`${fmtChart(total, fmt)}`]), ...(d.tip ? [d.tip] : [])];
        const lastNonZero = d.parts.map((p, j) => (p > 0 ? j : -1)).reduce((a, b) => Math.max(a, b), -1);
        return <g key={i} onMouseMove={(e) => t.show(e as any, lines)} onMouseLeave={t.hide} tabIndex={0} onFocus={(e) => t.show(e as any, lines)} onBlur={t.hide} style={{ outline: 'none' }}>
          <rect x={padL + band * i} y={0} width={band} height={H - padB} fill="transparent" />
          {d.parts.map((p, j) => {
            if (p <= 0) return null;
            const h = (p / top) * plotH; const base = y(acc) - (acc > 0 ? 2 : 0); acc += p;
            return <path key={j} d={vbar(x, base, bw, Math.max(0, h - (j > 0 ? 2 : 0)), 4, j === lastNonZero)} fill={colors[j % colors.length]} />;
          })}
          {(band >= 44 || i % 2 === 0) && <text x={x + bw / 2} y={H - 5} textAnchor="middle" fontSize="10" fill={INK.faint}>{d.label}</text>}
        </g>;
      })}
    </svg>
    {t.node}
  </div>;
}

export function Sparkline({ values, width = 96, height = 26, color = CUR, label, fmt = 'num' }: { values: (number | null)[]; width?: number; height?: number; color?: string; label: string; fmt?: ChartFmt }) {
  const t = useTip();
  const pts = values.map((v, i) => ({ v, i })).filter((p) => p.v != null) as { v: number; i: number }[];
  if (pts.length < 2) return <span style={{ fontSize: 11, color: INK.faint }}>Not enough data</span>;
  const max = Math.max(...pts.map((p) => p.v)), min = Math.min(0, ...pts.map((p) => p.v));
  const x = (i: number) => 3 + (i / Math.max(1, values.length - 1)) * (width - 6);
  const y = (v: number) => 3 + (height - 6) - ((v - min) / Math.max(1e-9, max - min)) * (height - 6);
  const d = pts.map((p, k) => `${k ? 'L' : 'M'}${x(p.i).toFixed(1)},${y(p.v).toFixed(1)}`).join(' ');
  const last = pts[pts.length - 1];
  return <span ref={t.ref as any} style={{ position: 'relative', display: 'inline-block' }}>
    <svg width={width} height={height} role="img" aria-label={`${label}: last value ${fmtChart(last.v, fmt)}`} onMouseLeave={t.hide}
      onMouseMove={(e) => { const r = (e.currentTarget as SVGElement).getBoundingClientRect(); const i = Math.round(((e.clientX - r.left - 3) / (width - 6)) * (values.length - 1)); const v = values[Math.max(0, Math.min(values.length - 1, i))]; t.show(e, [label, `${values.length - 1 - i === 0 ? 'Today' : `${values.length - 1 - i}d ago`}: ${fmtChart(v, fmt)}`]); }}>
      <path d={d} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={x(last.i)} cy={y(last.v)} r="3.5" fill={color} stroke={INK.surface} strokeWidth="2" />
    </svg>
    {t.node}
  </span>;
}

/** Cumulative hires vs goal pace + projection for the month. */
export function PacingChart({ daily, goal, height = 190 }: { daily: { day: number; actual: number | null; target: number; projected: number | null }[]; goal: number; height?: number }) {
  const t = useTip();
  const W = useWidthOf(t.ref), padL = 26, padB = 22, padT = 8, H = height, plotH = H - padB - padT;
  const max = Math.max(goal, ...daily.map((d) => Math.max(d.actual || 0, d.projected || 0)), 1);
  const step = max <= 6 ? 1 : max <= 16 ? 2 : max <= 40 ? 5 : Math.ceil(max / 6 / 5) * 5;
  const top = Math.ceil(max / step) * step;
  const n = daily.length;
  const x = (day: number) => padL + ((day - 1) / Math.max(1, n - 1)) * (W - padL - 8);
  const y = (v: number) => padT + plotH - (v / top) * plotH;
  const path = (pts: { day: number; v: number }[]) => pts.map((p, i) => `${i ? 'L' : 'M'}${x(p.day).toFixed(1)},${y(p.v).toFixed(1)}`).join(' ');
  const actual = daily.filter((d) => d.actual != null).map((d) => ({ day: d.day, v: d.actual as number }));
  const proj = daily.filter((d) => d.projected != null).map((d) => ({ day: d.day, v: d.projected as number }));
  const target = daily.map((d) => ({ day: d.day, v: d.target }));
  const last = actual[actual.length - 1];
  const [hover, setHover] = React.useState<number | null>(null);
  return <div ref={t.ref} style={{ position: 'relative' }}>
    <Legend items={[{ label: 'Hires so far', color: CUR, line: true }, { label: 'Projection at current pace', color: CUR, line: true, dash: true }, { label: `Goal pace (${goal})`, color: '#9A9AA0', line: true }]} />
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} style={{ display: 'block', overflow: 'visible', maxWidth: '100%' }} role="img" aria-label={`Cumulative hires this month: ${last?.v ?? 0} so far, goal ${goal}`}
      onMouseLeave={() => { setHover(null); t.hide(); }}
      onMouseMove={(e) => {
        const r = (e.currentTarget as SVGElement).getBoundingClientRect(); const px = ((e.clientX - r.left) / r.width) * W;
        const day = Math.max(1, Math.min(n, Math.round(((px - padL) / (W - padL - 8)) * (n - 1)) + 1)); setHover(day);
        const d = daily[day - 1];
        t.show(e, [`Day ${day}`, ...(d.actual != null ? [`Hires so far: ${d.actual}`] : []), ...(d.projected != null && d.actual == null ? [`Projected: ${d.projected.toFixed(1)}`] : []), `Goal pace: ${d.target.toFixed(1)}`]);
      }}>
      {Array.from({ length: top / step + 1 }, (_, i) => i * step).map((v) => <g key={v}>
        <line x1={padL} x2={W - 8} y1={y(v)} y2={y(v)} stroke={INK.grid} strokeWidth="1" />
        <text x={padL - 6} y={y(v) + 3.5} textAnchor="end" fontSize="10" fill={INK.faint}>{v}</text>
      </g>)}
      {[1, 8, 15, 22, n].filter((d, i, a) => a.indexOf(d) === i && d <= n).map((d) => <text key={d} x={x(d)} y={H - 6} textAnchor="middle" fontSize="10" fill={INK.faint}>{d}</text>)}
      <path d={path(target)} fill="none" stroke="#9A9AA0" strokeWidth="1.5" />
      {proj.length > 1 && <path d={path(proj)} fill="none" stroke={CUR} strokeWidth="2" strokeDasharray="4 4" strokeLinecap="round" />}
      {actual.length > 1 && <path d={path(actual)} fill="none" stroke={CUR} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />}
      {hover != null && <line x1={x(hover)} x2={x(hover)} y1={padT} y2={padT + plotH} stroke="rgba(0,0,0,0.18)" strokeWidth="1" />}
      {last && <>
        <circle cx={x(last.day)} cy={y(last.v)} r="4.5" fill={CUR} stroke={INK.surface} strokeWidth="2" />
        <text x={Math.min(x(last.day) + 8, W - 60)} y={y(last.v) - 10} fontSize="11" fontWeight="650" fill={INK.primary}>{last.v} so far</text>
      </>}
      <text x={W - 10} y={y(goal) - 6} textAnchor="end" fontSize="10.5" fill={INK.secondary}>Goal {goal}</text>
    </svg>
    {t.node}
  </div>;
}

/** Status badge: colour + icon + label (never colour alone). */
export function StatusBadge({ tone, label }: { tone: 'good' | 'warning' | 'critical'; label: string }) {
  const c = { good: ['#0aac23', 'rgba(10,172,35,0.1)', '#0a7a1c'], warning: ['#fbb315', 'rgba(251,179,21,0.16)', '#8a5a00'], critical: ['#dc3c3d', 'rgba(220,60,61,0.1)', '#b42828'] }[tone];
  const icon = tone === 'good' ? <path d="M20 6 9 17l-4-4" /> : tone === 'warning' ? <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></> : <><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z" /><path d="M12 9v4" /><path d="M12 17h.01" /></>;
  return <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, height: 22, padding: '0 8px', borderRadius: 999, background: c[1], color: c[2], fontSize: 11.5, fontWeight: 650, whiteSpace: 'nowrap' }}>
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke={c[0]} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>{icon}</svg>{label}
  </span>;
}
export { T };
