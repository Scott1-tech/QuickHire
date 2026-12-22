/* Reviewing a lead that came in from Meta, Indeed, Zapier or an import, and why it's rated as it is. */
import React from 'react';
import { T, Icon } from '../tasks/lib';
import { api, session } from '../shell/session';
import { syncNow } from '../shell/sync';
import { QUALITY_META, rateLead } from './quality';
import { SOURCES } from './store';

export function QualityBadge({ lead }: { lead: any }) {
  const q = rateLead(lead); const m = QUALITY_META[q.label];
  return <span data-quality={q.label} style={{ display: 'inline-block', fontSize: 11.5, fontWeight: 700, padding: '3px 9px', borderRadius: 999, background: m.bg, color: m.color, whiteSpace: 'nowrap' }}>{q.label}</span>;
}

export function QualityReasons({ lead }: { lead: any }) {
  const q = rateLead(lead);
  return <div data-testid="quality-reasons" style={{ fontSize: 12.5, lineHeight: 1.6, marginTop: 9 }}>
    {q.reasons.map((r) => <div key={r.text} style={{ color: r.points > 0 ? '#248A3D' : '#C62820' }}>{r.points > 0 ? '+' : '−'} {r.text}</div>)}
    {q.missing.length > 0 && <div style={{ color: T.muted }}>Still to ask: {q.missing.join(', ')}</div>}
  </div>;
}

/** The only place a new lead can be contacted from. */
export function ReviewBanner({ lead, toast }: { lead: any; toast: (text: string, kind?: string) => void }) {
  const [busy, setBusy] = React.useState(''); const [error, setError] = React.useState('');
  const source = SOURCES.find((s) => s.key === lead.source)?.label || 'an outside source';
  const blocked = !!lead.consent?.doNotContact; const first = String(lead.name).split(' ')[0];
  const run = async (kind: 'convert' | 'dismiss') => {
    setBusy(kind); setError('');
    try {
      await syncNow(); // so the server uses any contact details just corrected here
      const r = await api('POST', `/leads/${lead.intakeId}/${kind}`, {});
      await syncNow();
      if (kind === 'dismiss') toast('Lead dismissed', 'info');
      else if (r.anySuccess) toast(`Application sent to ${lead.name}`, 'success');
      else toast('Lead accepted, but the application couldn’t be sent. Check email and text settings.', 'warning');
    } catch (e: any) { setError(e.message || 'That didn’t work. Try again.'); await syncNow().catch(() => {}); }
    setBusy('');
  };
  const off = !!busy || !session;
  const button = (primary: boolean, disabled: boolean): React.CSSProperties => ({ height: 36, padding: '0 15px', borderRadius: 10, border: primary ? 'none' : `1px solid ${T.border}`, background: primary ? '#007AFF' : '#fff', color: primary ? '#fff' : T.text, fontSize: 13, fontWeight: 650, fontFamily: 'inherit', cursor: disabled ? 'default' : 'pointer', opacity: disabled ? 0.45 : 1 });
  return <section data-testid="review" aria-label="Review this lead" style={{ background: '#FFF8E8', border: '1px solid #F3DDA8', borderRadius: 12, padding: '12px 14px', display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
    <Icon name="alert" size={18} style={{ color: '#A05A00' }} />
    <div style={{ flex: '1 1 220px', minWidth: 0, fontSize: 13, lineHeight: 1.45 }}><b>New lead from {source}{lead.campaign ? ` · ${lead.campaign}` : ''}</b>
      <div style={{ color: T.muted }}>{blocked ? 'This driver is marked Do-Not-Contact, so the application can’t be sent.' : `${first} hasn’t been contacted. Accepting sends the application by email and text.`}</div>
      {error && <div role="alert" style={{ color: '#C62820', marginTop: 3 }}>{error}</div>}</div>
    <button type="button" disabled={off} onClick={() => run('dismiss')} style={button(false, off)}>{busy === 'dismiss' ? 'Dismissing…' : 'Dismiss'}</button>
    <button type="button" disabled={off || blocked} onClick={() => run('convert')} style={button(true, off || blocked)}>{busy === 'convert' ? 'Sending…' : 'Accept & send application'}</button>
  </section>;
}
