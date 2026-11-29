/* <TimeAgo iso="…" /> — a relative time ("5m ago") that shows the exact date
   and time on hover, stays fresh (one shared minute ticker) and is a real
   <time> element for screen readers. */
import React from 'react';

export function fmtRelative(iso: string | number | Date | null | undefined, now = Date.now()): string {
  if (iso == null || iso === '') return '';
  const t = +new Date(iso as any);
  if (!Number.isFinite(t)) return '';
  const diff = now - t;
  const future = diff < 0;
  const m = Math.floor(Math.abs(diff) / 6e4);
  if (m < 1) return future ? 'in a moment' : 'just now';
  const fmt = (n: number, u: string) => (future ? `in ${n}${u}` : `${n}${u} ago`);
  if (m < 60) return fmt(m, 'm');
  const h = Math.floor(m / 60); if (h < 24) return fmt(h, 'h');
  const d = Math.floor(h / 24); if (d < 7) return d === 1 && !future ? 'yesterday' : fmt(d, 'd');
  return new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...(new Date(t).getFullYear() !== new Date(now).getFullYear() ? { year: 'numeric' } : {}) });
}

export function fmtExact(iso: string | number | Date | null | undefined): string {
  if (iso == null || iso === '') return '';
  const d = new Date(iso as any);
  if (!Number.isFinite(+d)) return '';
  return d.toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
}

/* one interval for every mounted <TimeAgo> */
const subs = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | null = null;
function subscribe(fn: () => void) {
  subs.add(fn);
  if (!timer) timer = setInterval(() => subs.forEach((f) => f()), 60_000);
  return () => { subs.delete(fn); if (!subs.size && timer) { clearInterval(timer); timer = null; } };
}

export function TimeAgo({ iso, style, prefix, format }: { iso: string | number | Date | null | undefined; style?: React.CSSProperties; prefix?: string; format?: (iso: any) => string }) {
  const [, force] = React.useReducer((x) => x + 1, 0);
  React.useEffect(() => subscribe(force), []);
  const rel = format ? format(iso) : fmtRelative(iso);
  if (!rel) return null;
  const d = new Date(iso as any);
  return <time dateTime={d.toISOString()} title={fmtExact(iso)} style={{ whiteSpace: 'nowrap', cursor: 'default', ...style }}>{prefix}{rel}</time>;
}

export default TimeAgo;
