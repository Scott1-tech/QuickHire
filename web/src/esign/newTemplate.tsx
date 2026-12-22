/* Making a template with as little typing as possible: upload a contract and
   check the fields that were found, write one with data tags, or start from a
   document or template you already have. */
import React from 'react';
import { T } from '../tasks/lib';
import { EDoc, FIELD_DEFS, Field, FieldType, Person, Template, allMergeFields, canHaveFields, fillMerge, mergeLabel, uid } from './model';
import { Found, PartyKey, mergeProps } from './autofields';
import { BLANK_CONTRACT, EDITABLE, catalogText, cleanPdf, detectFields, partyLabel, unknownTags, writeContract } from './contract';
import { CATALOG, CATALOG_KEYS, catalogFields } from './catalog';
import { OFFICIAL } from './official';
import { PageImage } from './pages';
import { PdfError } from './pdf';
import { listPeople } from './integrations';
import { svc, store } from './store';
import { Btn, Dropdown, Icon, IconButton, Input, Label, MenuItem, Modal, Select, Textarea, hexA, useWidth, Field as FormField } from './ui';

type Toast = (t: string, k?: string, a?: any) => void;
export interface FoundDoc { doc: EDoc; found: Found[] }
const COLOR: Record<PartyKey, string> = { driver: '#007AFF', carrier: '#FF9500' };

/** Turn what was found into fields for the given signers. */
export function fieldsFrom(items: FoundDoc[], who: Record<PartyKey, string>): Field[] {
  return items.flatMap(({ doc, found }) => found.map((f) => ({ ...f.field, id: uid('f'), docId: doc.id, recipientId: who[f.party] })));
}
/** Read an uploaded PDF for fields; a file we can't read into simply has none. */
export async function scan(doc: EDoc): Promise<FoundDoc> { try { return { doc, found: await detectFields(doc) }; } catch (e) { console.warn('[esign] field detection failed', e); return { doc, found: [] }; } }
export async function finish(items: FoundDoc[]): Promise<FoundDoc[]> { return Promise.all(items.map(async (i) => ({ ...i, doc: { ...i.doc, ...(await cleanPdf(i.doc, i.found)) } }))); }

const role = (name: string, key: PartyKey, order: number) => ({ id: uid('role'), roleName: name, name: key === 'carrier' ? store.settings.sender.name : '', email: key === 'carrier' ? store.settings.sender.email : '', action: 'sign' as const, order, color: COLOR[key] });
function makeTemplate(name: string, items: FoundDoc[]): Template {
  const driver = role('Driver', 'driver', 1), carrier = items.some((i) => i.found.some((f) => f.party === 'carrier')) ? role('Carrier Representative', 'carrier', 2) : null;
  return svc.createTemplate({ name, documents: items.map((i) => i.doc), roles: carrier ? [driver, carrier] : [driver], fields: fieldsFrom(items, { driver: driver.id, carrier: (carrier || driver).id }), subject: `Please sign: ${name}` });
}

