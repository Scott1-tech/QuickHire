/* Shared pieces of the two home views, including the "Customize" menu. */
import React from 'react';
import { T, Icon } from '../tasks/lib';
import { Btn, Dropdown, IconButton } from '../esign/ui';
import { Layout, arrange } from './home';
import { getPrefs, setPrefs, usePrefs } from './prefs';

export function HomeCard({ title, count, action, children, id }: { title: string; count?: number; action?: React.ReactNode; children: React.ReactNode; id?: string }) {
  return <section data-home-card={id} style={{ background: '#fff', border: `1px solid ${T.border}`, borderRadius: 14, overflow: 'hidden' }}>
    <header style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '14px 16px 10px' }}><h2 style={{ margin: 0, fontSize: 15, fontWeight: 700, letterSpacing: '-0.01em' }}>{title}</h2>{!!count && <span style={{ fontSize: 13, color: T.faint, fontVariantNumeric: 'tabular-nums' }}>{count}</span>}<span style={{ flex: 1 }} />{action}</header>{children}
  </section>;
}
export const HomeLink = ({ children, onClick }: any) => <button type="button" onClick={onClick} style={{ border: 0, background: 'none', padding: '4px 0', color: '#0066CC', fontSize: 13, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}>{children}</button>;
export const Nothing = ({ children }: any) => <p style={{ margin: 0, padding: '4px 16px 18px', fontSize: 13.5, color: T.muted }}>{children}</p>;
export function HomeRow({ lead, title, sub, right, onClick, ...rest }: any) {
  return <div {...rest} style={{ display: 'flex', alignItems: 'center', gap: 11, padding: 'var(--qh-row-py, 11px) 16px', borderTop: `1px solid ${T.hair}` }}>{lead}
    <button type="button" onClick={onClick} style={{ flex: 1, minWidth: 0, textAlign: 'left', border: 0, background: 'none', padding: 0, cursor: 'pointer', fontFamily: 'inherit', color: T.text }}><span style={{ display: 'block', fontSize: 13.5, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{title}</span>{sub && <span style={{ display: 'block', fontSize: 12.5, color: T.muted, marginTop: 1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{sub}</span>}</button>{right}</div>;
}

export interface CardDef { key: string; title: string; wide?: boolean; render: () => React.ReactNode }
export function useLayout(view: string, cards: CardDef[]) {
  const prefs = usePrefs(); const keys = cards.map((c) => c.key); const at = arrange(prefs.home?.[view], keys);
  const save = (l: Layout | undefined) => setPrefs({ home: { ...getPrefs().home, [view]: l } });
  const move = (k: string, by: number) => { const o = [...at.order]; const i = o.indexOf(k), j = i + by; if (j < 0 || j >= o.length) return; [o[i], o[j]] = [o[j], o[i]]; save({ ...at, order: o }); };
  const menu = <Dropdown align="right" width={290} trigger={<Btn size="sm" icon="settings" data-testid="home-customize">Customize</Btn>}>{() => <div style={{ padding: 4 }} onClick={(e) => e.stopPropagation()}>
    {at.order.map((k, i) => { const c = cards.find((x) => x.key === k)!; const on = !at.hidden.includes(k); return <div key={k} style={{ display: 'flex', alignItems: 'center', gap: 2, padding: '3px 4px 3px 8px' }}><label style={{ flex: 1, display: 'flex', gap: 9, alignItems: 'center', fontSize: 13.5, cursor: 'pointer', minWidth: 0 }}><input type="checkbox" checked={on} onChange={() => save({ ...at, hidden: on ? [...at.hidden, k] : at.hidden.filter((x) => x !== k) })} style={{ width: 16, height: 16, accentColor: '#007AFF' }} />{c.title}</label><IconButton icon="arrowUp" size={28} title={`Move ${c.title} up`} disabled={!i} onClick={() => move(k, -1)} /><IconButton icon="arrowDown" size={28} title={`Move ${c.title} down`} disabled={i === at.order.length - 1} onClick={() => move(k, 1)} /></div>; })}
    <button type="button" onClick={() => save(undefined)} style={{ margin: '6px 4px 2px', border: 0, background: 'none', color: '#0066CC', fontSize: 13, fontWeight: 600, padding: 6, cursor: 'pointer', fontFamily: 'inherit' }}>Reset</button></div>}</Dropdown>;
  return { menu, shown: at.order.filter((k) => !at.hidden.includes(k)).map((k) => cards.find((c) => c.key === k)!) };
}
/** Two columns that keep the chosen order; wide cards take the full row. */
export function CardGrid({ cards }: { cards: CardDef[] }) {
  const groups: CardDef[][] = []; cards.forEach((c) => { const last = groups[groups.length - 1]; if (c.wide || !last || last[0].wide) groups.push([c]); else last.push(c); });
  return <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>{groups.map((g) => g[0].wide ? <div key={g[0].key}>{g[0].render()}</div> : <div key={g[0].key} style={{ display: 'flex', flexWrap: 'wrap', gap: 18, alignItems: 'flex-start' }}>{[0, 1].map((col) => { const list = g.filter((_, i) => i % 2 === col); return list.length ? <div key={col} style={{ flex: '1 1 380px', minWidth: 0, maxWidth: '100%', display: 'flex', flexDirection: 'column', gap: 18 }}>{list.map((c) => <React.Fragment key={c.key}>{c.render()}</React.Fragment>)}</div> : null; })}</div>)}</div>;
}
export function HomeHead({ title, sub, right }: { title: string; sub: React.ReactNode; right: React.ReactNode }) {
  return <div style={{ display: 'flex', alignItems: 'flex-end', gap: 14, flexWrap: 'wrap', marginBottom: 18 }}><div style={{ flex: '1 1 260px', minWidth: 0 }}><h1 style={{ margin: 0, fontSize: 'clamp(23px, 5vw, 27px)', fontWeight: 700, letterSpacing: '-0.02em' }}>{title}</h1><p style={{ margin: '5px 0 0', fontSize: 14, color: T.muted }}>{sub}</p></div><div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>{right}</div></div>;
}
export const page: React.CSSProperties = { maxWidth: 1240, margin: '0 auto', padding: 'clamp(18px, 3vw, 28px) clamp(14px, 3vw, 28px) 96px' };
export const Tick = ({ onClick, label }: { onClick: () => void; label: string }) => <button type="button" aria-label={label} title={label} onClick={onClick} style={{ width: 22, height: 22, flex: 'none', borderRadius: 99, border: '1.5px solid #B9BEC7', background: '#fff', color: '#B9BEC7', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', padding: 0 }}><Icon name="check" size={12} /></button>;
