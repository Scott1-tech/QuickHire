/* Small pure helpers shared by the Insights engine. */
import { RECRUITERS } from '../pipes/stages';

export const MIN = 6e4;
export const HOUR = 36e5;
export const DAY = 864e5;

export const ts = (x: string | number | null | undefined): number => {
  if (x == null || x === '') return NaN;
  const t = typeof x === 'number' ? x : +new Date(x);
  return isFinite(t) ? t : NaN;
};
export const startOfDay = (t: number) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return +d; };
export const startOfMonth = (t: number) => { const d = new Date(t); d.setDate(1); d.setHours(0, 0, 0, 0); return +d; };
export const prevMonthStart = (t: number) => { const d = new Date(startOfMonth(t)); d.setMonth(d.getMonth() - 1); return +d; };
export const daysInMonth = (t: number) => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate(); };
export const dayKey = (t: number) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export const monthLabel = (t: number) => new Date(t).toLocaleDateString('en-US', { month: 'long' });
export const inRange = (t: number, from: number, to: number) => isFinite(t) && t >= from && t < to;

export function median(xs: number[]): number | null {
  const a = xs.filter((x) => isFinite(x)).sort((x, y) => x - y);
  if (!a.length) return null;
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}
export const sum = (xs: number[]) => xs.reduce((s, x) => s + (isFinite(x) ? x : 0), 0);
export const mean = (xs: number[]) => (xs.length ? sum(xs) / xs.length : null);
export const rate = (n: number, d: number) => (d > 0 ? n / d : null);
export const pct = (r: number | null | undefined, digits = 0) => (r == null || !isFinite(r) ? '—' : `${(r * 100).toFixed(digits)}%`);
export const pts = (a: number | null, b: number | null) => (a == null || b == null ? null : Math.round((a - b) * 100));
/** Two-proportion z-score: is the change from p2 (n2) to p1 (n1) more than noise? */
export function zScore(p1: number, n1: number, p2: number, n2: number): number {
  if (!n1 || !n2) return 0;
  const p = (p1 * n1 + p2 * n2) / (n1 + n2);
  const se = Math.sqrt(p * (1 - p) * (1 / n1 + 1 / n2));
  return se > 0 ? (p1 - p2) / se : 0;
}
export const significant = (p1: number, n1: number, p2: number, n2: number, minZ = 1.96) => Math.abs(zScore(p1, n1, p2, n2)) >= minZ;
export const plural = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`;
export const round1 = (x: number) => Math.round(x * 10) / 10;

export function fmtMinutes(min: number | null | undefined): string {
  if (min == null || !isFinite(min)) return '—';
  if (min < 1) return '<1m';
  if (min < 60) return `${Math.round(min)}m`;
  const h = min / 60;
  if (h < 24) return `${h < 10 ? round1(h) : Math.round(h)}h`;
  return `${Math.round(h / 24)}d`;
}
export const fmtAge = (t: number, now: number) => fmtMinutes((now - t) / MIN);

/** Deterministic PRNG (mulberry32) so example history is stable across reloads. */
export function prng(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export function hash(s: string): number { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
export const fingerprint = (parts: (string | number | null | undefined)[]) => hash(parts.map((p) => String(p ?? '')).join('|')).toString(36);

/** Recruiter id from a display name ("Nina Patel" → NP); '' for Anna / System. */
export function recruiterIdOf(name: string | null | undefined): string {
  const n = String(name || '').trim();
  if (!n || /^(anna|system|automation|quickhire)/i.test(n)) return '';
  const hit = RECRUITERS.find((r) => r.name.toLowerCase() === n.toLowerCase() || r.id === n.toUpperCase());
  return hit ? hit.id : '';
}
export const recruiterNameOf = (id: string) => RECRUITERS.find((r) => r.id === id)?.name || id || 'Unassigned';
export const firstName = (n: string) => String(n || '').split(' ')[0] || n;

/** US state code from "Dallas, TX" / "TX · Class A". */
export function stateOf(...xs: (string | null | undefined)[]): string {
  for (const x of xs) { const m = String(x || '').match(/\b([A-Z]{2})\b/); if (m && m[1] !== 'LL' && m[1] !== 'OO') return m[1]; }
  return 'Unknown';
}

/** Group helper that keeps insertion order. */
export function groupBy<T>(xs: T[], key: (x: T) => string): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const x of xs) { const k = key(x); const a = m.get(k); if (a) a.push(x); else m.set(k, [x]); }
  return m;
}

export function csvEscape(v: any) { const s = String(v ?? ''); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }
export const toCsv = (rows: any[][]) => rows.map((r) => r.map(csvEscape).join(',')).join('\n');