/* ───────────────────────── start ───────────────────────── */
export function NewTemplateModal({ onClose, onCreated, toast }: { onClose: () => void; onCreated: (id: string, prepare: boolean) => void; toast: Toast }) {
  const [step, setStep] = React.useState<'start' | 'library' | 'copy' | 'write'>('start');
  const [busy, setBusy] = React.useState('');
  const [over, setOver] = React.useState(false);
  const [review, setReview] = React.useState<FoundDoc[] | null>(null);
  const [start, setStart] = React.useState(BLANK_CONTRACT);
  const [q, setQ] = React.useState('');
  const input = React.useRef<HTMLInputElement>(null);
  const upload = async (files: FileList | File[]) => {
    const items: FoundDoc[] = [];
    for (const f of [...files]) {
      setBusy(`Reading ${f.name}…`);
      try { items.push(await scan(await svc.importPdf(f))); } catch (e: any) { toast(e instanceof PdfError ? e.message : `${f.name} could not be added`, 'error'); }
    }
    setBusy('');
    if (!items.length) return;
    if (items.some((i) => i.found.length)) setReview(items);
    else { const t = makeTemplate(items[0].doc.name, items); toast('No blanks found to fill in. Place the fields yourself.', 'info'); onCreated(t.id, true); }
  };
  if (review) return <ReviewFields items={review} title={review[0].doc.name} confirm="Create template" toast={toast} onClose={() => setReview(null)} onDone={(items) => { const t = makeTemplate(items[0].doc.name, items); toast('Template created', 'success'); onCreated(t.id, true); }} />;
  if (step === 'write') return <WriterModal text={start} name={/^# (.+)/m.exec(start)?.[1] === 'Contract title' ? '' : /^# (.+)/m.exec(start)?.[1] || ''} onClose={() => setStep('start')} confirm="Create template" onDone={(r) => { const t = makeTemplate(r.doc.name, [r]); toast('Template created', 'success'); onCreated(t.id, true); }} />;

  const option = (icon: string, title: string, body: string, run: () => void, id: string) => <button key={id} type="button" onClick={run} data-testid={`new-${id}`} style={{ display: 'flex', gap: 12, alignItems: 'flex-start', textAlign: 'left', padding: 14, border: `1px solid ${T.border}`, borderRadius: 12, background: '#fff', cursor: 'pointer', fontFamily: 'inherit' }}>
    <span style={{ width: 34, height: 34, flex: 'none', borderRadius: 9, background: 'rgba(0,122,255,0.1)', color: '#007AFF', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Icon name={icon} size={16} /></span>
    <span><span style={{ display: 'block', fontSize: 13.5, fontWeight: 650, color: T.text }}>{title}</span><span style={{ display: 'block', fontSize: 12, color: T.muted, lineHeight: 1.45, marginTop: 2 }}>{body}</span></span>
  </button>;
  const match = (s: string) => !q || s.toLowerCase().includes(q.toLowerCase());
  const list = step === 'library' ? CATALOG_KEYS.filter((k) => match(CATALOG[k].name)).map((k) => <div key={k} style={{ display: 'flex', alignItems: 'center' }}>
    <div style={{ flex: 1 }}><MenuItem icon="fileText" label={CATALOG[k].name} hint={OFFICIAL[k] ? `Official form, ${OFFICIAL[k].revision}` : CATALOG[k].category} onClick={() => fromLibrary(k)} /></div>
    {EDITABLE.includes(k) && <Btn size="sm" onClick={() => { setStart(catalogText(k)); setStep('write'); }}>Edit the words</Btn>}
  </div>) : store.templates.filter((t) => t.status !== 'archived' && match(t.name)).map((t) => <MenuItem key={t.id} icon="copy" label={t.name} hint={`${t.documents.length} document${t.documents.length === 1 ? '' : 's'}, ${t.fields.length} fields`} onClick={() => { const c = svc.duplicateTemplate(t.id); if (c) onCreated(c.id, false); }} />);
  function fromLibrary(key: string) {
    const d = svc.catalogDoc(key); const r1 = role('Driver', 'driver', 1), r2 = CATALOG[key].signers.length > 1 && !OFFICIAL[key] ? role('Carrier Representative', 'carrier', 2) : null;
    const t = svc.createTemplate({ name: d.name, documents: [d], roles: r2 ? [r1, r2] : [r1], fields: catalogFields(key, d.id, r2 ? [r1.id, r2.id] : [r1.id]), subject: `Please sign: ${d.name}` }); onCreated(t.id, false);
  }
  return <Modal title={step === 'library' ? 'Start from a library document' : step === 'copy' ? 'Copy a template' : 'New template'} subtitle={step === 'start' ? 'Set it up once. Driver and company details then fill in by themselves every time.' : undefined} onClose={onClose} width={640}
    footer={<>{step !== 'start' && <Btn kind="plain" onClick={() => { setQ(''); setStep('start'); }}>Back</Btn>}<span style={{ flex: 1 }} /><Btn onClick={onClose}>Cancel</Btn></>}>
    {step === 'start' ? <>
      <input ref={input} type="file" accept="application/pdf,.pdf" multiple hidden data-testid="new-template-file" onChange={(e) => { const f = [...(e.target.files || [])]; e.target.value = ''; if (f.length) void upload(f); }} />
      <button type="button" disabled={!!busy} onClick={() => input.current?.click()} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); if (e.dataTransfer.files.length) void upload(e.dataTransfer.files); }} data-testid="new-upload"
        style={{ width: '100%', padding: '26px 16px', border: `1.5px dashed ${over ? '#007AFF' : 'rgba(0,0,0,0.18)'}`, background: over ? 'rgba(0,122,255,0.06)' : '#FAFAFB', borderRadius: 14, cursor: 'pointer', fontFamily: 'inherit', textAlign: 'center', marginBottom: 12 }}>
        <span style={{ color: '#007AFF' }}><Icon name={busy ? 'refresh' : 'upload'} size={22} /></span>
        <span style={{ display: 'block', fontSize: 14.5, fontWeight: 700, color: T.text, marginTop: 6 }}>{busy || 'Upload your contract (PDF)'}</span>
        <span style={{ display: 'block', fontSize: 12.5, color: T.muted, marginTop: 3 }}>The blanks, checkboxes and signature lines are found for you. Fillable PDFs keep their fields.</span>
      </button>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 10 }}>
        {option('pencil', 'Write a contract', 'Type or paste the text and insert driver data where it belongs.', () => { setStart(BLANK_CONTRACT); setStep('write'); }, 'write')}
        {option('fileText', 'Library document', 'Agreements and official forms with fields already placed.', () => setStep('library'), 'library')}
        {option('copy', 'Copy a template', 'Change a copy and keep the original.', () => setStep('copy'), 'copy')}
        {option('plus', 'Blank template', 'Add documents, roles and fields yourself.', () => onCreated(svc.createTemplate({ name: 'Untitled template' }).id, false), 'blank')}
      </div>
    </> : <><Input value={q} onChange={(e: any) => setQ(e.target.value)} placeholder="Search" aria-label="Search" autoFocus style={{ marginBottom: 10 }} /><div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>{list}</div></>}
  </Modal>;
}

