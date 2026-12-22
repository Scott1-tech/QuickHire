import React from 'react';
import { css, Hover as H } from './lib/dc';
import { QuickHireLogic } from './logic';
import TasksWorkspace from './tasks/TasksWorkspace';
import MessagesWorkspace from './comms/MessagesWorkspace';
import CallsWorkspace from './calls/CallsWorkspace';
import PhonePanel, { IncomingCalls } from './calls/PhonePanel';
import { IntegrationSettings } from './comms/settings';
import { CarrierFmcsaPanel } from './comms/fmcsa';
import { EmploymentVerification } from './comms/pev';
import AnnaWorkspace from './anna/AnnaWorkspace';
import { AnnaSettings } from './anna/settings';
import EsignWorkspace from './esign/EsignWorkspace';
import DriverProfile from './hire/DriverProfile';
import CarrierFolders from './hire/CarrierFolders';
import HiringPipeline from './hire/HiringPipeline';
import KpiDashboard from './kpi/KpiDashboard';
import RecruitPipeline from './recruit/RecruitPipeline';
import TeamPage, { WhoAreYou } from './team/TeamPage';
import { initials, me } from './team/store';
import { TopBar } from './shell/TopBar';
import { CARRIER_LIST } from './data';

const Empty = ({ children }: any) => <div style={css('padding:20px 18px; border-top:1px solid rgba(0,0,0,0.06); font-size:13px; color:#6E6E73;')}>{children}</div>;

/**
 * QuickHire — recruiter command center. Faithful React port of the QuickHire.dc
 * design: a single self-contained SPA with state-driven page switching.
 */
export default class QuickHire extends QuickHireLogic {
  render() {
    const v: any = this.renderVals();
    return (
      <div style={css('display:flex; height:100vh; width:100%; overflow:hidden; background:#F5F5F7;')}>

        {/* SIDEBAR */}
        <aside style={v.sidebarStyle}>
          <div style={css('display:flex; align-items:center; gap:10px; height:64px; padding:0 16px; flex:none;')}>
            <div style={css('width:30px; height:30px; border-radius:8px; background:#B01D30; display:flex; align-items:center; justify-content:center; color:#fff; font-weight:700; font-size:15px; flex:none;')}>Q</div>
            {v.expanded && (
              <div style={{ ...css('font-size:15px; font-weight:650; letter-spacing:-0.01em; white-space:nowrap;'), color: v.sidebarStrong }}>QuickHire</div>
            )}
          </div>

          {v.expanded && (
            <button onClick={v.cycleCarrier} style={v.carrierSwitchStyle}>
              <div style={css('width:22px; height:22px; border-radius:6px; background:rgba(0,122,255,0.14); color:#007AFF; display:flex; align-items:center; justify-content:center; font-size:11px; font-weight:700; flex:none;')}>{v.carrierBadge}</div>
              <div style={css('flex:1; min-width:0; text-align:left;')}>
                <div style={{ ...css('font-size:12.5px; font-weight:600; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;'), color: v.sidebarStrong }}>{v.carrierName}</div>
                <div style={{ ...css('font-size:11px;'), color: v.sidebarFaint }}>DOT {v.carrierDot}</div>
              </div>
              <span style={{ color: v.sidebarFaint, display: 'flex' }}>{v.icChevDown}</span>
            </button>
          )}

          <nav style={css('flex:1; overflow-y:auto; padding:8px; display:flex; flex-direction:column; gap:2px;')}>
            {v.nav.map((item: any) => (
              <H as="button" key={item.key} onClick={item.onClick} title={item.label} style={item.style} hover={css('background:rgba(0,0,0,0.04);')}>
                <span style={{ ...css('position:absolute; left:0; top:50%; transform:translateY(-50%); width:3px; height:18px; border-radius:0 3px 3px 0;'), background: item.indicator }}></span>
                <span style={css('display:flex; flex:none;')}>{item.icon}</span>
                {v.expanded && (
                  <span style={{ ...css('font-size:13.5px; white-space:nowrap;'), fontWeight: item.weight }}>{item.label}</span>
                )}
                {item.showBadge && (<span style={item.badgeStyle}>{item.badge}</span>)}
              </H>
            ))}
          </nav>

          <div style={{ ...css('flex:none; padding:8px;'), borderTop: `1px solid ${v.sidebarBorder}` }}>
            <div style={css('display:flex; align-items:center; gap:10px; padding:8px; border-radius:10px;')}>
              <div style={css('width:30px; height:30px; border-radius:999px; background:linear-gradient(135deg,#007AFF,#4DA2FF); color:#fff; display:flex; align-items:center; justify-content:center; font-size:12px; font-weight:650; flex:none;')}>{initials(me()?.name)}</div>
              {v.expanded && (
                <div style={css('flex:1; min-width:0;')}>
                  <div style={{ ...css('font-size:13px; font-weight:600; white-space:nowrap;'), color: v.sidebarStrong }}>{me()?.name || 'Choose your name'}</div>
                  <div style={{ ...css('font-size:11px;'), color: v.sidebarFaint }}>{me()?.role || 'Not set'}</div>
                </div>
              )}
              {v.expanded && (
                <button onClick={v.toggleTheme} title="Toggle sidebar theme" style={v.themeBtnStyle}>{v.icTheme}</button>
              )}
            </div>
          </div>
        </aside>

        {/* MAIN */}
        <div style={css('flex:1; min-width:0; display:flex; flex-direction:column; height:100vh; overflow:hidden;')}>

          {/* TOP COMMAND BAR */}
          <header style={css('height:64px; flex:none; display:flex; align-items:center; gap:16px; padding:0 20px; background:rgba(245,245,247,0.72); backdrop-filter:blur(20px); -webkit-backdrop-filter:blur(20px); border-bottom:1px solid rgba(0,0,0,0.07); z-index:20;')}>
            <H as="button" onClick={v.toggleCollapse} title="Toggle sidebar" style={css('width:34px; height:34px; flex:none; display:flex; align-items:center; justify-content:center; border:none; background:transparent; border-radius:9px; color:#6E6E73; cursor:pointer;')} hover={css('background:rgba(0,0,0,0.05);')}>{v.icCollapse}</H>
            <div style={css('display:flex; align-items:center; gap:7px; min-width:0;')}>
              <span style={css('font-size:13px; color:#8E8E93; white-space:nowrap;')}>QuickHire</span>
              <span style={css('color:#C7C7CC; display:flex;')}>{v.icChevRight}</span>
              <span style={css('font-size:13.5px; font-weight:600; color:#1D1D1F; white-space:nowrap;')}>{v.pageTitle}</span>
            </div>
            <div style={css('flex:1;')}></div>
            <TopBar go={(p: string) => (p === 'team' ? this.goTeam() : this.go(p))} openCandidate={(id: string) => this.openCand(id)} openTasks={() => this.go('tasks')} taskCount={0} drivers={this.drivers()} carriers={CARRIER_LIST} toggleTheme={v.toggleTheme} themeDark={this.effTheme() === 'dark'} />
          </header>

          <WhoAreYou openTeam={() => this.goTeam()} />

          {/* SCROLL CONTENT */}
          <main style={css('flex:1; overflow-y:auto; position:relative;')}>
            {v.isDashboard && this.renderDashboard(v)}
            {v.isPipeline && this.renderPipeline(v)}
            {v.isProfile && this.renderProfile(v)}
            {v.isDocusign && this.renderDocusign(v)}
            {v.isCompliance && this.renderCompliance(v)}
            {v.isCalls && <CallsWorkspace />}
            {v.isMessages && this.renderMessages(v)}
            {v.isSettings && this.renderSettings(v)}
            {v.isDrivers && this.renderDrivers(v)}
            {v.isCarriers && this.renderCarriers(v)}
            {v.isKpis && <KpiDashboard go={(p) => (p === 'team' ? this.goTeam() : this.go(p))} />}
            {v.isReports && this.renderReports(v)}
            {v.isIntegrations && this.renderIntegrationsPage(v)}
            {v.isTasks && <TasksWorkspace />}
            {v.isAnna && <AnnaWorkspace go={(page: string, payload?: any) => this.annaGo(page, payload)} />}
            {v.isRecruiting && <RecruitPipeline go={(p: string) => this.go(p)} />}
          </main>
        </div>

        {!v.isCalls && <PhonePanel />}
        <IncomingCalls />
        {v.builderOpen && this.renderBuilder(v)}
        {v.missingSheetOpen && this.renderMissingSheet(v)}
        {v.dotSheetOpen && this.renderDotSheet(v)}
        {v.paletteOpen && this.renderPalette(v)}
        {this.renderToasts(v)}
      </div>
    );
  }

