/* Renders the app-level snackbar from shell/undo.ts. Mounted once by the shell. */
import React from 'react';
import { Icon } from '../tasks/lib';
import { currentSnack, subscribeSnack, runUndo, dismissSnack } from './undo';
import { isTypingTarget } from './shortcuts';

const ICON: Record<string, [string, string]> = { success: ['check', '#30D158'], info: ['checkCircle', '#64D2FF'], warning: ['alert', '#FFD60A'], danger: ['alert', '#FF6961'] };

export function UndoHost() {
  const [, force] = React.useReducer((x) => x + 1, 0);
  React.useEffect(() => subscribeSnack(force), []);
  // ⌘Z / Ctrl+Z undoes the visible action (never while typing in a field)
  React.useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey || (e.key !== 'z' && e.key !== 'Z')) return;
      if (isTypingTarget(e.target)) return;
      const s = currentSnack(); if (!s?.undo) return;
      e.preventDefault(); runUndo(s.id);
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, []);
  const s = currentSnack();
  if (!s) return null;
  const [icon, color] = ICON[s.kind] || ICON.success;
  return <div style={{ position: 'fixed', left: 16, right: 16, bottom: 22, zIndex: 140, display: 'flex', justifyContent: 'center', pointerEvents: 'none' }}>
    <div key={s.id} role="status" aria-live="polite" data-app-undo style={{ pointerEvents: 'auto', display: 'flex', alignItems: 'center', gap: 12, maxWidth: '100%', padding: '10px 10px 10px 16px', borderRadius: 12, background: 'rgba(29,29,31,0.94)', color: '#fff', boxShadow: '0 14px 40px rgba(0,0,0,0.28)', fontSize: 13.5, animation: 'qhSlideUp .2s ease' }}>
      <Icon name={icon} size={15} style={{ color, flex: 'none' }} />
      <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.message}</span>
      {s.undo && <button type="button" onClick={() => runUndo(s.id)} title="Undo (⌘Z)" style={{ flex: 'none', height: 30, padding: '0 12px', borderRadius: 8, border: 'none', background: 'rgba(255,255,255,0.12)', color: '#64D2FF', fontSize: 13, fontWeight: 650, cursor: 'pointer', fontFamily: 'inherit' }}>{s.undoLabel}</button>}
      <button type="button" aria-label="Dismiss" onClick={() => dismissSnack(s.id)} style={{ flex: 'none', width: 28, height: 28, borderRadius: 8, border: 'none', background: 'transparent', color: 'rgba(255,255,255,0.6)', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}><Icon name="x" size={14} /></button>
    </div>
  </div>;
}
