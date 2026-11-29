/* "?" overlay: keyboard shortcuts + short help for the page you're on. */
import React from 'react';
import { Hover } from '../lib/dc';
import { T } from '../tasks/lib';
import { Modal, Icon, primaryBtn, ghostBtn } from '../esign/ui';
import { shortcutCatalogue } from './shortcuts';
import { appNav } from './nav';

export const PAGE_HELP: Record<string, { title: string; intro: string; tips: string[]; keys?: [string, string][] }> = {
  dashboard: { title: 'Home', intro: 'Recruiters start on “My day” — tasks due, calls to return and leads that need a next step. Managers see the team overview.', tips: ['Switch between My day and the team overview at the top right.', 'Change your default in the account menu → Role, or Settings → Preferences.', 'Tick a task right here — it’s logged on the driver’s timeline.'] },
  pipelines: { title: 'Pipelines', intro: 'Every driver moves through four linked pipelines: Leads → Hiring → Active → Inactive.', tips: ['Drag a card to another column, or open it and pick a stage.', 'Use the chips (Mine, Past SLA, No next step) to focus your list.', 'Every move can be undone from the bar at the bottom.'], keys: [['M', 'Move the focused card'], ['Enter', 'Open the focused card']] },
  profile: { title: 'Driver profile', intro: 'Everything about one driver: application, checklist, documents, e-signature, messages and the activity timeline.', tips: ['Paste a screenshot or PDF on the Documents tab to file it.', 'Hover a phone number or email to copy it; click a number to call.', 'Completing a related task in Tasks is logged on this timeline.'] },
  drivers: { title: 'Drivers', intro: 'Your fleet roster and trucks. Click a driver to open the full profile.', tips: ['Switch between Drivers and Trucks with the toggle.', 'Use Settings → Preferences → Density for a tighter table.'] },
  compliance: { title: 'Compliance', intro: 'Document readiness across the fleet — missing, expiring and pending items.', tips: ['Filter by issue, select rows and request uploads in bulk.', 'Click a driver to open their profile.'] },
  docusign: { title: 'e-Signature', intro: 'Send, sign and track onboarding documents.', tips: ['Start → Send an envelope, or use a carrier template.', 'Manage shows what’s waiting on others and what needs you.'] },
  messages: { title: 'Messages', intro: 'One inbox for SMS, email, calls, voicemail and internal notes.', tips: ['Your filter is remembered between visits.', 'Click a phone number to call from the in-app phone.'] },
  tasks: { title: 'Tasks', intro: 'Recruiting, compliance and follow-up work for the whole team.', tips: ['Completing a task logs it on the linked driver or lead and clears that record’s next step when it matches.', 'Your view, saved view and filters are remembered.', 'Deleted tasks can be restored from the Undo bar.'], keys: [['N', 'New task'], ['/', 'Search tasks']] },
  anna: { title: 'Anna', intro: 'Your AI assistant for qualification, compliance questions and quick actions.', tips: ['Ask Anna to open a record or create a task.'] },
  reports: { title: 'Reports', intro: 'Recruiting and compliance performance for the last 90 days.', tips: [] },
  integrations: { title: 'Integrations', intro: 'Connect QuickHire to the tools your team already uses.', tips: ['Phone settings live under Settings → RingCentral.'] },
  settings: { title: 'Settings', intro: 'Workspace configuration, team, integrations and your preferences.', tips: ['Preferences: role (home page) and list density.', 'Users & Roles: invite teammates.'] },
  carriers: { title: 'Carriers', intro: 'Carrier folders: requirements, insurance, forms and FMCSA data.', tips: [] },
  insights: { title: 'Insights', intro: 'Trends and analytics across your recruiting funnel.', tips: [] },
};

function Keys({ keys, then }: { keys: string[]; then?: boolean }) {
  return <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, flex: 'none' }}>
    {keys.map((k, i) => <React.Fragment key={i}>{i > 0 && <span style={{ fontSize: 11, color: T.faint }}>{then ? 'then' : '+'}</span>}<kbd style={{ minWidth: 22, height: 22, padding: '0 6px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', borderRadius: 6, border: '1px solid rgba(0,0,0,0.14)', borderBottomWidth: 2, background: '#fff', fontSize: 11.5, fontWeight: 600, color: T.text, fontFamily: 'inherit' }}>{k}</kbd></React.Fragment>)}
  </span>;
}

export function HelpOverlay({ onClose, page }: { onClose: () => void; page: string }) {
  const nav = appNav();
  const pages = nav.pages().map((p) => p.key);
  const cat = shortcutCatalogue(pages);
  const key = ['pipeline', 'recruiting'].includes(page) ? 'pipelines' : page;
  const help = PAGE_HELP[key];
  return <Modal title="Help & keyboard shortcuts" subtitle={help ? `You’re on ${help.title}` : undefined} onClose={onClose} width={720} zIndex={210}
    footer={<>
      <Hover as="button" onClick={() => { onClose(); nav.openPalette(); }} style={ghostBtn} hover={{ background: 'rgba(0,0,0,0.04)' }}><Icon name="search" size={15} />Open command palette</Hover>
      <Hover as="button" onClick={onClose} style={primaryBtn} hover={{ background: '#0066D6' }}>Got it</Hover>
    </>}>
    <div data-help-overlay style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 300px), 1fr))', gap: 22 }}>
      {help && <div>
        <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.05em', textTransform: 'uppercase', color: T.faint, marginBottom: 8 }}>On this page · {help.title}</div>
        <p style={{ margin: '0 0 10px', fontSize: 13.5, color: T.text, lineHeight: 1.5 }}>{help.intro}</p>
        {help.tips.length > 0 && <ul style={{ margin: '0 0 12px', paddingLeft: 18, fontSize: 13, color: T.muted, lineHeight: 1.55 }}>{help.tips.map((t) => <li key={t} style={{ marginBottom: 4 }}>{t}</li>)}</ul>}
        {help.keys && help.keys.map(([k, l]) => <div key={k} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: '6px 0', borderTop: `1px solid ${T.hair}`, fontSize: 13 }}><span>{l}</span><Keys keys={[k]} /></div>)}
      </div>}
      <div>
        {cat.filter((g) => g.rows.length).map((g) => <div key={g.title} style={{ marginBottom: 14 }}>
          <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.05em', textTransform: 'uppercase', color: T.faint, marginBottom: 6 }}>{g.title}</div>
          {g.rows.map((r) => <div key={r.label} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: '6px 0', borderTop: `1px solid ${T.hair}`, fontSize: 13 }}><span style={{ minWidth: 0 }}>{r.label}</span><Keys keys={r.keys} then={r.then} /></div>)}
        </div>)}
        <div style={{ fontSize: 12, color: T.faint }}>Single-key shortcuts are ignored while you’re typing in a field.</div>
      </div>
    </div>
  </Modal>;
}

export default HelpOverlay;