  goTeam() { this.setState({ page: 'settings', settingsSection: 'team', paletteOpen: false }); }

  /** Navigation bridge for Anna's chat actions (navigate / open record / settings). */
  annaGo(page: string, payload?: any) {
    const map: Record<string, string> = { hiring: 'pipeline', inbox: 'messages', notifications: 'dashboard', trucks: 'drivers' };
    const target = map[page] || page;
    if (target === 'settings') { this.setState({ page: 'settings', settingsSection: payload?.section || 'company', paletteOpen: false }); return; }
    if (target === 'profile' && payload?.name) {
      const q = String(payload.name).toLowerCase();
      const hit = this.drivers().find((c: any) => c.name.toLowerCase().includes(q));
      if (hit) { this.openCand(hit.id); return; }
      this.go('pipeline'); this.toast('No match', 'Could not find “' + payload.name + '” in the pipeline', 'warning'); return;
    }
    this.go(target);
  }

  // ===================== DASHBOARD =====================
  renderDashboard(v: any) {
    return (
      <div style={css('max-width:1180px; margin:0 auto; padding:32px 32px 64px;')}>
        <div style={css('margin-bottom:24px;')}>
          <h1 style={css('margin:0; font-size:28px; font-weight:700; letter-spacing:-0.02em;')}>{v.greeting}</h1>
          <p style={css('margin:6px 0 0; font-size:15px; color:#6E6E73;')}>{v.attention ? <>You have <span style={css('color:#1D1D1F; font-weight:600;')}>{v.attention} {v.attention === 1 ? 'item' : 'items'}</span> needing attention.</> : 'Nothing needs attention right now.'}</p>
        </div>

        <div style={css('display:grid; grid-template-columns:repeat(4,1fr); gap:14px; margin-bottom:28px;')}>
          {v.metrics.map((m: any, i: number) => (
            <H as="button" key={i} onClick={m.onClick} style={css('text-align:left; cursor:pointer; background:#fff; border:1px solid rgba(0,0,0,0.08); border-radius:14px; padding:16px 18px; display:flex; flex-direction:column; gap:10px; transition:box-shadow .18s, transform .18s;')} hover={css('box-shadow:0 8px 24px rgba(0,0,0,0.08); transform:translateY(-1px);')}>
              <div style={css('display:flex; align-items:center; justify-content:space-between;')}>
                <span style={{ ...css('width:34px; height:34px; border-radius:10px; display:flex; align-items:center; justify-content:center;'), background: m.iconBg, color: m.iconFg }}>{m.icon}</span>
              </div>
              <div style={css('font-size:30px; font-weight:700; letter-spacing:-0.02em; line-height:1;')}>{m.value}</div>
              <div style={css('font-size:13px; color:#6E6E73;')}>{m.label}</div>
            </H>
          ))}
        </div>

        <div style={css('display:grid; grid-template-columns:1.5fr 1fr; gap:20px; align-items:start;')}>
          <section style={css('background:#fff; border:1px solid rgba(0,0,0,0.08); border-radius:14px; overflow:hidden;')}>
            <div style={css('display:flex; align-items:center; justify-content:space-between; padding:16px 18px 12px;')}>
              <h2 style={css('margin:0; font-size:16px; font-weight:650; letter-spacing:-0.01em;')}>Today's Priorities</h2>
              <span style={css('font-size:12px; color:#8E8E93;')}>{v.priorities.length} items</span>
            </div>
            {!v.priorities.length && <Empty>New leads and overdue follow-ups show up here.</Empty>}
            {v.priorities.map((p: any, i: number) => (
              <H key={i} style={css('display:flex; align-items:center; gap:13px; padding:12px 18px; border-top:1px solid rgba(0,0,0,0.06);')} hover={css('background:rgba(0,0,0,0.018);')}>
                <span style={{ ...css('width:9px; height:9px; border-radius:999px; flex:none;'), background: p.dot }}></span>
                <div style={css('flex:1; min-width:0;')}>
                  <div style={css('font-size:14px; font-weight:600; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;')}>{p.title}</div>
                  <div style={css('font-size:12.5px; color:#6E6E73; margin-top:1px;')}>{p.sub}</div>
                </div>
                <span style={css('font-size:12px; color:#8E8E93; white-space:nowrap;')}>{p.age}</span>
                <H as="button" onClick={p.onClick} style={css('height:30px; padding:0 12px; font-size:12.5px; font-weight:600; color:#1D1D1F; background:#fff; border:1px solid rgba(0,0,0,0.12); border-radius:9px; cursor:pointer; white-space:nowrap;')} hover={css('background:rgba(0,0,0,0.04);')}>{p.action}</H>
              </H>
            ))}
          </section>

          <div style={css('display:flex; flex-direction:column; gap:20px;')}>
            <section style={css('background:#fff; border:1px solid rgba(0,0,0,0.08); border-radius:14px; overflow:hidden;')}>
              <div style={css('display:flex; align-items:center; gap:9px; padding:16px 18px 12px;')}>
                <span style={css('color:#FF9F0A; display:flex;')}>{v.icAlert}</span>
                <h2 style={css('margin:0; font-size:16px; font-weight:650; letter-spacing:-0.01em;')}>Compliance Alerts</h2>
              </div>
              {!v.complianceAlerts.length && <Empty>No document problems.</Empty>}
              {v.complianceAlerts.map((a: any, i: number) => (
                <H as="button" key={i} onClick={a.onClick} style={css('width:100%; text-align:left; display:flex; align-items:center; gap:11px; padding:11px 18px; border-top:1px solid rgba(0,0,0,0.06); background:transparent; border-left:none; border-right:none; border-bottom:none; cursor:pointer;')} hover={css('background:rgba(0,0,0,0.018);')}>
                  <div style={css('flex:1; min-width:0;')}>
                    <div style={css('font-size:13.5px; font-weight:600; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;')}>{a.name}</div>
                    <div style={css('font-size:12px; color:#6E6E73;')}>{a.doc}</div>
                  </div>
                  <span style={a.chipStyle}><span style={{ ...css('width:6px; height:6px; border-radius:999px;'), background: a.chipDot }}></span>{a.chip}</span>
                </H>
              ))}
            </section>

            <section style={css('background:#fff; border:1px solid rgba(0,0,0,0.08); border-radius:14px; overflow:hidden;')}>
              <div style={css('display:flex; align-items:center; gap:9px; padding:16px 18px 12px;')}>
                <span style={css('color:#007AFF; display:flex;')}>{v.icDoc}</span>
                <h2 style={css('margin:0; font-size:16px; font-weight:650; letter-spacing:-0.01em;')}>DocuSign Waiting</h2>
              </div>
              {!v.docusignWaiting.length && <Empty>No signatures waiting.</Empty>}
              {v.docusignWaiting.map((d: any, i: number) => (
                <H key={i} onClick={d.onOpen} style={css('display:flex; align-items:center; gap:11px; padding:11px 18px; border-top:1px solid rgba(0,0,0,0.06); cursor:pointer;')} hover={css('background:rgba(0,0,0,0.018);')}>
                  <div style={css('flex:1; min-width:0;')}>
                    <div style={css('font-size:13.5px; font-weight:600; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;')}>{d.doc}</div>
                    <div style={css('font-size:12px; color:#6E6E73;')}>{d.who} · {d.age}</div>
                  </div>
                </H>
              ))}
            </section>
          </div>
        </div>

        <div style={css('display:grid; grid-template-columns:1fr 1fr; gap:20px; margin-top:20px; align-items:start;')}>
          <section style={css('background:#fff; border:1px solid rgba(0,0,0,0.08); border-radius:14px; overflow:hidden;')}>
            <div style={css('display:flex; align-items:center; justify-content:space-between; padding:16px 18px 12px;')}>
              <h2 style={css('margin:0; font-size:16px; font-weight:650; letter-spacing:-0.01em;')}>Recent Applications</h2>
              <button onClick={v.goPipeline} style={css('font-size:12.5px; font-weight:600; color:#007AFF; background:none; border:none; cursor:pointer;')}>View pipeline</button>
            </div>
            {!v.recentApps.length && <Empty>No drivers in hiring yet.</Empty>}
            {v.recentApps.map((r: any, i: number) => (
              <H as="button" key={i} onClick={r.onClick} style={css('width:100%; text-align:left; display:flex; align-items:center; gap:12px; padding:11px 18px; border-top:1px solid rgba(0,0,0,0.06); background:transparent; border-left:none; border-right:none; border-bottom:none; cursor:pointer;')} hover={css('background:rgba(0,0,0,0.018);')}>
                <div style={{ ...css('width:34px; height:34px; border-radius:999px; flex:none; display:flex; align-items:center; justify-content:center; font-size:12px; font-weight:650; color:#fff;'), background: r.avatarBg }}>{r.initials}</div>
                <div style={css('flex:1; min-width:0;')}>
                  <div style={css('font-size:13.5px; font-weight:600;')}>{r.name}</div>
                  <div style={css('font-size:12px; color:#6E6E73;')}>{r.carrier}</div>
                </div>
                <span style={r.chipStyle}>{r.stage}</span>
              </H>
            ))}
          </section>

        </div>
      </div>
    );
  }

