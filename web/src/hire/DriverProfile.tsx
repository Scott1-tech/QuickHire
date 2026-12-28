/* One driver, one page: where they are, the next thing to do, the whole file,
   and everything that was said. */
import React from 'react';
import { COMPANY, session } from '../shell/session';
import { Avatar, T, Icon, ToastHost, useToasts } from '../tasks/lib';
import { Btn, Card, Dropdown, Input, MenuItem, MenuSep, Modal, Select, Textarea, inputStyle } from '../esign/ui';
import { PhoneLink } from '../phone/PhoneLink';
import { CopyText } from '../shell/CopyText';
import { TimeAgo } from '../shell/TimeAgo';
import { showUndo } from '../shell/undo';
import { isTypingTarget } from '../shell/shortcuts';
import { openFile, pickAndSave, removeFile, saveFile } from '../shell/files';
import { appNav } from '../shell/nav';
import { useAbout } from '../shell/workset';
import { requestIntent } from '../shell/intents';
import { SlaChip, useViewportWidth } from '../pipes/ui';
import { StageBar } from '../pipes/StageBar';
import { useMoveFlow } from '../pipes/MoveFlow';
import { EditRow, Editable, customEditable, plain } from '../pipes/RecordCard';
import { pipeCfg } from '../pipes/config';
import { RECRUITERS } from '../pipes/stages';
import { daysInStage, finalStages, fmtDay, nextStageOf, nextStepOf, ownerOf, pipeOfDriver, recordSla, stageDef, stageOf, suggestedNextStep, titleOf } from '../pipes/lifecycle';
import * as S from '../pipes/service';
import { useEsign } from '../esign/store';
import { STATUS_META } from '../esign/model';
import * as remote from '../esign/remote';
import { CATALOG } from '../esign/catalog';
import { svc as comms, useComms } from '../comms/store';
import { svc, useHire } from './store';
import { FileItem, GROUPS, ItemState, driverFile, nextFor, policyCheck, progress } from './file';
import { canEmail, canText, prepareSigning, requestItems, requestText, sendEmail, sendText, setExpiry, setItem, unassignTruck } from './send';
import { WorkHistory } from './WorkHistory';

type Toast = (t: string, k?: string) => void;
const LOOK: Record<ItemState, { icon: string; color: string; bg: string; label: string }> = {
  done: { icon: 'check', color: '#248A3D', bg: 'rgba(52,199,89,0.14)', label: 'Done' }, waiting: { icon: 'clock', color: '#0066CC', bg: 'rgba(0,122,255,0.11)', label: 'Waiting' },
  expiring: { icon: 'clock', color: '#A05A00', bg: 'rgba(255,159,10,0.16)', label: 'Expiring' }, problem: { icon: 'alert', color: '#C62820', bg: 'rgba(255,59,48,0.12)', label: 'Problem' }, todo: { icon: 'circle', color: '#8E8E93', bg: '#F2F2F7', label: 'Needed' },
};
const FORMS = ['clearinghouse_consent', 'drug_testing_consent', 'mvr_consent', 'offer_letter', 'company_driver_agreement', 'owner_operator_agreement', 'equipment_lease', 'w9', 'psp_consent'];

