/* Small shared UI pieces for Insights (built on the QuickHire design system). */
import React from 'react';
import { Hover } from '../lib/dc';
import { T, Icon, avatarColor, initials } from '../tasks/lib';
import { SEVERITY_META, CATEGORY_META, type Severity, type Category } from './config';
import type { RecordRef } from './types';

export const BG = '#F5F6F8';
export const card: React.CSSProperties = { background: '#fff', border: `1px solid ${T.border}`, borderRadius: 12, boxShadow: '0 1px 2px rgba(0,0,0,0.03)' };

export function Section({ title, desc, right, children, style, pad = 18, id }: { title: React.ReactNode; desc?: React.ReactNode; right?: React.ReactNode; children: React.ReactNode; style?: React.CSSProperties; pad?: number; id?: string }) {
  return <section id={id} style={{ ...card, minWidth: 0, ...style }}>
    <header style={{ display: 'flex', alignItems: 'flex-start', gap: 12, padding: `14px ${pad || 18}px ${pad ? 0 : 12}px`, flexWrap: 'wrap' }}>
      <div style={{ flex: 1, minWidth: 180 }}>
        <h2 style={{ margin: 0, fontSize: 15, fontWeight: 700, letterSpacing: '-0.01em' }}>{title}</h2>
        {desc && <div style={{ fontSize: 12.5, color: T.muted, marginTop: 3, lineHeight: 1.45 }}>{desc}</div>}
      </div>
      {right}
    </header>
    <div style={{ padding: pad }}>{children}</div>
  </section>;
}

export function SevPill({ severity, size = 'md' }: { severity: Severity; size?: 'sm' | 'md' }) {
  const m = SEVERITY_META[severity];
  return <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, height: size === 'sm' ? 20 : 22, padding: '0 8px', borderRadius: 999, background: m.bg, color: m.color, fontSize: 11.5, fontWeight: 650, whiteSpace: 'nowrap' }}>
    <Icon name={m.icon} size={12} />{m.label}
  </span>;
}

export function CategoryChip({ category }: { category: Category }) {
  const m = CATEGORY_META[category];
  return <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, height: 22, padding: '0 8px', borderRadius: 999, background: '#F2F2F7', color: T.muted, fontSize: 11.5, fontWeight: 600, whiteSpace: 'nowrap' }}><Icon name={m.icon} size={12} />{m.label}</span>;
}

export function ExampleChip({ title = 'Uses example baseline history because this workspace does not have enough real history yet. Turn it off with the Example history switch.' }: { title?: string }) {
  return <span title={title} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, height: 20, padding: '0 7px', borderRadius: 6, background: 'rgba(242,166,0,0.13)', color: '#8a5a00', fontSize: 10.5, fontWeight: 700, letterSpacing: '0.02em', whiteSpace: 'nowrap', textTransform: 'uppercase' }}>Example data</span>;
}

export function Person({ id, name, size = 22 }: { id?: string | null; name: string; size?: number }) {
  return <span title={name} style={{ width: size, height: size, flex: 'none', borderRadius: 999, background: avatarColor(name), color: '#fff', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: Math.round(size * 0.4), fontWeight: 700 }}>{initials(name) || id}</span>;
}

export function RecordChip({ r, onOpen }: { r: RecordRef; onOpen?: (r: RecordRef) => void }) {
  const clickable = !!onOpen && (r.kind === 'lead' || r.kind === 'driver' || r.kind === 'envelope');
  const icon = r.kind === 'lead' ? 'userPlus' : r.kind === 'driver' ? 'truck' : r.kind === 'envelope' ? 'sign' : r.kind === 'recruiter' ? 'user' : r.kind === 'source' ? 'target' : 'tag';
  const body = <>
    <Icon name={icon} size={12} />
    <span style={{ fontWeight: 600, color: T.text }}>{r.name}</span>
    {r.detail && <span style={{ color: T.faint, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 220 }}>· {r.detail}</span>}
    {r.example && <span title="Example record (demo data)" style={{ fontSize: 9.5, fontWeight: 700, color: '#8a5a00', background: 'rgba(242,166,0,0.13)', borderRadius: 4, padding: '1px 4px' }}>EX</span>}
  </>;
  const base: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: 5, maxWidth: '100%', height: 26, padding: '0 9px', borderRadius: 8, border: `1px solid ${T.border}`, background: '#FAFAFB', color: T.muted, fontSize: 12, fontFamily: 'inherit', whiteSpace: 'nowrap', overflow: 'hidden' };
  if (!clickable) return <span style={base}>{body}</span>;
  return <Hover as="button" type="button" onClick={() => onOpen!(r)} title={`Open ${r.name}`} style={{ ...base, cursor: 'pointer' }} hover={{ background: 'rgba(0,122,255,0.06)', borderColor: 'rgba(0,122,255,0.3)' }}>{body}</Hover>;
}

export function Tile({ label, value, sub, children, tone, icon }: { label: string; value: React.ReactNode; sub?: React.ReactNode; children?: React.ReactNode; tone?: string; icon?: string }) {
  return <div style={{ ...card, padding: '14px 16px', minWidth: 0 }}>
    <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: T.muted, fontWeight: 600 }}>{icon && <Icon name={icon} size={13} style={{ color: tone || T.faint }} />}{label}</div>
    <div style={{ fontSize: 26, fontWeight: 700, letterSpacing: '-0.02em', marginTop: 6, fontVariantNumeric: 'tabular-nums', color: T.text, lineHeight: 1.1 }}>{value}</div>
    {sub && <div style={{ fontSize: 12, color: T.muted, marginTop: 6, lineHeight: 1.4 }}>{sub}</div>}
    {children}
  </div>;
}

/** Delta vs a previous value: arrow icon + signed text, coloured by whether the move is good. */
export function Delta({ value, prev, better = 'up', fmt }: { value: number | null; prev: number | null; better?: 'up' | 'down'; fmt: (n: number) => string }) {
  if (value == null || prev == null || !isFinite(value) || !isFinite(prev)) return <span style={{ fontSize: 11.5, color: T.faint }}>—</span>;
  const d = value - prev;
  if (Math.abs(d) < 1e-9) return <span style={{ fontSize: 11.5, color: T.faint }}>no change</span>;
  const good = better === 'up' ? d > 0 : d < 0;
  return <span title={`Previous: ${fmt(prev)}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 3, fontSize: 11.5, fontWeight: 650, color: good ? '#0a7a1c' : '#b42828', whiteSpace: 'nowrap' }}>
    <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden>{d > 0 ? <path d="M12 19V5M5 12l7-7 7 7" /> : <path d="M12 5v14M19 12l-7 7-7-7" />}</svg>
    {fmt(Math.abs(d))}<span style={{ color: T.faint, fontWeight: 500 }}> vs {fmt(prev)}</span>
  </span>;
}

export const tintBtn: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: 6, height: 32, padding: '0 12px', borderRadius: 9, border: 'none', background: 'rgba(0,122,255,0.10)', color: '#0066CC', fontSize: 12.5, fontWeight: 650, cursor: 'pointer', fontFamily: 'inherit', whiteSpace: 'nowrap' };
export const quietBtn: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: 6, height: 32, padding: '0 10px', borderRadius: 9, border: `1px solid rgba(0,0,0,0.1)`, background: '#fff', color: T.text, fontSize: 12.5, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', whiteSpace: 'nowrap' };
export { T, Icon };