  // ===================== HIRING PIPELINE =====================
  renderPipeline(_v: any) {
    return <HiringPipeline openDriver={(id: string) => this.openCand(id)} />;
  }

  // ===================== CANDIDATE PROFILE =====================
  renderProfile(_v: any) {
    return <DriverProfile driverId={this.state.candidateId} go={(p: string) => this.go(p)} onBack={() => this.go('pipeline')} />;
  }

  // ===================== DOCUSIGN =====================
  renderDocusign(v: any) {
    return <EsignWorkspace drivers={this.drivers()} go={(p: string) => this.go(p)} />;
  }

  // ===================== COMPLIANCE =====================
  renderCompliance(v: any) {
    return (
      <div style={css('max-width:1240px; margin:0 auto; padding:28px 32px 64px;')}>
        <h1 style={css('margin:0 0 4px; font-size:28px; font-weight:700; letter-spacing:-0.02em;')}>Compliance</h1>
        <p style={css('margin:0 0 22px; font-size:14px; color:#6E6E73;')}>Document &amp; compliance readiness across your fleet</p>
        <div style={css('display:grid; grid-template-columns:repeat(5,1fr); gap:14px; margin-bottom:22px;')}>
          {v.compStats.map((s: any, i: number) => (
            <div key={i} style={css('background:#fff; border:1px solid rgba(0,0,0,0.08); border-radius:14px; padding:16px 18px;')}>
              <div style={css('font-size:13px; color:#6E6E73;')}>{s.label}</div>
              <div style={{ ...css('font-size:28px; font-weight:700; letter-spacing:-0.02em; margin-top:6px;'), color: s.color }}>{s.value}</div>
            </div>
          ))}
        </div>
        <div style={css('display:flex; align-items:center; gap:8px; margin-bottom:16px; flex-wrap:wrap;')}>
          {v.compFilters.map((f: any, i: number) => (<button key={i} onClick={f.onClick} style={f.style}>{f.label}</button>))}
        </div>
        <div style={css('background:#fff; border:1px solid rgba(0,0,0,0.08); border-radius:14px; overflow:hidden;')}>
          <div style={css('display:grid; grid-template-columns:1.3fr 1.2fr 1.3fr 1fr 1fr 0.9fr 90px; gap:10px; padding:11px 16px; background:#FAFAFA; border-bottom:1px solid rgba(0,0,0,0.06); font-size:11px; font-weight:600; letter-spacing:0.03em; text-transform:uppercase; color:#8E8E93; align-items:center;')}>
            <span>Driver</span><span>Carrier</span><span>Document</span><span>Status</span><span>Expiration</span><span>Days Left</span><span style={css('text-align:right;')}>Action</span>
          </div>
          {!v.compRows.length && <Empty>Nothing to show here.</Empty>}
          {v.compRows.map((r: any, i: number) => (
            <H key={i} style={css('display:grid; grid-template-columns:1.3fr 1.2fr 1.3fr 1fr 1fr 0.9fr 90px; gap:10px; align-items:center; padding:0 16px; height:52px; border-top:1px solid rgba(0,0,0,0.06); font-size:13px;')} hover={css('background:rgba(0,0,0,0.022);')}>
              <span style={css('font-weight:600; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;')}>{r.driver}</span>
              <span style={css('color:#6E6E73; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;')}>{r.carrier}</span>
              <span style={css('white-space:nowrap; overflow:hidden; text-overflow:ellipsis;')}>{r.doc}</span>
              <span><span style={r.chipStyle}><span style={{ ...css('width:6px; height:6px; border-radius:999px;'), background: r.chipDot }}></span>{r.status}</span></span>
              <span style={css('color:#6E6E73;')}>{r.expiry}</span>
              <span style={{ ...css('font-weight:600;'), color: r.daysColor }}>{r.days}</span>
              <span style={css('text-align:right;')}><H as="button" onClick={r.onAction} style={css('height:28px; padding:0 10px; font-size:12px; font-weight:600; color:#1D1D1F; background:#fff; border:1px solid rgba(0,0,0,0.12); border-radius:8px; cursor:pointer;')} hover={css('background:rgba(0,0,0,0.04);')}>Open</H></span>
            </H>
          ))}
        </div>
      </div>
    );
  }

  // ===================== MESSAGES =====================
  renderMessages(v: any) {
    return <MessagesWorkspace />;
  }