export default function DriverProfile({ driverId, onBack }: { driverId: string; go: (p: string) => void; onBack: () => void }) {
  useHire(); const es = useEsign(); useComms();
  const { toasts, toast } = useToasts(); const vw = useViewportWidth(); const narrow = vw < 760, stacked = vw < 1120;
  const d = svc.driver(driverId); useAbout(d);
  const [tab, setTab] = React.useState<'file' | 'details' | 'history' | 'activity'>('file');
  const [ask, setAsk] = React.useState<string[] | null>(null); const [sign, setSign] = React.useState<string[] | null>(null);
  const [focus, setFocus] = React.useState<{ names: string[]; n: number }>({ names: [], n: 0 });
  React.useEffect(() => { setTab('file'); setAsk(null); setSign(null); }, [driverId]);
  const pipe = pipeOfDriver(d);
  const say = (r: S.ActionResult) => { if (r.ok && r.undo) showUndo(r.message, r.undo.undo); else toast(r.message, r.kind === 'danger' ? 'error' : r.kind || 'success'); };
  const onCheck = (a: any) => { if (a.kind === 'openProfile') setTab('details'); else say(S.runAction(pipe, driverId, a)); };
  const flow = useMoveFlow(pipe, driverId, say, onCheck);
  if (!d) return <div style={{ padding: 40, textAlign: 'center' }}><p style={{ color: T.muted }}>This driver was removed.</p><Btn onClick={onBack}>Back</Btn></div>;

  const envs = es.envelopes.filter((e) => !e.deletedAt && (e.driverId ? e.driverId === d.id : !session && (e.driverName || '').toLowerCase() === d.name.toLowerCase()));
  const items = driverFile(d, envs); const next = nextFor(d, items); const stage = stageOf(pipe, d); const def = flow.def; const closed = !!stageDef(def, stage)?.final; const first = d.name.split(' ')[0];
  const nextKey = nextStageOf(def, stage); const nextStage = nextKey ? stageDef(def, nextKey) : null;
  const toSign = items.filter((i) => i.catalog && i.state === 'todo').map((i) => i.catalog!);
  const lacking = items.filter((i) => i.group === 'driver' && i.required && i.state !== 'done').map((i) => i.name);
  const remind = async (id: string) => { const r = await remote.remind(id); toast(r.ok ? remote.missedNote(r) || 'Reminder sent' : r.errors[0], r.ok && !r.undelivered?.length ? 'success' : 'warning'); };
  const act = () => {
    if (next.act === 'request') setAsk(next.names); else if (next.act === 'sign') setSign(items.filter((i) => next.names.includes(i.name) && i.catalog).map((i) => i.catalog!));
    else if (next.act === 'remind' && next.envelopeId) void remind(next.envelopeId); else if (next.act === 'check') { setTab('file'); setFocus({ names: next.names, n: focus.n + 1 }); } else if (next.act === 'move' && nextKey) flow.move(nextKey);
  };
  const label = { request: 'Ask now', sign: 'Prepare to send', remind: 'Remind', check: 'Update', move: nextStage ? nextStage.label || `Move to ${titleOf(nextStage)}` : '', none: '' }[next.act];
  const call = () => say(S.call(pipe, d.id));
  const tabs = [['file', 'File'], ['details', 'Details'], ['history', 'Work history'], ...(stacked ? [['activity', 'Activity']] : [])] as [typeof tab, string][]; const shown = !stacked && tab === 'activity' ? 'file' : tab;

  return <div data-testid="driver-profile" style={{ minHeight: '100%', background: '#F5F6F8' }}>
    <ToastHost toasts={toasts} />
    <header style={{ background: '#fff', borderBottom: `1px solid ${T.hair}`, padding: narrow ? '12px 16px 14px' : '14px 24px 16px' }}>
      <button type="button" onClick={onBack} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, border: 0, background: 'none', padding: '4px 6px 4px 0', color: T.muted, fontSize: 13, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}><Icon name="chevronLeft" size={15} />Back</button>
      <div style={{ display: 'flex', gap: 14, alignItems: 'center', flexWrap: 'wrap', margin: '8px 0 14px' }}>
        <Avatar name={d.name} size={narrow ? 44 : 52} />
        <div style={{ flex: '1 1 280px', minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 9, flexWrap: 'wrap' }}><h1 style={{ margin: 0, fontSize: 22, fontWeight: 700, letterSpacing: '-0.02em' }}>{d.name}</h1>{d.archived ? <span style={{ fontSize: 12, fontWeight: 650, color: '#C62820' }}>Archived</span> : !closed && <SlaChip days={daysInStage(pipe, d)} level={recordSla(def, d)} />}</div>
          <div style={{ display: 'flex', gap: '3px 14px', flexWrap: 'wrap', alignItems: 'center', marginTop: 4, fontSize: 13, color: T.muted }}>
            <span>{[d.position, d.carrier].filter(Boolean).join(', ') || 'No carrier yet'}</span>{d.phone && <PhoneLink phone={d.phone} name={d.name} recordId={d.id} kind="driver" />}{d.email && <CopyText text={d.email} href={`mailto:${d.email}`} label="email" />}
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <Btn icon="phone" disabled={!d.phone} onClick={call}>Call</Btn><Btn icon="mail" onClick={() => setAsk(lacking)} data-testid="ask-docs">Ask for documents</Btn><Btn icon="sign" onClick={() => setSign(toSign)} data-testid="send-sign">Send to sign</Btn>
          <Dropdown align="right" width={230} trigger={<Btn icon="more" aria-label="More actions" />}>{(close: any) => { const go = (fn: () => void) => () => { close(); fn(); }; return <>
            <MenuItem icon="listChecks" label="New task" onClick={go(() => { appNav().go('tasks'); requestIntent('newTask'); })} />
            <MenuSep />{finalStages(def).filter((s) => s.name !== stage).map((s) => <MenuItem key={s.name} icon={s.final === 'lost' ? 'ban' : 'arrowRight'} label={s.label || titleOf(s)} onClick={go(() => flow.move(s.name))} />)}
            <MenuSep /><MenuItem icon="archive" label={d.archived ? 'Restore' : 'Archive'} onClick={go(() => { if (d.archived) svc.unarchive(d.id); else { svc.archive(d.id, ''); showUndo(`${d.name} archived`, () => svc.unarchive(d.id)); } })} />
            <MenuItem icon="trash" danger label="Delete" onClick={go(() => { onBack(); say(S.removeRecord(pipe, d.id)); })} />
          </>; }}</Dropdown>
        </div>
      </div>
      <StageBar def={def} stage={stage} onMove={flow.move} />
    </header>

    <div style={{ display: 'grid', gridTemplateColumns: stacked ? 'minmax(0,1fr)' : 'minmax(0,1fr) 388px', gap: 20, padding: narrow ? '16px 12px 110px' : '20px 24px 110px', maxWidth: 1360, margin: '0 auto', alignItems: 'start' }}>
      <main style={{ minWidth: 0 }}>
        <section data-testid="next-step" style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap', background: '#fff', border: `1px solid ${next.tone === 'danger' ? 'rgba(255,59,48,0.35)' : T.border}`, borderRadius: 14, padding: '16px 18px', marginBottom: 18 }}>
          <div style={{ flex: '1 1 240px', minWidth: 0 }}><div style={{ fontSize: 17, fontWeight: 700, letterSpacing: '-0.01em', color: next.tone === 'danger' ? '#B3261E' : T.text }}>{next.title}</div>{next.body && <div style={{ fontSize: 13.5, color: T.muted, marginTop: 3, lineHeight: 1.45 }}>{next.body}</div>}</div>
          {label && !closed && <Btn kind="primary" onClick={act} data-testid="next-act">{label}</Btn>}
        </section>
        <div role="tablist" style={{ display: 'flex', gap: 2, borderBottom: `1px solid ${T.border}`, marginBottom: 16, overflowX: 'auto' }}>{tabs.map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={shown === k} onClick={() => setTab(k)} style={{ height: 40, padding: '0 14px', border: 0, borderBottom: `2px solid ${shown === k ? '#007AFF' : 'transparent'}`, marginBottom: -1, background: 'none', color: shown === k ? T.text : T.muted, fontSize: 13.5, fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap', fontFamily: 'inherit' }}>{l}</button>)}</div>
        {shown === 'file' && <FileTab d={d} items={items} envs={envs} focus={focus} toast={toast} onAsk={(n) => setAsk(n)} onSign={(k) => setSign(k)} onRemind={remind} />}
        {shown === 'details' && <DetailsTab d={d} items={items} pipe={pipe} toast={toast} />}
        {shown === 'history' && <WorkHistory d={d} toast={toast} />}
        {shown === 'activity' && <Timeline d={d} toast={toast} stage={stage} />}
      </main>
      {!stacked && <aside style={{ position: 'sticky', top: 20, maxHeight: 'calc(100vh - 104px)', overflowY: 'auto', borderRadius: 14 }}><Timeline d={d} toast={toast} stage={stage} /></aside>}
    </div>
    {ask && <AskModal d={d} items={items} start={ask} onClose={() => setAsk(null)} toast={toast} />}
    {sign && <SignModal d={d} items={items} start={sign} first={first} onClose={() => setSign(null)} toast={toast} />}
    {flow.modal}
  </div>;
}

/* ───────── the file ───────── */
function FileTab({ d, items, envs, focus, toast, onAsk, onSign, onRemind }: { d: any; items: FileItem[]; envs: any[]; focus: { names: string[]; n: number }; toast: Toast; onAsk: (n: string[]) => void; onSign: (k: string[]) => void; onRemind: (id: string) => void }) {
  const p = progress(items); const root = React.useRef<HTMLDivElement>(null); const [add, setAdd] = React.useState<string | null>(null);
  React.useEffect(() => { if (focus.n) root.current?.querySelector(`[data-item="${CSS.escape(focus.names[0] || '')}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }); }, [focus.n]); // eslint-disable-line react-hooks/exhaustive-deps
  usePasteToUpload(d.id, toast);
  const upload = (i: FileItem) => pickAndSave('application/pdf,image/*', (f) => { if (i.doc) svc.setDocFile(d.id, i.doc.key, f.id, f.name); else svc.addDocument(d.id, i.name, 'collected', f.id, f.name); if (i.group !== 'check') setItem(d.id, i, 'done'); toast(`${i.name} saved`, 'success'); }, (m) => toast(m, 'error'));
  return <div ref={root} data-testid="driver-file">
    <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 16 }}><div role="progressbar" aria-valuenow={p.have} aria-valuemax={p.total} aria-label="Driver file" style={{ flex: 1, height: 7, borderRadius: 9, background: '#E2E4E9', overflow: 'hidden' }}><div style={{ width: `${p.total ? (p.have / p.total) * 100 : 0}%`, height: 7, background: p.have === p.total ? '#34C759' : '#007AFF' }} /></div><span style={{ fontSize: 13, fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{p.have} of {p.total} done</span></div>
    {GROUPS.map((g) => { const list = items.filter((i) => i.group === g.key); if (!list.length) return null; const order: ItemState[] = ['problem', 'expiring', 'todo', 'waiting', 'done']; list.sort((a, b) => order.indexOf(a.state) - order.indexOf(b.state));
      const forms = list.filter((i) => i.catalog && i.state === 'todo').map((i) => i.catalog!); const want = g.key === 'driver' ? list.filter((i) => i.state === 'todo' || i.state === 'problem').map((i) => i.name) : [];
      return <section key={g.key} style={{ marginBottom: 20 }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, marginBottom: 8, flexWrap: 'wrap' }}><h2 style={{ margin: 0, fontSize: 15, fontWeight: 700 }}>{g.title}</h2><span style={{ flex: 1, fontSize: 12.5, color: T.faint }}>{g.hint}</span>
          {want.length > 1 && <LinkBtn onClick={() => onAsk(want)}>Ask for all {want.length}</LinkBtn>}{forms.length > 1 && <LinkBtn onClick={() => onSign(forms)}>Send all {forms.length}</LinkBtn>}{g.key === 'driver' && <LinkBtn onClick={() => setAdd('')}>Add a document</LinkBtn>}</div>
        <Card style={{ overflow: 'hidden' }}>{list.map((i, n) => <ItemRow key={i.key} d={d} i={i} first={!n} lit={focus.names.includes(i.name)} upload={() => upload(i)} onAsk={() => onAsk([i.name])} onSign={() => onSign([i.catalog || i.consent!])} onRemind={onRemind} toast={toast} />)}</Card>
      </section>; })}
    {envs.length > 0 && <section><h2 style={{ margin: '0 0 8px', fontSize: 15, fontWeight: 700 }}>Sent for signature</h2><Card style={{ overflow: 'hidden' }}>{envs.slice(0, 12).map((e, n) => { const m = STATUS_META[e.status]; return <button key={e.id} type="button" onClick={() => { appNav().go('docusign'); requestIntent(e.status === 'draft' ? 'prepareEnvelope' : 'openEnvelope', e.id); }} style={{ display: 'flex', width: '100%', gap: 10, alignItems: 'center', textAlign: 'left', padding: '12px 16px', border: 0, borderTop: n ? `1px solid ${T.hair}` : 0, background: 'none', cursor: 'pointer', fontFamily: 'inherit', color: T.text }}><span style={{ flex: 1, minWidth: 0, fontSize: 13.5, fontWeight: 600 }}>{e.title}</span><span style={{ fontSize: 12.5, fontWeight: 600, color: m?.color }}>{m?.label || e.status}</span><Icon name="chevronRight" size={15} style={{ color: T.faint }} /></button>; })}</Card></section>}
    {add != null && <Modal title="Add a document" onClose={() => setAdd(null)} width={400} footer={<><Btn onClick={() => setAdd(null)}>Cancel</Btn><Btn kind="primary" disabled={!add.trim()} onClick={() => { svc.addDocument(d.id, add.trim(), 'missing'); setAdd(null); }}>Add</Btn></>}><Input autoFocus aria-label="Document name" placeholder="For example, Hazmat certificate" value={add} onChange={(e: any) => setAdd(e.target.value)} /></Modal>}
  </div>;
}
function ItemRow({ d, i, first, lit, upload, onAsk, onSign, onRemind, toast }: { d: any; i: FileItem; first: boolean; lit: boolean; upload: () => void; onAsk: () => void; onSign: () => void; onRemind: (id: string) => void; toast: Toast }) {
  const look = LOOK[i.state]; const check = i.group === 'check'; const [date, setDate] = React.useState(false); const has = !!i.doc?.fileId; const open = i.state !== 'done' && i.state !== 'expiring';
  const mark = (to: 'done' | 'waiting' | 'problem' | 'todo') => { const snap = JSON.parse(JSON.stringify(svc.driver(d.id))); setItem(d.id, i, to); showUndo(`${i.name} updated`, () => svc.replace(snap)); };
  const word = check ? { done: 'Clear', waiting: 'Ordered', problem: 'Did not pass', todo: 'Not ordered', expiring: 'Clear' }[i.state] : i.group === 'sign' ? { done: 'Signed', waiting: 'Out for signature', problem: 'Problem', todo: 'Not sent', expiring: 'Signed' }[i.state] : i.state === 'waiting' ? (i.doc?.requestedAt ? `Asked ${fmtDay(i.doc.requestedAt)}` : 'Asked') : look.label;
  return <div data-item={i.name} data-state={i.state} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '11px 14px', borderTop: first ? 0 : `1px solid ${T.hair}`, flexWrap: 'wrap', background: lit ? 'rgba(0,122,255,0.05)' : undefined }}>
    <span aria-hidden style={{ width: 26, height: 26, flex: 'none', borderRadius: 99, background: look.bg, color: look.color, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}><Icon name={look.icon} size={13} /></span>
    <div style={{ flex: '1 1 190px', minWidth: 0 }}><div style={{ fontSize: 13.5, fontWeight: 600 }}>{i.name}{!i.required && <span style={{ fontWeight: 500, color: T.faint }}> (optional)</span>}</div><div style={{ fontSize: 12.5, color: i.state === 'done' ? T.faint : look.color, overflowWrap: 'anywhere' }}>{[word, i.note].filter(Boolean).join('. ')}</div></div>
    <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
      {date && i.doc && <input type="date" autoFocus aria-label={`${i.name} expires`} defaultValue={i.exp ? new Date(i.exp).toISOString().slice(0, 10) : ''} onBlur={(e) => { setExpiry(d.id, i, e.target.value); setDate(false); }} style={{ ...inputStyle, height: 32, width: 146, fontSize: 12.5 }} />}
      {has && <Btn size="sm" onClick={() => { if (!openFile(i.doc.fileId)) toast('This file is not on this device yet', 'info'); }}>View</Btn>}
      {i.envelopeId ? <Btn size="sm" onClick={() => onRemind(i.envelopeId!)}>Remind</Btn> : i.catalog && open ? <Btn size="sm" onClick={onSign}>Send</Btn> : i.group === 'driver' && open ? <><Btn size="sm" onClick={upload}>Upload</Btn>{i.state !== 'waiting' && <Btn size="sm" onClick={onAsk}>Ask</Btn>}</> : null}
      {check && open && <Select value={i.state === 'expiring' ? 'done' : i.state} aria-label={`${i.name} result`} onChange={mark} options={[{ value: 'todo', label: 'Not ordered' }, { value: 'waiting', label: 'Ordered' }, { value: 'done', label: 'Clear' }, { value: 'problem', label: 'Did not pass' }]} style={{ width: 124, height: 32, fontSize: 12.5 }} />}
      <Dropdown align="right" width={216} trigger={<Btn size="sm" kind="plain" icon="more" aria-label={`More for ${i.name}`} />}>{(close: any) => { const go = (fn: () => void) => () => { close(); fn(); }; return <>
        <MenuItem icon="upload" label={has ? 'Replace file' : check ? 'Attach the report' : 'Upload'} onClick={go(upload)} />
        {i.consent && <MenuItem icon="sign" label="Send its consent form" onClick={go(onSign)} />}
        {i.doc && i.group !== 'sign' && <MenuItem icon="calendar" label={i.exp ? 'Change expiry date' : 'Set expiry date'} onClick={go(() => setDate(true))} />}
        {open ? <MenuItem icon="check" label={check ? 'Mark clear' : i.group === 'sign' ? 'Signed on paper' : 'Mark done'} onClick={go(() => mark('done'))} /> : <MenuItem icon="repeat" label="Reopen" onClick={go(() => mark('todo'))} />}
        {i.doc && <MenuItem icon="flag" label={i.required ? 'Make optional' : 'Make required'} onClick={go(() => { i.doc.required = !i.doc.required; if (i.step) i.step.required = i.doc.required; svc.touch(); })} />}
        {i.doc && <MenuItem icon="trash" danger label="Remove from file" onClick={go(() => { const snap = JSON.parse(JSON.stringify(svc.driver(d.id))); d.documents = d.documents.filter((x: any) => x.key !== i.doc.key); if (i.step) d.steps = d.steps.filter((x: any) => x.id !== i.step.id); svc.log(d.id, 'document', `${i.name} removed from the file`); showUndo(`${i.name} removed`, () => svc.replace(snap)); })} />}
      </>; }}</Dropdown>
    </div>
  </div>;
}

/* ───────── details ───────── */
function DetailsTab({ d, items, pipe, toast }: { d: any; items: FileItem[]; pipe: any; toast: Toast }) {
  const save = (patch: any) => svc.update(d.id, patch); const app = (key: string, label: string, type?: any): Editable => ({ key, label, type, get: (r) => String(r.application?.[key] || ''), set: (v) => (r: any) => ({ application: { ...r.application, [key]: v } }) });
  const pick = (key: string, label: string, options: string[]): Editable => ({ ...plain(key, label, 'select'), options: options.map((o) => ({ value: o, label: o })) });
  const num = (key: string, label: string): Editable => ({ key, label, type: 'number', get: (r) => String(r.mvr?.[key] ?? ''), set: (v) => (r: any) => ({ mvr: { ...r.mvr, [key]: Math.max(0, +v || 0) } }) });
  const custom = (pipeCfg(pipe).custom || []).map(customEditable);
  const carriers = [...new Set([COMPANY, ...svc.carriers().map((c: any) => c.name), d.carrier].filter(Boolean))] as string[];
  const blocks: [string, Editable[]][] = [
    ['Contact', [{ ...plain('name', 'Name'), set: (v) => (v ? { name: v } : {}) }, plain('phone', 'Phone', 'tel'), plain('email', 'Email', 'email'), plain('address', 'Home address'), app('emergencyContact', 'Emergency contact')]],
    ['License', [plain('cdlNumber', 'CDL number'), plain('cdlState', 'CDL state'), pick('cdlClass', 'CDL class', ['A', 'B', 'C']), { key: 'endorsements', label: 'Endorsements', get: (r) => (r.endorsements || []).join(', '), set: (v) => ({ endorsements: v.toUpperCase().split(/[\s,]+/).filter(Boolean) }) }, plain('experienceYears', 'Experience, years', 'number')]],
    ['Job', [pick('carrier', 'Carrier', carriers), pick('position', 'Position', ['Company Driver', 'Owner Operator']), app('payRate', 'Pay rate'), app('startDate', 'Start date', 'date'), plain('lane', 'Lane'), { key: 'owner', label: 'Responsible', type: 'select', options: RECRUITERS.map((u) => ({ value: u.id, label: u.name })), get: (x) => ownerOf(pipe, x), set: (v) => ({ owner: v }) }]],
    ['Driving record', [num('violations', 'Moving violations'), num('accidents', 'Accidents'), num('dui', 'DUI')]], ...(custom.length ? [['Your fields', custom] as [string, Editable[]]] : []),
  ];
  const pol = svc.carrierByName(d.carrier)?.policy; const rules = policyCheck(d, items, pol); const trucks = svc.trucksForCarrier(d.carrier).filter((t: any) => t.status === 'Available' || t.id === d.assignedTruckId);
  return <div data-testid="driver-details" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 290px), 1fr))', gap: 14, alignItems: 'start' }}>
    {blocks.map(([title, rows]) => <Card key={title} style={{ padding: '14px 16px' }}><h2 style={{ margin: '0 0 6px', fontSize: 14, fontWeight: 700 }}>{title}</h2>{rows.map((f) => <EditRow key={f.key} f={f} r={d} onSave={(p) => (p.owner ? S.assign(pipe, d.id, p.owner) : save(p))} />)}</Card>)}
    <Card style={{ padding: '14px 16px' }}><h2 style={{ margin: '0 0 8px', fontSize: 14, fontWeight: 700 }}>Truck</h2>
      <Select aria-label="Truck" value={d.assignedTruckId || ''} onChange={(v: string) => { if (v) { svc.assignTruck(d.id, v); svc.update(d.id, { truckNo: svc.trucksForCarrier(d.carrier).find((t: any) => t.id === v)?.unit || '' }); toast('Truck assigned', 'success'); } else unassignTruck(d.id); }} options={[{ value: '', label: 'No truck' }, ...trucks.map((t: any) => ({ value: t.id, label: `Unit ${t.unit}` }))]} />
      {!trucks.length && <div style={{ fontSize: 12.5, color: T.faint, marginTop: 8 }}>{d.truckNo ? `Unit ${d.truckNo}. ` : ''}No free trucks for this carrier.</div>}</Card>
    {rules.length > 0 && <Card style={{ padding: '14px 16px' }}><h2 style={{ margin: '0 0 2px', fontSize: 14, fontWeight: 700 }}>Hiring rules</h2><div style={{ fontSize: 12.5, color: T.faint, marginBottom: 8 }}>{d.carrier}</div>{rules.map((r) => <div key={r.label} style={{ display: 'flex', gap: 10, padding: '6px 0', fontSize: 13, alignItems: 'baseline' }}><span style={{ flex: 1, color: T.muted }}>{r.label}</span><span style={{ textAlign: 'right', fontWeight: 600, color: r.ok === false ? '#C62820' : r.ok ? '#248A3D' : T.faint }}>{r.value}{r.ok === false ? ', over the rule' : ''}</span></div>)}</Card>}
  </div>;
}

/* ───────── timeline ───────── */
type Mode = 'note' | 'text' | 'email' | 'plan';
const ICON: Record<string, string> = { lifecycle: 'repeat', assignment: 'users', stage: 'arrowRight', step: 'checkCircle', document: 'fileText', request: 'mail', truck: 'truck', compliance: 'shield', archive: 'archive', call: 'phone', text: 'message', sms: 'message', email: 'mail', note: 'pencil', task: 'listChecks', docusign: 'sign', voicemail: 'phone' };
function Timeline({ d, toast, stage }: { d: any; toast: Toast; stage: string }) {
  const [mode, setMode] = React.useState<Mode>('note'); const [body, setBody] = React.useState(''); const [subject, setSubject] = React.useState(''); const soon = () => { const x = new Date(Date.now() + 864e5); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; }; const [due, setDue] = React.useState(soon);
  const [only, setOnly] = React.useState<'all' | 'talk' | 'note'>('all'); const [limit, setLimit] = React.useState(25); const pipe = pipeOfDriver(d);
  React.useEffect(() => { setBody(''); setSubject(''); setMode('note'); setLimit(25); }, [d.id]);
  const next = nextStepOf(pipe, d); const say = (r: { ok: boolean; message: string }) => { toast(r.message, r.ok ? 'success' : 'warning'); if (r.ok) { setBody(''); setSubject(''); } };
  const send = () => { if (!body.trim()) return; if (mode === 'note') say(S.addNote(pipe, d.id, body)); else if (mode === 'text') say(sendText(d.id, body)); else if (mode === 'email') say(sendEmail(d.id, subject, body)); else say(S.planNext(pipe, d.id, body.trim(), new Date(`${due}T09:00:00`))); };
  // sent and received messages come from the inbox; the log keeps the rest
  const msgs = comms.messagesFor(d.id).filter((m: any) => m.channel !== 'internal_note'); const bodies = new Set(msgs.map((m: any) => m.body));
  const rows = [...msgs.map((m: any) => ({ id: m.id, at: m.time, type: m.channel, title: m.subject || (m.direction === 'inbound' ? d.name : m.recruiter), detail: m.body, talk: true, inbound: m.direction === 'inbound', status: m.status, error: m.error, user: '' })),
    ...(d.activities || []).filter((a: any) => !((a.type === 'text' || a.type === 'email') && bodies.has(a.detail))).map((a: any) => ({ ...a, talk: ['text', 'email', 'call'].includes(a.type) }))].sort((a, b) => +new Date(b.at) - +new Date(a.at)).filter((r) => only === 'all' || (only === 'talk' ? r.talk : r.type === 'note'));
  const off = mode === 'text' ? (!d.phone ? 'Add a phone number first.' : !canText() ? 'Texting isn’t connected on the server yet.' : '') : mode === 'email' ? (!d.email ? 'Add an email address first.' : !canEmail() ? 'Email isn’t connected on the server yet.' : '') : '';
  return <div data-testid="timeline" style={{ background: '#fff', border: `1px solid ${T.border}`, borderRadius: 14 }}>
    <div style={{ padding: 14, borderBottom: `1px solid ${T.hair}` }}>
      <div role="tablist" aria-label="Write" style={{ display: 'flex', gap: 2, marginBottom: 10 }}>{([['note', 'Note'], ['text', 'Text'], ['email', 'Email'], ['plan', 'Plan']] as [Mode, string][]).map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={mode === k} onClick={() => { setMode(k); if (k === 'plan' && !body) setBody(suggestedNextStep(stage)); }} style={{ border: 0, borderRadius: 8, padding: '7px 12px', fontSize: 13, fontWeight: 600, background: mode === k ? '#EDEFF3' : 'none', color: mode === k ? T.text : T.muted, cursor: 'pointer', fontFamily: 'inherit' }}>{l}</button>)}</div>
      {mode === 'email' && <Input value={subject} onChange={(e: any) => setSubject(e.target.value)} placeholder="Subject" aria-label="Subject" style={{ marginBottom: 8 }} />}
      <Textarea rows={mode === 'plan' ? 1 : 3} value={body} onChange={(e: any) => setBody(e.target.value)} onKeyDown={(e: any) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) send(); }} aria-label={{ note: 'Note', text: 'Text message', email: 'Email', plan: 'What to do' }[mode]} placeholder={{ note: 'Write a note for the team', text: `Text ${d.name.split(' ')[0]}`, email: `Email ${d.name.split(' ')[0]}`, plan: 'What to do' }[mode]} style={{ minHeight: mode === 'plan' ? 40 : 76 }} />
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 8 }}>{mode === 'plan' && <input type="date" aria-label="Date" value={due} onChange={(e) => setDue(e.target.value)} style={{ ...inputStyle, height: 34, width: 150 }} />}<span style={{ flex: 1, fontSize: 12.5, color: '#A05A00' }}>{off}</span><Btn kind="primary" size="sm" disabled={!body.trim() || !!off} onClick={send}>{{ note: 'Save note', text: 'Send text', email: 'Send email', plan: 'Plan it' }[mode]}</Btn></div>
    </div>
    {next && <div style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '12px 14px', borderBottom: `1px solid ${T.hair}` }}><Icon name="calendar" size={16} style={{ color: '#007AFF' }} /><div style={{ flex: 1, minWidth: 0 }}><div style={{ fontSize: 13.5, fontWeight: 600 }}>{next.title}</div>{next.due && <div style={{ fontSize: 12.5, color: +new Date(next.due) < new Date().setHours(0, 0, 0, 0) ? '#C62820' : T.muted }}>{fmtDay(next.due)}</div>}</div><Btn size="sm" onClick={() => say(S.completeNextStep(pipe, d.id))}>Done</Btn></div>}
    <div style={{ padding: '10px 14px 4px', display: 'flex', gap: 14 }}>{([['all', 'Everything'], ['talk', 'Calls and messages'], ['note', 'Notes']] as const).map(([k, l]) => <button key={k} type="button" aria-pressed={only === k} onClick={() => setOnly(k)} style={{ border: 0, background: 'none', padding: '4px 0', fontSize: 12.5, fontWeight: 600, color: only === k ? '#007AFF' : T.faint, cursor: 'pointer', fontFamily: 'inherit' }}>{l}</button>)}</div>
    <div style={{ padding: '0 14px 14px' }}>{!rows.length && <p style={{ margin: '14px 0', fontSize: 13, color: T.faint }}>Nothing here yet.</p>}
      {rows.slice(0, limit).map((r: any) => <div key={r.id} style={{ display: 'flex', gap: 10, padding: '10px 0', borderTop: `1px solid ${T.hair}` }}><Icon name={ICON[r.type] || 'circle'} size={15} style={{ color: r.inbound ? '#007AFF' : T.faint, marginTop: 2, flex: 'none' }} />
        <div style={{ flex: 1, minWidth: 0 }}><div style={{ fontSize: 13, fontWeight: r.type === 'note' ? 500 : 600, overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' }}>{r.type === 'note' ? r.detail || r.title : r.title}</div>{r.detail && r.type !== 'note' && <div style={{ fontSize: 13, color: T.muted, marginTop: 2, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', lineHeight: 1.45 }}>{r.detail}</div>}
          <div style={{ fontSize: 12, color: r.status === 'failed' ? '#C62820' : T.faint, marginTop: 3 }}>{r.status === 'failed' ? `Not sent${r.error ? `: ${r.error}` : ''}. ` : r.status === 'sending' ? 'Sending. ' : ''}{r.user ? `${r.user}, ` : ''}<TimeAgo iso={r.at} /></div></div></div>)}
      {rows.length > limit && <LinkBtn onClick={() => setLimit(limit + 40)}>Show older</LinkBtn>}</div>
  </div>;
}

/* ───────── ask / sign ───────── */
function AskModal({ d, items, start, onClose, toast }: { d: any; items: FileItem[]; start: string[]; onClose: () => void; toast: Toast }) {
  const list = items.filter((i) => i.group === 'driver'); const [on, setOn] = React.useState(start); const [how, setHow] = React.useState<'text' | 'email'>(d.phone && canText() ? 'text' : d.email && canEmail() ? 'email' : 'text');
  const [own, setOwn] = React.useState<string | null>(null); const body = own ?? requestText(d, on.length ? on : ['…']);
  return <Modal title={`Ask ${d.name.split(' ')[0]} for documents`} onClose={onClose} width={520} footer={<><Btn onClick={onClose}>Cancel</Btn><Btn kind="primary" icon="send" disabled={!on.length} data-testid="ask-send" onClick={() => { const r = requestItems(d.id, on, how, body); toast(r.message, r.ok ? 'success' : 'error'); if (r.ok) onClose(); }}>{how === 'text' ? 'Send text' : 'Send email'}</Btn></>}>
    <Picks options={list.map((i) => ({ key: i.name, label: i.name, note: i.state === 'done' ? 'On file' : i.note }))} on={on} set={setOn} />
    <div style={{ display: 'flex', gap: 8, alignItems: 'center', margin: '14px 0 8px' }}><Select value={how} aria-label="Send by" onChange={setHow} options={[{ value: 'text', label: `Text ${d.phone || '(no number)'}` }, { value: 'email', label: `Email ${d.email || '(no address)'}` }]} /></div>
    <Textarea rows={4} aria-label="Message" value={body} onChange={(e: any) => setOwn(e.target.value)} />
  </Modal>;
}
function SignModal({ d, items, start, first, onClose, toast }: { d: any; items: FileItem[]; start: string[]; first: string; onClose: () => void; toast: Toast }) {
  const [on, setOn] = React.useState(start); const owner = /owner/i.test(d.position || ''); const psp = on.includes('psp_consent');
  const keys = FORMS.filter((k) => (k === 'company_driver_agreement' ? !owner : k === 'owner_operator_agreement' ? owner : true)); const state = (k: string) => items.find((i) => i.catalog === k);
  return <Modal title={`Send papers to ${first}`} subtitle="Driver and company details fill in by themselves. You check everything before it goes out." onClose={onClose} width={520} footer={<><Btn onClick={() => { appNav().go('docusign'); requestIntent('sendEnvelope'); }}>Use my own document</Btn><span style={{ flex: 1 }} /><Btn kind="primary" disabled={!on.length} data-testid="sign-prepare" onClick={() => { const r = prepareSigning(d.id, on); if (!r.ok) toast(r.message, 'error'); }}>Check and send</Btn></>}>
    <Picks options={keys.map((k) => ({ key: k, label: CATALOG[k].name, note: { done: 'Signed', expiring: 'Signed', waiting: 'Already out', problem: '', todo: '' }[state(k)?.state || 'todo'] }))} on={on} set={setOn} />
    {psp && on.length > 1 && <p style={{ margin: '12px 0 0', fontSize: 13, color: '#A05A00', lineHeight: 1.5 }}>FMCSA wants the PSP form sent by itself. It goes first; send the others right after.</p>}
  </Modal>;
}
function Picks({ options, on, set }: { options: { key: string; label: string; note?: string }[]; on: string[]; set: (v: string[]) => void }) {
  return <div style={{ border: `1px solid ${T.border}`, borderRadius: 11, maxHeight: 280, overflowY: 'auto' }}>{options.map((o, n) => <label key={o.key} style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '10px 12px', borderTop: n ? `1px solid ${T.hair}` : 0, cursor: 'pointer', fontSize: 13.5 }}><input type="checkbox" checked={on.includes(o.key)} onChange={() => set(on.includes(o.key) ? on.filter((x) => x !== o.key) : [...on, o.key])} style={{ width: 17, height: 17, accentColor: '#007AFF' }} /><span style={{ flex: 1 }}>{o.label}</span><span style={{ fontSize: 12.5, color: T.faint }}>{o.note}</span></label>)}</div>;
}
const LinkBtn = ({ children, onClick }: any) => <button type="button" onClick={onClick} style={{ border: 0, background: 'none', padding: '4px 0', color: '#0066CC', fontSize: 12.5, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}>{children}</button>;

/** Paste a photo or PDF anywhere on the page to file it on the driver. */
function usePasteToUpload(driverId: string, toast: Toast) {
  React.useEffect(() => {
    const onPaste = async (e: ClipboardEvent) => {
      if (isTypingTarget(e.target)) return;
      const files = Array.from(e.clipboardData?.files || []).filter((f) => /^image\//.test(f.type) || f.type === 'application/pdf'); if (!files.length) return;
      e.preventDefault();
      for (const raw of files) {
        const ext = raw.type === 'application/pdf' ? 'pdf' : (raw.type.split('/')[1] || 'png').replace('jpeg', 'jpg'); const stamp = new Date().toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).replace(/[/:]/g, '.');
        const file = !raw.name || /^image\.(png|jpe?g|gif|webp)$/i.test(raw.name) ? new File([raw], `Pasted ${ext === 'pdf' ? 'PDF' : 'image'} ${stamp}.${ext}`, { type: raw.type }) : raw;
        try { const before = JSON.parse(JSON.stringify(svc.driver(driverId))); const rec = await saveFile(file); svc.addDocument(driverId, rec.name.replace(/\.[a-z0-9]+$/i, ''), 'collected', rec.id, rec.name); showUndo(`${rec.name} added`, () => { svc.replace(before); removeFile(rec.id); }); }
        catch { toast('Could not read the pasted file', 'error'); }
      }
    };
    document.addEventListener('paste', onPaste); return () => document.removeEventListener('paste', onPaste);
  }, [driverId]); // eslint-disable-line react-hooks/exhaustive-deps
}
