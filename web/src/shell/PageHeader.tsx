/* One page header everywhere: title, one-line subtitle, and at most one
   primary action on the right (secondary actions sit to its left). Wraps
   cleanly on phones. */
import React from 'react';
import { T } from '../tasks/lib';

export const primaryCss: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 7, height: 38, padding: '0 14px', background: '#007AFF', border: 'none', borderRadius: 10, color: '#fff', fontSize: 13.5, fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap', fontFamily: 'inherit' };
export const ghostCss: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 7, height: 38, padding: '0 14px', background: '#fff', border: '1px solid rgba(0,0,0,0.12)', borderRadius: 10, color: T.text, fontSize: 13.5, fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap', fontFamily: 'inherit' };

export function PageHeader({ title, subtitle, action, secondary, size = 'lg', style }: { title: React.ReactNode; subtitle?: React.ReactNode; action?: React.ReactNode; secondary?: React.ReactNode; size?: 'lg' | 'md'; style?: React.CSSProperties }) {
  return <div data-page-header style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap', marginBottom: 22, ...style }}>
    <div style={{ minWidth: 0, flex: '1 1 240px' }}>
      <h1 style={{ margin: 0, fontSize: size === 'lg' ? 'clamp(24px, 5vw, 28px)' : 24, fontWeight: 700, letterSpacing: '-0.02em' }}>{title}</h1>
      {subtitle && <p style={{ margin: '6px 0 0', fontSize: 14, color: T.muted }}>{subtitle}</p>}
    </div>
    {(action || secondary) && <div style={{ display: 'flex', alignItems: 'center', gap: 8, flex: 'none', flexWrap: 'wrap' }}>{secondary}{action}</div>}
  </div>;
}

export default PageHeader;