  // ===================== SETTINGS =====================
  renderSettings(v: any) {
    const sec = this.state.settingsSection;
    const intg = ['ringcentral', 'email', 'fmcsa', 'leadsources'].includes(sec);
    const isAnnaAi = sec === 'annaai';
    return (
      <div style={css('display:flex; height:100%;')}>
        <div style={css('width:240px; flex:none; border-right:1px solid rgba(0,0,0,0.08); background:#fff; overflow-y:auto; padding:22px 12px;')}>
          <div style={css('padding:0 10px 12px; font-size:20px; font-weight:700; letter-spacing:-0.01em;')}>Settings</div>
          {v.settingsNav.map((s: any, i: number) => (<button key={i} onClick={s.onClick} style={s.style}>{s.label}</button>))}
        </div>
        <div style={css('flex:1; min-width:0; overflow-y:auto; padding:28px 32px;')}>
          {sec === 'team' ? <TeamPage /> : isAnnaAi ? <AnnaSettings /> : intg ? <IntegrationSettings section={sec} /> : (<>
          {v.setIntegrations && (
            <>
              <h1 style={css('margin:0 0 4px; font-size:24px; font-weight:700; letter-spacing:-0.02em;')}>Integrations</h1>
              <p style={css('margin:0 0 22px; font-size:14px; color:#6E6E73;')}>Connect QuickHire to the tools your team already uses.</p>
              <div style={css('display:grid; grid-template-columns:repeat(2,1fr); gap:14px; max-width:880px;')}>
                {v.integrations.map((it: any, i: number) => (
                  <div key={i} style={css('background:#fff; border:1px solid rgba(0,0,0,0.08); border-radius:14px; padding:16px 18px;')}>
                    <div style={css('display:flex; align-items:center; gap:12px;')}>
                      <span style={{ ...css('width:40px; height:40px; flex:none; border-radius:10px; display:flex; align-items:center; justify-content:center; font-size:14px; font-weight:700; color:#fff;'), background: it.logoBg }}>{it.mark}</span>
                      <div style={css('flex:1; min-width:0;')}><div style={css('font-size:14px; font-weight:650;')}>{it.name}</div><div style={css('display:flex; align-items:center; gap:6px; margin-top:2px;')}><span style={{ ...css('width:7px; height:7px; border-radius:999px;'), background: it.statusDot }}></span><span style={css('font-size:12px; color:#6E6E73;')}>{it.statusText}</span></div></div>
                    </div>
                    <div style={css('display:flex; gap:6px; margin-top:14px;')}>
                      <button onClick={it.onPrimary} style={it.primaryStyle}>{it.primaryLabel}</button>
                      <H as="button" onClick={it.onTest} style={css('flex:none; height:32px; padding:0 12px; font-size:12.5px; font-weight:600; background:#fff; border:1px solid rgba(0,0,0,0.12); border-radius:9px; cursor:pointer;')} hover={css('background:rgba(0,0,0,0.04);')}>Test</H>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
          {v.setGeneric && (
            <>
              <h1 style={css('margin:0 0 4px; font-size:24px; font-weight:700; letter-spacing:-0.02em;')}>{v.settingsTitle}</h1>
              <p style={css('margin:0 0 22px; font-size:14px; color:#6E6E73;')}>{v.settingsDesc}</p>
              <div style={css('max-width:680px; background:#fff; border:1px solid rgba(0,0,0,0.08); border-radius:14px; overflow:hidden;')}>
                {v.settingsForm.map((f: any, i: number) => (
                  <div key={i} style={css('display:flex; align-items:center; gap:16px; padding:16px 18px; border-top:1px solid rgba(0,0,0,0.06);')}>
                    <div style={css('flex:1; min-width:0;')}><div style={css('font-size:13.5px; font-weight:600;')}>{f.label}</div><div style={css('font-size:12.5px; color:#8E8E93; margin-top:2px;')}>{f.desc}</div></div>
                    {f.isToggle && (<button onClick={f.onToggle} style={f.toggleTrack}><span style={f.toggleKnob}></span></button>)}
                    {f.isValue && (<span style={css('font-size:13px; font-weight:600; color:#6E6E73;')}>{f.value}</span>)}
                  </div>
                ))}
              </div>
              <H as="button" onClick={v.saveSettings} style={css('margin-top:18px; height:38px; padding:0 18px; background:#007AFF; border:none; border-radius:10px; color:#fff; font-size:13.5px; font-weight:600; cursor:pointer;')} hover={css('background:#0066D6;')}>Save Changes</H>
            </>
          )}
          </>)}
        </div>
      </div>
    );
  }

  // ===================== DRIVERS / TRUCKS =====================
  renderDrivers(v: any) {
    return (
      <div style={css('max-width:1240px; margin:0 auto; padding:28px 32px 64px;')}>
        <div style={css('display:flex; align-items:flex-start; justify-content:space-between; gap:16px; margin-bottom:18px;')}>
          <div><h1 style={css('margin:0; font-size:28px; font-weight:700; letter-spacing:-0.02em;')}>Drivers</h1><p style={css('margin:6px 0 0; font-size:14px; color:#6E6E73;')}>{v.driverSubtitle}</p></div>
          <H as="button" onClick={v.addDriver} style={css('display:flex; align-items:center; gap:7px; height:38px; padding:0 14px; background:#007AFF; border:none; border-radius:10px; color:#fff; font-size:13.5px; font-weight:600; cursor:pointer;')} hover={css('background:#0066D6;')}>{v.icPlus}<span>{v.addDriverLabel}</span></H>
        </div>
        <div style={css('display:inline-flex; gap:2px; padding:3px; background:#F2F2F7; border-radius:10px; margin-bottom:16px;')}>
          {v.driverSeg.map((s: any, i: number) => (<button key={i} onClick={s.onClick} style={s.style}>{s.label}</button>))}
        </div>
        {v.showDrivers && (
          <div style={css('background:#fff; border:1px solid rgba(0,0,0,0.07); border-radius:14px; overflow:hidden;')}>
            <div style={css('display:grid; grid-template-columns:1.4fr 1.3fr 1fr 1.1fr 0.8fr 1fr 1.1fr 70px; gap:10px; padding:11px 18px; background:#FAFAFA; border-bottom:1px solid rgba(0,0,0,0.06); font-size:11px; font-weight:600; letter-spacing:0.03em; text-transform:uppercase; color:#8E8E93;')}>
              <span>Driver</span><span>Carrier</span><span>CDL</span><span>Medical Exp</span><span>Truck</span><span>Status</span><span>Compliance</span><span style={css('text-align:right;')}>Actions</span>
            </div>
            {!v.driverRows.length && <Empty>Drivers appear here once they reach Onboarding or Hired.</Empty>}
            {v.driverRows.map((r: any, i: number) => (
              <H key={i} style={css('display:grid; grid-template-columns:1.4fr 1.3fr 1fr 1.1fr 0.8fr 1fr 1.1fr 70px; gap:10px; align-items:center; padding:0 18px; height:52px; border-top:1px solid rgba(0,0,0,0.06); font-size:13px;')} hover={css('background:rgba(0,0,0,0.022);')}>
                <div style={css('display:flex; align-items:center; gap:10px; min-width:0;')}><span style={{ ...css('width:30px; height:30px; border-radius:999px; flex:none; display:flex; align-items:center; justify-content:center; font-size:11px; font-weight:650; color:#fff;'), background: r.avatarBg }}>{r.initials}</span><span style={css('font-weight:600; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;')}>{r.name}</span></div>
                <span style={css('color:#6E6E73; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;')}>{r.carrier}</span>
                <span style={css('color:#3a3a3c;')}>{r.cdl}</span>
                <span style={{ color: r.medColor }}>{r.med}</span>
                <span style={css('color:#3a3a3c;')}>{r.truck}</span>
                <span><span style={r.statusChip}><span style={{ ...css('width:6px; height:6px; border-radius:999px;'), background: r.statusDot }}></span>{r.status}</span></span>
                <span><span style={r.compChip}><span style={{ ...css('width:6px; height:6px; border-radius:999px;'), background: r.compDot }}></span>{r.comp}</span></span>
                <span style={css('text-align:right;')}><H as="button" onClick={r.onView} title="View" style={css('width:30px; height:30px; display:flex; align-items:center; justify-content:center; margin-left:auto; background:transparent; border:none; border-radius:8px; color:#6E6E73; cursor:pointer;')} hover={css('background:rgba(0,0,0,0.06);')}>{v.icChevRight}</H></span>
              </H>
            ))}
          </div>
        )}
        {v.showTrucks && (
          <div style={css('background:#fff; border:1px solid rgba(0,0,0,0.07); border-radius:14px; overflow:hidden;')}>
            <div style={css('display:grid; grid-template-columns:0.7fr 1.2fr 1.2fr 1fr 1fr 1fr 1fr 70px; gap:10px; padding:11px 18px; background:#FAFAFA; border-bottom:1px solid rgba(0,0,0,0.06); font-size:11px; font-weight:600; letter-spacing:0.03em; text-transform:uppercase; color:#8E8E93;')}>
              <span>Unit</span><span>Carrier</span><span>Driver</span><span>Status</span><span>Registration</span><span>Inspection</span><span>Insurance</span><span style={css('text-align:right;')}>Actions</span>
            </div>
            {v.truckRows.map((r: any, i: number) => (
              <H key={i} style={css('display:grid; grid-template-columns:0.7fr 1.2fr 1.2fr 1fr 1fr 1fr 1fr 70px; gap:10px; align-items:center; padding:0 18px; height:52px; border-top:1px solid rgba(0,0,0,0.06); font-size:13px;')} hover={css('background:rgba(0,0,0,0.022);')}>
                <span style={css('font-weight:700;')}>#{r.unit}</span>
                <span style={css('color:#6E6E73; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;')}>{r.carrier}</span>
                <span style={css('white-space:nowrap; overflow:hidden; text-overflow:ellipsis;')}>{r.driver}</span>
                <span><span style={r.statusChip}><span style={{ ...css('width:6px; height:6px; border-radius:999px;'), background: r.statusDot }}></span>{r.status}</span></span>
                <span style={{ color: r.regColor }}>{r.reg}</span>
                <span style={{ color: r.inspColor }}>{r.insp}</span>
                <span style={{ color: r.insColor }}>{r.ins}</span>
                <span style={css('text-align:right;')}><H as="button" onClick={r.onView} title="View" style={css('width:30px; height:30px; display:flex; align-items:center; justify-content:center; margin-left:auto; background:transparent; border:none; border-radius:8px; color:#6E6E73; cursor:pointer;')} hover={css('background:rgba(0,0,0,0.06);')}>{v.icChevRight}</H></span>
              </H>
            ))}
          </div>
        )}
      </div>
    );
  }

  // ===================== CARRIERS =====================
  renderCarriers(_v: any) {
    return <CarrierFolders go={(p: string) => this.go(p)} />;
  }

  renderCarriersLegacy(v: any) {
    return (
      <>
        {v.carrierList && (
          <div style={css('max-width:1100px; margin:0 auto; padding:28px 32px 64px;')}>
            <div style={css('display:flex; align-items:flex-start; justify-content:space-between; gap:16px; margin-bottom:18px;')}>
              <div><h1 style={css('margin:0; font-size:28px; font-weight:700; letter-spacing:-0.02em;')}>Carriers</h1><p style={css('margin:6px 0 0; font-size:14px; color:#6E6E73;')}>4 carriers · 1 pending authority</p></div>
              <H as="button" onClick={v.inviteCarrier} style={css('display:flex; align-items:center; gap:7px; height:38px; padding:0 14px; background:#007AFF; border:none; border-radius:10px; color:#fff; font-size:13.5px; font-weight:600; cursor:pointer;')} hover={css('background:#0066D6;')}>{v.icPlus}<span>Invite Carrier</span></H>
            </div>
            <div style={css('background:#fff; border:1px solid rgba(0,0,0,0.07); border-radius:14px; padding:18px; margin-bottom:18px;')}>
              <div style={css('font-size:13px; font-weight:650; margin-bottom:4px;')}>Look Up DOT / MC</div>
              <div style={css('font-size:12.5px; color:#8E8E93; margin-bottom:12px;')}>Pull verified carrier details from FMCSA before adding.</div>
              <div style={css('display:flex; gap:10px;')}>
                <input value={v.dotLookup} onChange={v.onDotLookup} placeholder="Enter DOT number, e.g. 1234567" style={css('flex:1; height:40px; padding:0 14px; font-size:13.5px; font-family:inherit; background:#fff; border:1px solid rgba(0,0,0,0.10); border-radius:12px; outline:none;')} />
                <H as="button" onClick={v.lookupDot} style={css('display:flex; align-items:center; gap:7px; height:40px; padding:0 16px; background:#007AFF; border:none; border-radius:10px; color:#fff; font-size:13.5px; font-weight:600; cursor:pointer;')} hover={css('background:#0066D6;')}>{v.icRefresh}Look Up</H>
              </div>
            </div>
            <div style={css('display:grid; grid-template-columns:repeat(2,1fr); gap:14px;')}>
              {v.carrierCards.map((c: any, i: number) => (
                <H as="button" key={i} onClick={c.onClick} style={css('text-align:left; cursor:pointer; background:#fff; border:1px solid rgba(0,0,0,0.07); border-radius:14px; padding:18px; transition:box-shadow .18s, transform .18s;')} hover={css('box-shadow:0 8px 24px rgba(0,0,0,0.08); transform:translateY(-1px);')}>
                  <div style={css('display:flex; align-items:flex-start; justify-content:space-between; gap:10px;')}>
                    <div style={css('display:flex; align-items:center; gap:11px; min-width:0;')}><span style={css('width:40px; height:40px; flex:none; border-radius:10px; background:rgba(0,122,255,0.10); color:#007AFF; display:flex; align-items:center; justify-content:center;')}>{v.icCarrier}</span><div style={css('min-width:0;')}><div style={css('font-size:14.5px; font-weight:650; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;')}>{c.name}</div><div style={css('font-size:12px; color:#8E8E93;')}>DOT {c.dot} · {c.mc}</div></div></div>
                    <span style={c.authChip}><span style={{ ...css('width:6px; height:6px; border-radius:999px;'), background: c.authDot }}></span>{c.auth}</span>
                  </div>
                  <div style={css('margin-top:16px;')}>
                    <div style={css('display:flex; justify-content:space-between; font-size:12px; margin-bottom:5px;')}><span style={css('color:#6E6E73;')}>Profile completeness</span><span style={css('font-weight:600;')}>{c.complete}%</span></div>
                    <div style={css('height:7px; background:#F2F2F7; border-radius:999px; overflow:hidden;')}><div style={{ ...css('height:100%; border-radius:999px;'), width: c.complete + '%', background: c.completeColor }}></div></div>
                  </div>
                </H>
              ))}
            </div>
          </div>
        )}
        {v.carrierProfile && (
          <div style={css('max-width:1100px; margin:0 auto; padding:24px 32px 64px;')}>
            <button onClick={v.backToCarriers} style={css('display:flex; align-items:center; gap:6px; font-size:12.5px; font-weight:600; color:#007AFF; background:none; border:none; cursor:pointer; padding:0; margin-bottom:16px;')}>{v.icBack}Carriers</button>
            <div style={css('display:flex; align-items:flex-start; justify-content:space-between; gap:16px;')}>
              <div style={css('display:flex; align-items:center; gap:14px;')}>
                <span style={css('width:54px; height:54px; flex:none; border-radius:13px; background:rgba(0,122,255,0.10); color:#007AFF; display:flex; align-items:center; justify-content:center;')}>{v.icCarrierLg}</span>
                <div>
                  <h1 style={css('margin:0; font-size:24px; font-weight:700; letter-spacing:-0.02em;')}>{v.cp.name}</h1>
                  <div style={css('display:flex; align-items:center; gap:10px; margin-top:6px;')}><span style={css('font-size:13px; color:#6E6E73;')}>DOT {v.cp.dot} · {v.cp.mc}</span><span style={v.cp.authChip}><span style={{ ...css('width:6px; height:6px; border-radius:999px;'), background: v.cp.authDot }}></span>{v.cp.auth}</span></div>
                </div>
              </div>
              <div style={css('display:flex; gap:8px;')}>
                <H as="button" onClick={v.cpEdit} style={css('height:36px; padding:0 14px; background:#fff; border:1px solid rgba(0,0,0,0.10); border-radius:10px; font-size:13px; font-weight:600; cursor:pointer;')} hover={css('background:rgba(0,0,0,0.04);')}>Edit</H>
                <H as="button" onClick={v.cpAddContact} style={css('height:36px; padding:0 14px; background:#007AFF; border:none; border-radius:10px; color:#fff; font-size:13px; font-weight:600; cursor:pointer;')} hover={css('background:#0066D6;')}>Add Contact</H>
              </div>
            </div>
            <div style={css('display:flex; gap:2px; margin:20px 0 22px; border-bottom:1px solid rgba(0,0,0,0.08); overflow-x:auto;')}>
              {v.carrierTabs.map((t: any, i: number) => (<button key={i} onClick={t.onClick} style={t.style}>{t.label}</button>))}
            </div>
            <div style={css('display:grid; grid-template-columns:1.4fr 1fr; gap:16px; align-items:start;')}>
              <div style={css('display:flex; flex-direction:column; gap:16px;')}>
                <div style={css('background:#fff; border:1px solid rgba(0,0,0,0.07); border-radius:14px; padding:18px;')}>
                  <div style={css('font-size:13px; font-weight:650; margin-bottom:14px;')}>Carrier Details</div>
                  {v.cp.details.map((d: any, i: number) => (
                    <div key={i} style={css('display:flex; justify-content:space-between; gap:12px; padding:9px 0; font-size:13.5px; border-top:1px solid rgba(0,0,0,0.05);')}><span style={css('color:#8E8E93;')}>{d.label}</span><span style={css('font-weight:550; text-align:right;')}>{d.value}</span></div>
                  ))}
                </div>
                <div style={css('background:#fff; border:1px solid rgba(0,0,0,0.07); border-radius:14px; padding:18px;')}>
                  <div style={css('font-size:13px; font-weight:650; margin-bottom:6px;')}>Requirements</div>
                  {v.cp.requirements.map((rq: any, i: number) => (
                    <div key={i} style={css('display:flex; align-items:center; gap:11px; padding:11px 0; border-top:1px solid rgba(0,0,0,0.05);')}><span style={{ color: rq.color, display: 'flex' }}>{rq.icon}</span><span style={css('flex:1; font-size:13.5px;')}>{rq.name}</span><span style={rq.chip}>{rq.status}</span></div>
                  ))}
                </div>
              </div>
              <div style={css('display:flex; flex-direction:column; gap:16px;')}>
                <div style={css('background:#fff; border:1px solid rgba(0,0,0,0.07); border-radius:14px; padding:18px;')}>
                  <div style={css('font-size:13px; font-weight:650; margin-bottom:12px;')}>Completeness</div>
                  <div style={css('display:flex; align-items:flex-end; gap:8px;')}><span style={css('font-size:36px; font-weight:700; letter-spacing:-0.02em; line-height:1; color:#248A3D;')}>{v.cp.complete}%</span></div>
                  <div style={css('height:7px; background:#F2F2F7; border-radius:999px; overflow:hidden; margin-top:12px;')}><div style={{ ...css('height:100%; background:#34C759; border-radius:999px;'), width: v.cp.complete + '%' }}></div></div>
                </div>
                <div style={css('background:#fff; border:1px solid rgba(0,0,0,0.07); border-radius:14px; padding:18px;')}>
                  <div style={css('display:flex; align-items:center; justify-content:space-between; margin-bottom:12px;')}><span style={css('font-size:13px; font-weight:650;')}>Contacts</span><button onClick={v.cpAddContact} style={css('font-size:12px; font-weight:600; color:#007AFF; background:none; border:none; cursor:pointer;')}>Add</button></div>
                  {v.cp.contacts.map((ct: any, i: number) => (
                    <div key={i} style={css('display:flex; align-items:center; gap:10px; padding:8px 0; border-top:1px solid rgba(0,0,0,0.05);')}><span style={{ ...css('width:30px; height:30px; border-radius:999px; flex:none; display:flex; align-items:center; justify-content:center; font-size:11px; font-weight:650; color:#fff;'), background: ct.color }}>{ct.initials}</span><div style={css('min-width:0;')}><div style={css('font-size:13px; font-weight:600;')}>{ct.name}</div><div style={css('font-size:11.5px; color:#8E8E93;')}>{ct.role}</div></div></div>
                  ))}
                </div>
              </div>
            </div>
            {(() => { const carrier = CARRIER_LIST.find((c: any) => c.id === this.state.carrierProfileId); return carrier ? <div style={{ marginTop: 16 }}><CarrierFmcsaPanel carrier={carrier} onChange={() => this.forceUpdate()} /></div> : null; })()}
          </div>
        )}
      </>
    );
  }

  // ===================== REPORTS =====================
  renderReports(v: any) {
    return (
      <div style={css('max-width:1240px; margin:0 auto; padding:28px 32px 64px;')}>
        <h1 style={css('margin:0 0 4px; font-size:28px; font-weight:700; letter-spacing:-0.02em;')}>Reports</h1>
        <p style={css('margin:0 0 22px; font-size:14px; color:#6E6E73;')}>Recruiting and compliance performance</p>
        <div style={css('display:grid; grid-template-columns:1.3fr 1fr; gap:16px; align-items:start;')}>
          <div style={css('background:#fff; border:1px solid rgba(0,0,0,0.07); border-radius:14px; padding:18px;')}>
            <div style={css('font-size:15px; font-weight:650; margin-bottom:16px;')}>Hiring Funnel</div>
            {v.funnel.map((f: any, i: number) => (
              <div key={i} style={css('margin-bottom:12px;')}>
                <div style={css('display:flex; justify-content:space-between; font-size:12.5px; margin-bottom:5px;')}><span style={css('color:#3a3a3c;')}>{f.label}</span><span style={css('font-weight:600; color:#6E6E73;')}>{f.count}</span></div>
                <div style={css('height:10px; background:#F2F2F7; border-radius:999px; overflow:hidden;')}><div style={{ ...css('height:100%; border-radius:999px;'), width: f.pct + '%', background: f.color }}></div></div>
              </div>
            ))}
          </div>
          <div style={css('display:flex; flex-direction:column; gap:16px;')}>
            <div style={css('background:#fff; border:1px solid rgba(0,0,0,0.07); border-radius:14px; padding:18px;')}>
              <div style={css('font-size:13px; font-weight:650; margin-bottom:14px;')}>DocuSign Completion</div>
              <div style={css('display:flex; justify-content:space-between; font-size:12.5px; margin-bottom:6px;')}><span style={css('color:#6E6E73;')}>Agreements signed</span><span style={css('font-weight:600;')}>{v.signed.text}</span></div>
              <div style={css('height:10px; background:#F2F2F7; border-radius:999px; overflow:hidden;')}><div style={{ ...css('height:100%; background:#007AFF; border-radius:999px;'), width: v.signed.pct + '%' }}></div></div>
            </div>
          </div>
        </div>
        <div style={css('display:grid; grid-template-columns:repeat(3,1fr); gap:16px; margin-top:16px; align-items:start;')}>
          <div style={css('background:#fff; border:1px solid rgba(0,0,0,0.07); border-radius:14px; padding:18px;')}>
            <div style={css('font-size:14px; font-weight:650; margin-bottom:16px;')}>Recruiter Performance</div>
            {!v.recruiters.length && <Empty>No hires yet.</Empty>}
            {v.recruiters.map((r: any, i: number) => (
              <div key={i} style={css('margin-bottom:13px;')}>
                <div style={css('display:flex; justify-content:space-between; font-size:12.5px; margin-bottom:5px;')}><span>{r.name}</span><span style={css('font-weight:600; color:#6E6E73;')}>{r.hires} hires</span></div>
                <div style={css('height:8px; background:#F2F2F7; border-radius:999px; overflow:hidden;')}><div style={{ ...css('height:100%; background:#007AFF; border-radius:999px;'), width: r.pct + '%' }}></div></div>
              </div>
            ))}
          </div>
          <div style={css('background:#fff; border:1px solid rgba(0,0,0,0.07); border-radius:14px; padding:18px; display:flex; flex-direction:column; align-items:center;')}>
            <div style={css('font-size:14px; font-weight:650; align-self:flex-start; margin-bottom:8px;')}>Candidate Sources</div>
            <div style={css('position:relative;')}>{v.sourcesDonut}<div style={css('position:absolute; inset:0; display:flex; flex-direction:column; align-items:center; justify-content:center;')}><div style={css('font-size:22px; font-weight:700;')}>{v.leadCount}</div><div style={css('font-size:11px; color:#8E8E93;')}>candidates</div></div></div>
            <div style={css('display:flex; flex-direction:column; gap:6px; width:100%; margin-top:14px;')}>
              {v.sources.map((s: any, i: number) => (
                <div key={i} style={css('display:flex; align-items:center; gap:8px; font-size:12px;')}><span style={{ ...css('width:9px; height:9px; border-radius:3px;'), background: s.color }}></span><span style={css('flex:1; color:#3a3a3c;')}>{s.label}</span><span style={css('font-weight:600; color:#6E6E73;')}>{s.pct}%</span></div>
              ))}
            </div>
          </div>
          <div style={css('background:#fff; border:1px solid rgba(0,0,0,0.07); border-radius:14px; padding:18px; display:flex; flex-direction:column; align-items:center;')}>
            <div style={css('font-size:14px; font-weight:650; align-self:flex-start; margin-bottom:8px;')}>Compliance Readiness</div>
            <div style={css('position:relative; margin-top:6px;')}>{v.complianceDonut}<div style={css('position:absolute; inset:0; display:flex; flex-direction:column; align-items:center; justify-content:center;')}><div style={css('font-size:26px; font-weight:700; color:#248A3D;')}>{v.ready.pct}%</div><div style={css('font-size:11px; color:#8E8E93;')}>ready</div></div></div>
            <div style={css('font-size:12.5px; color:#6E6E73; text-align:center; margin-top:14px; line-height:1.5;')}>{v.ready.text}</div>
          </div>
        </div>
      </div>
    );
  }

  // ===================== INTEGRATIONS (page) =====================
  renderIntegrationsPage(v: any) {
    return (
      <div style={css('max-width:1000px; margin:0 auto; padding:28px 32px 64px;')}>
        <h1 style={css('margin:0 0 4px; font-size:28px; font-weight:700; letter-spacing:-0.02em;')}>Integrations</h1>
        <p style={css('margin:0 0 22px; font-size:14px; color:#6E6E73;')}>Connect QuickHire to the tools your team already uses.</p>
        <div style={css('display:grid; grid-template-columns:repeat(2,1fr); gap:14px;')}>
          {v.integrations.map((it: any, i: number) => (
            <div key={i} style={css('background:#fff; border:1px solid rgba(0,0,0,0.07); border-radius:14px; padding:16px 18px;')}>
              <div style={css('display:flex; align-items:center; gap:12px;')}>
                <span style={{ ...css('width:40px; height:40px; flex:none; border-radius:10px; display:flex; align-items:center; justify-content:center; font-size:14px; font-weight:700; color:#fff;'), background: it.logoBg }}>{it.mark}</span>
                <div style={css('flex:1; min-width:0;')}><div style={css('font-size:14px; font-weight:650;')}>{it.name}</div><div style={css('display:flex; align-items:center; gap:6px; margin-top:2px;')}><span style={{ ...css('width:7px; height:7px; border-radius:999px;'), background: it.statusDot }}></span><span style={css('font-size:12px; color:#6E6E73;')}>{it.statusText}</span></div></div>
              </div>
              <div style={css('display:flex; gap:6px; margin-top:14px;')}>
                <button onClick={it.onPrimary} style={it.primaryStyle}>{it.primaryLabel}</button>
                <H as="button" onClick={it.onTest} style={css('flex:none; height:32px; padding:0 12px; font-size:12.5px; font-weight:600; background:#fff; border:1px solid rgba(0,0,0,0.12); border-radius:9px; cursor:pointer;')} hover={css('background:rgba(0,0,0,0.04);')}>Test</H>
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  // ===================== DOCUSIGN BUILDER (full-screen) =====================
  renderBuilder(v: any) {
    return (
      <div style={css('position:fixed; inset:0; z-index:60; background:#F5F5F7; display:flex; flex-direction:column;')}>
        <div style={css('height:58px; flex:none; display:flex; align-items:center; gap:14px; padding:0 18px; background:#fff; border-bottom:1px solid rgba(0,0,0,0.08);')}>
          <H as="button" onClick={v.closeBuilder} style={css('width:34px; height:34px; display:flex; align-items:center; justify-content:center; background:transparent; border:none; border-radius:9px; color:#6E6E73; cursor:pointer;')} hover={css('background:rgba(0,0,0,0.05);')}>{v.icXsm}</H>
          <div><div style={css('font-size:14px; font-weight:650;')}>Company Driver Agreement</div><div style={css('font-size:12px; color:#8E8E93;')}>Driver · GRAND ONE LLC</div></div>
          <div style={css('flex:1;')}></div>
          <H as="button" onClick={v.builderPreview} style={css('height:36px; padding:0 14px; font-size:13px; font-weight:600; background:#fff; border:1px solid rgba(0,0,0,0.12); border-radius:9px; cursor:pointer;')} hover={css('background:rgba(0,0,0,0.04);')}>Preview</H>
          <H as="button" onClick={v.builderSaveDraft} style={css('height:36px; padding:0 14px; font-size:13px; font-weight:600; background:#fff; border:1px solid rgba(0,0,0,0.12); border-radius:9px; cursor:pointer;')} hover={css('background:rgba(0,0,0,0.04);')}>Save Draft</H>
          <H as="button" onClick={v.builderSend} style={css('height:36px; padding:0 16px; font-size:13px; font-weight:600; background:#007AFF; border:none; border-radius:9px; color:#fff; cursor:pointer;')} hover={css('background:#0066D6;')}>Send</H>
        </div>
        <div style={css('flex:1; display:flex; min-height:0;')}>
          <div style={css('width:240px; flex:none; border-right:1px solid rgba(0,0,0,0.08); background:#fff; overflow-y:auto; padding:18px 14px;')}>
            <div style={css('font-size:11px; font-weight:600; letter-spacing:0.04em; text-transform:uppercase; color:#8E8E93; margin-bottom:10px;')}>Field Tools</div>
            <div style={css('display:grid; grid-template-columns:1fr 1fr; gap:8px; margin-bottom:22px;')}>
              {v.builderTools.map((t: any, i: number) => (<button key={i} onClick={t.onClick} style={t.style}>{t.icon}<span style={css('font-size:11.5px; font-weight:600;')}>{t.label}</span></button>))}
            </div>
            <div style={css('font-size:11px; font-weight:600; letter-spacing:0.04em; text-transform:uppercase; color:#8E8E93; margin-bottom:10px;')}>Auto-Fill Groups</div>
            {v.autofillGroups.map((g: any, i: number) => (
              <div key={i} style={css('margin-bottom:6px;')}>
                <div style={css('font-size:12.5px; font-weight:650; padding:7px 8px; color:#1D1D1F;')}>{g.name}</div>
                {g.fields.map((f: any, j: number) => (
                  <H as="button" key={j} onClick={f.onClick} style={css('display:flex; align-items:center; gap:8px; width:100%; text-align:left; padding:6px 8px; font-size:12.5px; background:transparent; border:none; border-radius:7px; cursor:pointer; color:#3a3a3c;')} hover={css('background:rgba(0,0,0,0.04);')}><span style={{ ...css('width:7px; height:7px; border-radius:999px;'), background: f.dot }}></span>{f.label}</H>
                ))}
              </div>
            ))}
          </div>

          <div style={css('flex:1; min-width:0; overflow:auto; padding:28px; display:flex; justify-content:center;')}>
            <div onClick={v.placeField} style={{ ...css('width:680px; min-height:880px; background:#fff; border:1px solid rgba(0,0,0,0.10); border-radius:6px; box-shadow:0 8px 30px rgba(0,0,0,0.08); padding:54px 60px; position:relative;'), cursor: v.docCursor }}>
              <div style={css('font-size:19px; font-weight:700; text-align:center; margin-bottom:4px;')}>COMPANY DRIVER AGREEMENT</div>
              <div style={css('font-size:12px; color:#8E8E93; text-align:center; margin-bottom:28px;')}>GRAND ONE LLC · DOT 1234567</div>
              <div style={css('font-size:12.5px; color:#48484A; line-height:1.9;')}>This Company Driver Agreement ("Agreement") is entered into between GRAND ONE LLC ("Carrier") and the driver named below ("Driver"). The Driver agrees to operate commercial motor vehicles in compliance with all FMCSA regulations and company safety policies.</div>
              <div style={css('height:14px;')}></div>
              <div style={css('font-size:12.5px; color:#48484A; line-height:1.9;')}>Driver Name: ________________________  CDL #: ________________  State: ______</div>
              <div style={css('height:8px;')}></div>
              <div style={css('font-size:12.5px; color:#48484A; line-height:1.9;')}>The Driver acknowledges receipt of the company handbook and agrees to the terms of compensation, hours-of-service rules, and equipment use policies set forth herein.</div>
              <div style={css('height:120px;')}></div>
              <div style={css('font-size:12.5px; color:#48484A; line-height:1.9;')}>Driver Signature: ____________________________   Date: ____________</div>
              {v.placedFields.map((f: any, i: number) => (<div key={i} onClick={f.onSelect} style={f.style}>{f.label}</div>))}
              {v.builderHint && (
                <div style={css('position:absolute; top:50%; left:50%; transform:translate(-50%,-50%); text-align:center; pointer-events:none;')}>
                  <div style={css('font-size:13px; color:#007AFF; font-weight:600; background:rgba(0,122,255,0.08); padding:8px 14px; border-radius:10px;')}>Click on the document to place a {v.activeToolLabel} field</div>
                </div>
              )}
            </div>
          </div>

          <div style={css('width:280px; flex:none; border-left:1px solid rgba(0,0,0,0.08); background:#fff; overflow-y:auto; padding:18px 16px;')}>
            <div style={css('font-size:11px; font-weight:600; letter-spacing:0.04em; text-transform:uppercase; color:#8E8E93; margin-bottom:10px;')}>Recipients</div>
            {v.recipients.map((r: any, i: number) => (
              <div key={i} style={css('display:flex; align-items:center; gap:9px; padding:9px 10px; background:#F9FAFB; border:1px solid rgba(0,0,0,0.06); border-radius:10px; margin-bottom:7px;')}>
                <span style={{ ...css('width:26px; height:26px; border-radius:999px; flex:none; display:flex; align-items:center; justify-content:center; font-size:10px; font-weight:650; color:#fff;'), background: r.color }}>{r.initials}</span>
                <div style={css('flex:1; min-width:0;')}><div style={css('font-size:12.5px; font-weight:600;')}>{r.name}</div><div style={css('font-size:11px; color:#8E8E93;')}>{r.role}</div></div>
              </div>
            ))}
            <div style={css('border-top:1px solid rgba(0,0,0,0.07); margin:14px 0; padding-top:14px;')}>
              <div style={css('font-size:11px; font-weight:600; letter-spacing:0.04em; text-transform:uppercase; color:#8E8E93; margin-bottom:12px;')}>Field Inspector</div>
              {v.hasSelectedField && (
                <>
                  <div style={css('font-size:13px; font-weight:650; margin-bottom:12px;')}>{v.selectedField.label}</div>
                  <div style={css('display:flex; align-items:center; justify-content:space-between; padding:9px 0;')}><span style={css('font-size:12.5px; color:#6E6E73;')}>Required</span><button onClick={v.toggleReq} style={v.reqToggle}><span style={v.reqKnob}></span></button></div>
                  <div style={css('display:flex; align-items:center; justify-content:space-between; padding:9px 0;')}><span style={css('font-size:12.5px; color:#6E6E73;')}>Editable by signer</span><button onClick={v.toggleEdit} style={v.editToggle}><span style={v.editKnob}></span></button></div>
                  <div style={css('display:flex; align-items:center; justify-content:space-between; padding:9px 0;')}><span style={css('font-size:12.5px; color:#6E6E73;')}>Locked</span><button onClick={v.toggleLock} style={v.lockToggle}><span style={v.lockKnob}></span></button></div>
                </>
              )}
              {v.noSelectedField && (
                <div style={css('font-size:12.5px; color:#8E8E93; line-height:1.5;')}>Select a placed field to edit its properties, or pick an auto-fill value to drop it on the document.</div>
              )}
            </div>
            <div style={css('border-top:1px solid rgba(0,0,0,0.07); padding-top:14px;')}>
              <div style={css('font-size:11px; font-weight:600; letter-spacing:0.04em; text-transform:uppercase; color:#8E8E93; margin-bottom:8px;')}>Legend</div>
              {v.legend.map((l: any, i: number) => (
                <div key={i} style={css('display:flex; align-items:center; gap:8px; font-size:12px; color:#6E6E73; padding:3px 0;')}><span style={{ ...css('width:12px; height:12px; border-radius:4px;'), background: l.color }}></span>{l.label}</div>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ===================== MISSING FIELDS SHEET =====================
  renderMissingSheet(v: any) {
    return (
      <div onClick={v.closeMissing} style={css('position:fixed; inset:0; z-index:70; background:rgba(0,0,0,0.24); backdrop-filter:blur(3px); display:flex; align-items:center; justify-content:center; animation:qhFade .18s ease;')}>
        <div onClick={v.stop} style={css('width:440px; max-width:92vw; background:#fff; border-radius:18px; box-shadow:0 30px 80px rgba(0,0,0,0.3); padding:24px;')}>
          <div style={css('display:flex; align-items:center; gap:11px; margin-bottom:6px;')}><span style={css('width:38px; height:38px; border-radius:10px; background:rgba(255,159,10,0.14); color:#FF9F0A; display:flex; align-items:center; justify-content:center;')}>{v.icAlert}</span><h2 style={css('margin:0; font-size:18px; font-weight:650;')}>Some fields are missing</h2></div>
          <p style={css('margin:8px 0 14px; font-size:13.5px; color:#6E6E73; line-height:1.5;')}>These auto-fill values aren't available yet. You can fill them in now or let the driver complete them.</p>
          <div style={css('background:#F9FAFB; border:1px solid rgba(0,0,0,0.06); border-radius:12px; padding:6px 14px; margin-bottom:18px;')}>
            {v.missingFields.map((m: any, i: number) => (
              <div key={i} style={css('display:flex; align-items:center; gap:9px; padding:9px 0; font-size:13px; border-bottom:1px solid rgba(0,0,0,0.05);')}>{v.icAlertSm4}<span style={css('font-weight:550;')}>{m.name}</span></div>
            ))}
          </div>
          <div style={css('display:flex; gap:8px;')}>
            <H as="button" onClick={v.fillNow} style={css('flex:1; height:40px; background:#007AFF; border:none; border-radius:10px; color:#fff; font-size:13.5px; font-weight:600; cursor:pointer;')} hover={css('background:#0066D6;')}>Fill Now</H>
            <H as="button" onClick={v.letDriver} style={css('flex:1; height:40px; background:#fff; border:1px solid rgba(0,0,0,0.12); border-radius:10px; font-size:13.5px; font-weight:600; cursor:pointer;')} hover={css('background:rgba(0,0,0,0.04);')}>Let Driver Complete</H>
          </div>
        </div>
      </div>
    );
  }

  // ===================== TASK DRAWER =====================
  renderDotSheet(v: any) {
    return (
      <div onClick={v.closeDotSheet} style={css('position:fixed; inset:0; z-index:75; background:rgba(0,0,0,0.24); backdrop-filter:blur(3px); display:flex; align-items:center; justify-content:center; animation:qhFade .16s ease;')}>
        <div onClick={v.stop} style={css('width:440px; max-width:92vw; background:#fff; border-radius:18px; box-shadow:0 30px 80px rgba(0,0,0,0.3); padding:24px;')}>
          <div style={css('display:flex; align-items:center; gap:11px; margin-bottom:4px;')}><span style={css('width:38px; height:38px; border-radius:10px; background:rgba(0,122,255,0.10); color:#007AFF; display:flex; align-items:center; justify-content:center;')}>{v.icCarrier}</span><div><h2 style={css('margin:0; font-size:17px; font-weight:650;')}>Carrier found</h2><div style={css('font-size:12px; color:#8E8E93;')}>Verified via FMCSA · DOT {v.dotLookupShown}</div></div></div>
          <div style={css('background:#F9FAFB; border:1px solid rgba(0,0,0,0.06); border-radius:12px; padding:6px 14px; margin:16px 0 18px;')}>
            {v.dotResult.map((d: any, i: number) => (
              <div key={i} style={css('display:flex; justify-content:space-between; gap:12px; padding:9px 0; font-size:13px; border-bottom:1px solid rgba(0,0,0,0.05);')}><span style={css('color:#8E8E93;')}>{d.label}</span>{d.isChip && (<span style={d.chip}>{d.value}</span>)}{d.isText && (<span style={css('font-weight:550; text-align:right;')}>{d.value}</span>)}</div>
            ))}
          </div>
          <div style={css('display:flex; gap:8px;')}>
            <H as="button" onClick={v.saveDot} style={css('flex:1; height:40px; background:#007AFF; border:none; border-radius:10px; color:#fff; font-size:13.5px; font-weight:600; cursor:pointer;')} hover={css('background:#0066D6;')}>Save Carrier</H>
            <H as="button" onClick={v.closeDotSheet} style={css('flex:none; height:40px; padding:0 16px; background:#fff; border:1px solid rgba(0,0,0,0.12); border-radius:10px; font-size:13.5px; font-weight:600; cursor:pointer;')} hover={css('background:rgba(0,0,0,0.04);')}>Cancel</H>
          </div>
        </div>
      </div>
    );
  }

  // ===================== COMMAND PALETTE =====================
  renderPalette(v: any) {
    return (
      <div onClick={v.closePalette} style={css('position:fixed; inset:0; z-index:80; background:rgba(0,0,0,0.24); backdrop-filter:blur(3px); display:flex; align-items:flex-start; justify-content:center; padding-top:14vh; animation:qhFade .16s ease;')}>
        <div onClick={v.stop} style={css('width:560px; max-width:92vw; background:rgba(255,255,255,0.98); border:1px solid rgba(0,0,0,0.08); border-radius:16px; box-shadow:0 30px 80px rgba(0,0,0,0.3); overflow:hidden;')}>
          <div style={css('display:flex; align-items:center; gap:11px; padding:14px 18px; border-bottom:1px solid rgba(0,0,0,0.07);')}>
            <span style={css('color:#8E8E93; display:flex;')}>{v.icSearch}</span>
            <input value={v.paletteQuery} onChange={v.onPaletteQuery} placeholder="Search drivers, carriers, documents, tasks…" autoFocus style={css('flex:1; border:none; outline:none; font-size:15px; font-family:inherit; background:transparent;')} />
            <span style={css('font-size:11px; font-weight:600; color:#8E8E93; background:#F2F2F7; border-radius:6px; padding:2px 7px;')}>ESC</span>
          </div>
          <div style={css('max-height:340px; overflow-y:auto; padding:8px;')}>
            {v.paletteResults.map((r: any, i: number) => (
              <H as="button" key={i} onClick={r.onClick} style={css('display:flex; align-items:center; gap:12px; width:100%; text-align:left; padding:10px 12px; background:transparent; border:none; border-radius:10px; cursor:pointer;')} hover={css('background:rgba(0,0,0,0.05);')}>
                <span style={{ ...css('width:30px; height:30px; flex:none; border-radius:8px; display:flex; align-items:center; justify-content:center;'), background: r.bg, color: r.fg }}>{r.icon}</span>
                <div style={css('flex:1; min-width:0;')}><div style={css('font-size:13.5px; font-weight:600;')}>{r.title}</div><div style={css('font-size:12px; color:#8E8E93;')}>{r.sub}</div></div>
                <span style={css('color:#C7C7CC; display:flex;')}>{v.icChevRight}</span>
              </H>
            ))}
          </div>
        </div>
      </div>
    );
  }

  // ===================== TOASTS =====================
  renderToasts(v: any) {
    return (
      <div style={css('position:fixed; top:18px; right:18px; z-index:90; display:flex; flex-direction:column; gap:10px; width:340px; max-width:90vw; pointer-events:none;')}>
        {v.toasts.map((t: any) => (
          <div key={t.id} style={css('display:flex; align-items:flex-start; gap:11px; padding:13px 15px; background:rgba(255,255,255,0.96); backdrop-filter:blur(20px); border:1px solid rgba(0,0,0,0.08); border-radius:13px; box-shadow:0 12px 30px rgba(0,0,0,0.12); pointer-events:auto; animation:qhToastIn .24s ease;')}>
            <span style={{ ...css('width:22px; height:22px; flex:none; border-radius:999px; display:flex; align-items:center; justify-content:center;'), background: t.iconBg, color: t.iconFg }}>{t.icon}</span>
            <div style={css('flex:1; min-width:0;')}><div style={css('font-size:13.5px; font-weight:600;')}>{t.title}</div>{t.hasBody && (<div style={css('font-size:12.5px; color:#6E6E73; margin-top:1px;')}>{t.body}</div>)}</div>
            <H as="button" onClick={t.onClose} style={css('width:22px; height:22px; flex:none; display:flex; align-items:center; justify-content:center; background:transparent; border:none; border-radius:6px; color:#8E8E93; cursor:pointer;')} hover={css('background:rgba(0,0,0,0.06);')}>{v.icXtiny}</H>
          </div>
        ))}
      </div>
    );
  }
}