/* ───────────────────────── write ───────────────────────── */
const SIGNING: [string, string][] = [['Signature block: driver', '\n{{signature block:driver}}\n'], ['Signature block: carrier', '\n{{signature block:carrier}}\n'], ['Driver signature', '{{signature}}'], ['Driver initials', '{{initials}}'], ['Date signed', '{{date}}']];
const ASK: [string, string][] = [['Text answer', '{{text:Question}}'], ['Number', '{{number:Amount}}'], ['Date', '{{askdate:Date}}'], ['Checkbox', '{{checkbox:I agree}} '], ['Choice list', '{{choose:Question|First|Second}}'], ['File upload', '{{attachment:Document}}']];
export function WriterModal({ text: initial, name: n0, confirm, onClose, onDone }: { text: string; name: string; confirm: string; onClose: () => void; onDone: (r: FoundDoc) => void }) {
  const [text, setText] = React.useState(initial); const [name, setName] = React.useState(n0); const [busy, setBusy] = React.useState(false); const [err, setErr] = React.useState('');
  const box = React.useRef<HTMLDivElement>(null);
  const insert = (tag: string) => { const a = box.current?.querySelector('textarea'); if (!a) return; const s = a.selectionStart, e = a.selectionEnd; setText(text.slice(0, s) + tag + text.slice(e)); requestAnimationFrame(() => { a.focus(); a.selectionStart = a.selectionEnd = s + tag.length; }); };
  const bad = unknownTags(text); const unsigned = !/\{\{\s*sign/i.test(text);
  const title = name.trim() || (/^# (.+)/m.exec(text)?.[1] || '').trim();
  const save = async () => { if (busy) return; setBusy(true); setErr(''); try { onDone(await writeContract(title || 'Contract', text)); } catch (e: any) { setErr(e?.message || 'The document could not be created.'); setBusy(false); } };
  const menu = (label: string, icon: string, items: [string, string][]) => <Dropdown width={250} trigger={<Btn size="sm" icon={icon}>{label}<Icon name="chevronDown" size={13} /></Btn>}>{(close: any) => <div style={{ maxHeight: 320, overflowY: 'auto' }}>{items.map(([l, t]) => <MenuItem key={l} label={l} onClick={() => { close(); insert(t); }} />)}</div>}</Dropdown>;
  return <Modal title="Write a contract" subtitle="Anything in {{double braces}} becomes a field in the finished document." onClose={onClose} width={860}
    footer={<><span role="status" style={{ flex: 1, fontSize: 12.5, color: '#A05A00' }}>{err || (bad.length ? `Not recognized: ${bad.slice(0, 3).join(', ')}` : unsigned ? 'There is no place to sign yet. Insert a signature block.' : '')}</span><Btn onClick={onClose}>Cancel</Btn><Btn kind="primary" disabled={busy || !text.trim() || !!bad.length} onClick={save} data-testid="write-save">{busy ? 'Creating…' : confirm}</Btn></>}>
    <FormField label="Name"><Input value={name} onChange={(e: any) => setName(e.target.value)} placeholder={title && title !== 'Contract title' ? title : 'Driver agreement 2027'} aria-label="Contract name" data-testid="write-name" /></FormField>
    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
      {menu('Driver and company data', 'zap', allMergeFields().map((m) => [m.label, `{{${m.key}}}`]))}{menu('Signing', 'sign', SIGNING)}{menu('Ask the driver', 'message', ASK)}
    </div>
    <div ref={box}><Textarea rows={18} value={text} onChange={(e: any) => setText(e.target.value)} aria-label="Contract text" data-testid="write-text" spellCheck style={{ fontSize: 13.5, lineHeight: 1.6, minHeight: 320 }} /></div>
    <div style={{ fontSize: 12, color: T.faint, marginTop: 8 }}># Title · ## Section · - List item · --- New page. Have a lawyer check new wording before you send it.</div>
  </Modal>;
}

/* ───────────────────────── check what was found ───────────────────────── */
const TYPES: FieldType[] = ['signature', 'initial', 'dateSigned', 'fullName', 'title', 'company', 'text', 'number', 'date', 'checkbox', 'radio', 'dropdown', 'attachment'];
export function ReviewFields({ items: given, title, confirm, onClose, onDone, toast, skip }: { items: FoundDoc[]; title: string; confirm: string; onClose: () => void; onDone: (items: FoundDoc[]) => void; toast: Toast; skip?: () => void }) {
  type Row = { id: string; doc: number; f: Found; on: boolean };
  const [rows, setRows] = React.useState<Row[]>(() => given.flatMap((g, doc) => g.found.map((f, i) => ({ id: `${doc}-${i}`, doc, f, on: true }))));
  const [active, setActive] = React.useState(''); const [who, setWho] = React.useState(''); const [busy, setBusy] = React.useState(false);
  const width = useWidth(); const wide = width >= 900; const pane = React.useRef<HTMLDivElement>(null); const list = React.useRef<HTMLDivElement>(null);
  const [scale, setScale] = React.useState(1);
  React.useEffect(() => { const el = pane.current; if (!el) return; const fit = () => setScale(Math.min(1.1, (el.clientWidth - 32) / 680)); fit(); const ro = new ResizeObserver(fit); ro.observe(el); return () => ro.disconnect(); }, [wide]);
  const people = React.useMemo(() => listPeople(), []);
  const person: Person | null = people.find((p) => p.id === who) || null;
  const data = person ? svc.mergeFor(person) as Record<string, string> : null;
  const edit = (id: string, fn: (f: Found) => Found) => setRows((rs) => rs.map((r) => (r.id === id ? { ...r, f: { ...fn(r.f), sure: true } } : r)));
  const pick = (id: string, from: 'page' | 'list') => { setActive(id); const root = from === 'page' ? list.current : pane.current; root?.querySelector(`[data-found="${id}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); };
  const choose = (id: string, v: string) => edit(id, (f) => {
    const { mergeKey: _m, askIfMissing: _a, readOnly: _r, ...rest } = f.field; void _m; void _a; void _r;
    if (v.startsWith('m:')) return { ...f, field: { ...rest, type: 'text', value: '', ...mergeProps(v.slice(2)) } };
    const type = v.slice(2) as FieldType;
    return { ...f, field: { ...rest, type, required: type !== 'checkbox' && type !== 'attachment', value: '', options: type === 'dropdown' ? rest.options || ['Yes', 'No'] : undefined, validation: type === rest.type ? rest.validation : undefined, ...(type === 'radio' ? { group: rest.group || rest.label || 'Choice', optionValue: rest.optionValue || 'Yes' } : { group: undefined, optionValue: undefined }) } };
  });
  const on = rows.filter((r) => r.on); const auto = on.filter((r) => r.f.field.mergeKey || FIELD_DEFS[r.f.field.type].kind === 'auto').length;
  const lacks = data ? [...new Set(on.filter((r) => r.f.field.mergeKey && !data[r.f.field.mergeKey]).map((r) => r.f.field.mergeKey!))] : [];
  const asked = lacks.filter((k) => mergeProps(k).askIfMissing), yours = lacks.filter((k) => !mergeProps(k).askIfMissing);
  const done = async () => { if (busy) return; setBusy(true); try { onDone(await finish(given.map((g, i) => ({ doc: g.doc, found: on.filter((r) => r.doc === i).map((r) => r.f) })))); } catch { toast('The document could not be prepared. Try again.', 'error'); setBusy(false); } };
  const options = [...TYPES.map((t) => ({ value: `t:${t}`, label: FIELD_DEFS[t].label })), { value: '-', label: '── Fills in by itself ──', disabled: true }, ...allMergeFields().map((m) => ({ value: `m:${m.key}`, label: m.label }))];
  const small = { height: 30, fontSize: 12.5, borderRadius: 8 };
  const rowOf = (r: Row) => { const f = r.f.field; const hot = active === r.id; return <div key={r.id} data-found={r.id} data-testid="found-row" onClick={() => pick(r.id, 'list')} style={{ padding: '10px 12px', borderTop: `1px solid ${T.hair}`, background: hot ? 'rgba(0,122,255,0.05)' : undefined, opacity: r.on ? 1 : 0.5 }}>
    <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
      <input type="checkbox" checked={r.on} aria-label={`Use ${f.label}`} onChange={(e) => setRows((rs) => rs.map((x) => (x.id === r.id ? { ...x, on: e.target.checked } : x)))} style={{ width: 16, height: 16, accentColor: '#007AFF', flex: 'none' }} />
      <input value={f.label} aria-label="Field label" onChange={(e) => edit(r.id, (x) => ({ ...x, field: { ...x.field, label: e.target.value } }))} style={{ flex: 1, minWidth: 0, border: 'none', outline: 'none', background: 'transparent', fontSize: 13, fontWeight: 600, fontFamily: 'inherit', color: T.text }} />
      {!r.f.sure && <span style={{ fontSize: 11, fontWeight: 650, color: '#A05A00' }}>Check</span>}
    </div>
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 128px', gap: 6, marginTop: 6, paddingLeft: 24 }}>
      <Select value={f.mergeKey ? `m:${f.mergeKey}` : `t:${f.type}`} options={options} aria-label={`What goes in ${f.label}`} onChange={(v: string) => choose(r.id, v)} style={small} />
      {f.mergeKey ? <span style={{ fontSize: 12, color: T.faint, alignSelf: 'center' }}>Automatic</span> : <Select value={r.f.party} options={[{ value: 'driver', label: 'Driver' }, { value: 'carrier', label: 'Carrier rep' }]} aria-label={`Who fills in ${f.label}`} onChange={(v: PartyKey) => edit(r.id, (x) => ({ ...x, party: v }))} style={small} />}
    </div>
  </div>; };
  const check = rows.filter((r) => !r.f.sure), sure = rows.filter((r) => r.f.sure);
  return <div role="dialog" aria-modal="true" aria-label="Check the fields" data-testid="review-fields" style={{ position: 'fixed', inset: 0, zIndex: 130, background: '#F5F6F8', display: 'flex', flexDirection: 'column' }}>
    <header style={{ flex: 'none', minHeight: 56, display: 'flex', alignItems: 'center', gap: 10, padding: '8px 14px', background: '#fff', borderBottom: `1px solid ${T.hair}`, flexWrap: 'wrap' }}>
      <IconButton icon="x" title="Close" onClick={onClose} />
      <div style={{ flex: 1, minWidth: 180 }}><div style={{ fontSize: 15, fontWeight: 700, color: T.text }}>{title}</div><div style={{ fontSize: 12, color: T.muted }} data-testid="review-summary">{on.length} field{on.length === 1 ? '' : 's'}, {auto} fill in by themselves</div></div>
      <Select value={who} onChange={setWho} options={[{ value: '', label: 'Try with a driver…' }, ...people.map((p) => ({ value: p.id!, label: p.name }))]} aria-label="Try with a driver" data-testid="review-person" style={{ ...small, height: 36, width: 190 }} />
      {skip && <Btn onClick={skip}>Skip</Btn>}<Btn kind="primary" onClick={done} disabled={busy} data-testid="review-done">{busy ? 'Preparing…' : confirm}</Btn>
    </header>
    <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: wide ? 'row' : 'column' }}>
      <div ref={pane} style={{ flex: 1, minHeight: 0, overflow: 'auto', padding: 16 }}>
        {given.map((g, di) => g.doc.pages.map((p, pi) => <div key={`${di}-${pi}`} style={{ position: 'relative', width: p.w * scale, height: p.h * scale, margin: '0 auto 14px', background: '#fff', boxShadow: '0 1px 4px rgba(0,0,0,0.14)' }}>
          <PageImage doc={g.doc} page={pi} />
          {rows.filter((r) => r.doc === di && r.f.field.page === pi && r.on).map((r) => { const f = r.f.field, c = COLOR[r.f.party]; const value = f.mergeKey ? data?.[f.mergeKey] : ''; return <button key={r.id} type="button" data-found={r.id} onClick={() => pick(r.id, 'page')} title={f.label} style={{ position: 'absolute', left: f.x * scale, top: f.y * scale, width: f.w * scale, height: f.h * scale, padding: '0 3px', border: `${active === r.id ? 2 : 1}px solid ${c}`, background: value ? 'rgba(255,255,255,0.92)' : hexA(c, 0.16), borderRadius: 3, color: value ? '#111' : c, fontSize: Math.min(11, f.h * 0.6) * scale, fontWeight: 600, fontFamily: 'inherit', textAlign: 'left', overflow: 'hidden', whiteSpace: 'nowrap', cursor: 'pointer' }}>{value ? value : f.w > 30 ? (f.mergeKey ? mergeLabel(f.mergeKey) : FIELD_DEFS[f.type].label) : ''}</button>; })}
        </div>))}
      </div>
      <aside ref={list} style={{ width: wide ? 372 : '100%', height: wide ? undefined : '46%', flex: 'none', background: '#fff', borderLeft: wide ? `1px solid ${T.hair}` : 'none', borderTop: wide ? 'none' : `1px solid ${T.hair}`, overflowY: 'auto' }}>
        {data && <div data-testid="review-missing" style={{ padding: 12, fontSize: 12.5, lineHeight: 1.5, color: T.muted }}>{!lacks.length ? `Everything is on file for ${person!.name}.` : <>{asked.length > 0 && <div>{person!.name} will be asked for: {asked.map(mergeLabel).join(', ')}.</div>}{yours.length > 0 && <div style={{ color: '#A05A00' }}>You will need to add before sending: {yours.map(mergeLabel).join(', ')}.</div>}</>}</div>}
        {check.length > 0 && <><Label style={{ margin: '12px 12px 6px' }}>Please check ({check.length})</Label>{check.map(rowOf)}</>}
        {sure.length > 0 && <><Label style={{ margin: '14px 12px 6px' }}>Recognized ({sure.length})</Label>{sure.map(rowOf)}</>}
      </aside>
    </div>
  </div>;
}

/** Fill the data that is already known, and find the signer each side maps to. */
export function placeFound(items: FoundDoc[], parties: { id: string; action: any; order: number }[], data: Record<string, string>, carrierId?: string) {
  const signers = parties.filter((p) => canHaveFields(p as any)).sort((a, b) => a.order - b.order);
  const driver = signers[0]?.id || parties[0]?.id || ''; return fillMerge(fieldsFrom(items, { driver, carrier: carrierId || signers[1]?.id || driver }), data).fields;
}
