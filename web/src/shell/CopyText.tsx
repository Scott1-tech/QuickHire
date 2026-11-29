/* <CopyText text="…" href="mailto:…" /> — a value (email, DOT, ID…) with a
   small copy button that appears on hover/focus, like <PhoneLink>. */
import React from 'react';
import { Icon } from '../tasks/lib';

export function CopyText({ text, href, label, style }: { text: string; href?: string; label?: string; style?: React.CSSProperties }) {
  const [hover, setHover] = React.useState(false);
  const [copied, setCopied] = React.useState(false);
  if (!text) return null;
  const copy = async (e: React.MouseEvent) => {
    e.preventDefault(); e.stopPropagation();
    try { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 1400); }
    catch { /* clipboard blocked — the text is still selectable */ }
  };
  return <span onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}
    onFocus={() => setHover(true)} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setHover(false); }}
    style={{ display: 'inline-flex', alignItems: 'center', gap: 4, minWidth: 0, ...style }}>
    {href
      ? <a href={href} onClick={(e) => e.stopPropagation()} style={{ color: hover ? '#007AFF' : 'inherit', textDecoration: 'none', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', transition: 'color .12s' }}>{text}</a>
      : <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{text}</span>}
    <button type="button" onClick={copy} aria-label={`Copy ${label || text}`} title={copied ? 'Copied' : `Copy ${label || ''}`.trim()}
      style={{ width: 20, height: 20, padding: 0, border: 'none', borderRadius: 5, background: hover ? 'rgba(0,0,0,0.05)' : 'transparent', color: copied ? '#248A3D' : '#8E8E93', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', opacity: hover || copied ? 1 : 0, transition: 'opacity .12s', flex: 'none' }}>
      <Icon name={copied ? 'check' : 'copy'} size={12} />
    </button>
  </span>;
}

export default CopyText;
