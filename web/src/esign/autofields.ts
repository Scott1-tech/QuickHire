/* Finds where a contract needs filling in. Works on plain geometry (text runs,
   drawn lines, existing form widgets) in display units, so it is testable
   without a PDF. Three sources, best first:
     form   the PDF already has fillable fields
     tag    {{driver.name}}-style tags written in the document
     blank  underscores, drawn lines and empty boxes next to a label */
import { Field, FieldType, FIELD_DEFS, MERGE_FIELDS, Validation } from './model';

export interface TextRun { str: string; x: number; y: number; w: number; size: number } // y = baseline
export interface Rule { x: number; y: number; w: number }
export interface Box { x: number; y: number; w: number; h: number }
export interface Widget extends Box { name: string; tip?: string; kind: 'text' | 'signature' | 'checkbox' | 'radio' | 'dropdown'; options?: string[]; optionValue?: string; required?: boolean; value?: string }
export interface PageScan { w: number; h: number; runs: TextRun[]; rules?: Rule[]; boxes?: Box[]; widgets?: Widget[] }
export type PartyKey = 'driver' | 'carrier';
export type Draft = Omit<Field, 'id' | 'docId' | 'recipientId'>;
export interface Found { field: Draft; party: PartyKey; how: 'form' | 'tag' | 'blank'; sure: boolean; cover?: Box }

const CARRIER = /\b(carrier|company|employer|lessor|representative|recruiter|manager|witness|authorized (agent|officer|signer)|on behalf of)\b/i;
const DRIVER = /\b(driver|employee|applicant|contractor|owner[- ]?operator|lessee|candidate|borrower|undersigned)\b/i;
/** Whichever party word comes last in the text wins ("Carrier … Driver signature" is the driver's). */
export function partyOf(s: string): PartyKey | null {
  const last = (re: RegExp) => { let at = -1; for (const m of s.matchAll(new RegExp(re.source, 'gi'))) at = m.index!; return at; };
  const c = last(CARRIER), d = last(DRIVER);
  return c < 0 && d < 0 ? null : c > d ? 'carrier' : 'driver';
}

interface Rule1 { re: RegExp; type: FieldType; merge?: string; validation?: Validation; carrier?: Partial<Rule1> }
const EIN: Validation = { kind: 'regex', pattern: '\\d{2}-?\\d{7}', message: 'Enter a 9-digit EIN, like 12-3456789.' };
const VIN: Validation = { kind: 'regex', pattern: '[A-HJ-NPR-Z0-9]{17}', message: 'Enter the 17-character VIN.' };
const RULES: Rule1[] = [
  { re: /\binitials?\b/, type: 'initial' },
  { re: /\b(print(ed)?|typed?)\b.*\bname\b|\bname\b.*\bprint/, type: 'fullName' },
  { re: /\bsignature\b|\bsign here\b|^signed( by)?$|^by$|\bsign$/, type: 'signature' },
  { re: /\bsocial security\b|\bssn\b/, type: 'text', validation: { kind: 'ssn' } },
  { re: /\bein\b|\bemployer id|\btax id|\btaxpayer id|\bfein\b/, type: 'text', validation: EIN },
  { re: /\bvin\b|vehicle identification/, type: 'text', validation: VIN },
  { re: /\bdot\b\s*(#|no\b|number|$)|\busdot\b/, type: 'text', merge: 'carrier.dot' },
  { re: /\bmc\b\s*(#|no\b|number|$)/, type: 'text', merge: 'carrier.mc' },
  { re: /\b(cdl|license|licence)\b.*\bstate\b|\bstate\b.*\b(issue|issued|license|cdl)\b/, type: 'text', merge: 'driver.cdlState' },
  { re: /\b(cdl|license|licence)\b.*\bclass\b|\bclass of (license|cdl)\b/, type: 'text', merge: 'driver.cdlClass' },
  { re: /\b(expir\w*|exp)\b/, type: 'date' },
  { re: /\b(cdl|license|licence)\b.*(#|\bno\b|\bnumber\b|$)/, type: 'text', merge: 'driver.cdlNumber' },
  { re: /\be-?mail\b/, type: 'text', merge: 'driver.email', carrier: { type: 'text', merge: 'sender.email' } },
  { re: /\bemergency\b|\bnext of kin\b|\bbeneficiary\b|\bspouse\b|\breference\b|\bprevious employer\b|\bbank\b|\brouting\b|\baccount\b/, type: 'text' },
  { re: /\b(phone|telephone|mobile|cell)\b/, type: 'text', merge: 'driver.phone', carrier: { type: 'text' } },
  { re: /\bfirst name\b/, type: 'text', merge: 'driver.firstName' },
  { re: /\blast name\b|\bsurname\b/, type: 'text', merge: 'driver.lastName' },
  { re: /\b(carrier|company|employer|lessor)('?s)?( legal)?( name)?$/, type: 'text', merge: 'carrier.name' },
  { re: /\baddress\b/, type: 'text', merge: 'driver.address', carrier: { type: 'text', merge: 'carrier.address' } },
  { re: /\b(start|hire|orientation) date\b|\bdate of hire\b/, type: 'text', merge: 'emp.startDate' },
  { re: /\bdate of birth\b|\bbirth ?date\b|\bdob\b/, type: 'date' },
  { re: /\b(pay|mileage|compensation|cents|wage)\b.*\b(rate|per)\b|\bpay\b$|\bcpm\b|^rate$|\bper mile\b/, type: 'text', merge: 'emp.payRate' },
  { re: /\b(position|job title)\b/, type: 'text', merge: 'emp.position' },
  { re: /\b(years|yrs)\b.*\bexperience\b|\bexperience\b/, type: 'text', merge: 'driver.experience' },
  { re: /\b(unit|truck|tractor)\b\s*(#|no\b|number|$)/, type: 'text', merge: 'emp.truck' },
  { re: /^title$|\btitle\b/, type: 'title' },
  { re: /^(date|dated)$|\bdate signed\b|\bsignature date\b|\b(driver|carrier|employee|contractor|representative|lessor|lessee|company|owner operator)('?s)? date$/, type: 'dateSigned' },
  { re: /\bdate\b/, type: 'date' },
  { re: /^(\w+[' ]*s? )?(full |legal )*name$|^name\b|\b(driver|employee|applicant|contractor|lessee|owner operator)('?s)?( (full|legal))*( name)?$/, type: 'text', merge: 'driver.name', carrier: { type: 'fullName' } },
  { re: /\b(amount|total|percent|percentage|deposit|quantity|qty)\b|%$/, type: 'number' },
];
const plain = (s: string) => s.toLowerCase().replace(/[’`]/g, "'").replace(/[^a-z0-9#%' ]+/g, ' ').replace(/\s+/g, ' ').trim();
export function readLabel(label: string, party: PartyKey): { type: FieldType; merge?: string; validation?: Validation } | null {
  const s = plain(label); if (!s) return null;
  const r = RULES.find((x) => x.re.test(s)); if (!r) return null;
  const o = party === 'carrier' && r.carrier ? { type: r.type, ...r.carrier } : r;
  return { type: o.type!, merge: o.merge, validation: r.validation };
}

const PLACE: Partial<Record<FieldType, number>> = { signature: 34, initial: 28, stamp: 60 };
/** Driver data the record doesn't have is asked from the driver; company data has to come from the sender. */
export function mergeProps(key: string): Partial<Draft> { return { mergeKey: key, readOnly: true, required: true, value: '', ...(key.startsWith('driver.') || key.startsWith('custom.') ? { askIfMissing: true } : {}) }; }
function draft(page: number, b: Box, type: FieldType, label: string, extra: Partial<Draft> = {}): Draft {
  const auto = FIELD_DEFS[type].kind === 'auto';
  return { page, type, x: r1(b.x), y: r1(b.y), w: r1(b.w), h: r1(b.h), label, required: !auto || type === 'dateSigned' || type === 'fullName', value: '', ...extra };
}
const r1 = (n: number) => Math.round(n * 10) / 10;

/* ── tags ── */
export interface Tag { type: FieldType; party: PartyKey; label: string; extra?: Partial<Draft>; w: number; block?: boolean }
const TAG_TYPES: Record<string, FieldType> = { signature: 'signature', sign: 'signature', initials: 'initial', initial: 'initial', date: 'dateSigned', name: 'fullName', title: 'title', text: 'text', number: 'number', askdate: 'date', checkbox: 'checkbox', check: 'checkbox', choose: 'dropdown', attachment: 'attachment' };
export function parseTag(raw: string, custom: { key: string; label: string }[] = []): Tag | null {
  const body = raw.replace(/^\{\{|\}\}$/g, '').trim();
  const m = [...MERGE_FIELDS, ...custom].find((x) => x.key.toLowerCase() === body.toLowerCase());
  if (m) return { type: 'text', party: 'driver', label: m.label, extra: mergeProps(m.key), w: (m as any).w || 150 };
  const [head, ...rest] = body.split(':'); const k = head.trim().toLowerCase().replace(/[\s_-]+/g, ''); const arg = rest.join(':').trim();
  if (k === 'signatureblock') { const party = partyOf(arg) || 'driver'; return { type: 'signature', party, label: party === 'carrier' ? 'Carrier representative' : 'Driver', w: 0, block: true }; }
  const type = TAG_TYPES[k]; if (!type) return null;
  const who = /^(carrier|driver)$/i.test(arg) ? (arg.toLowerCase() as PartyKey) : null;
  const party = who || (type === 'title' ? 'carrier' : 'driver');
  if (type === 'dropdown') { const [label, ...options] = arg.split('|').map((s) => s.trim()).filter(Boolean); return options.length ? { type, party, label: label!, extra: { options }, w: 150 } : null; }
  return { type, party, label: who || !arg ? FIELD_DEFS[type].label : arg, w: FIELD_DEFS[type].w };
}

/* ── lines of text with the holes in them ── */
interface Tok { kind: 'text' | 'blank' | 'box' | 'tag'; text: string; x: number; w: number; size: number }
interface Line { y: number; size: number; toks: Tok[] }
export const SPLIT = /(\{\{[^{}]{1,120}\}\}|_{3,}|(?<=\b20)_{2}|[☐□❏❑▢]|\[\s{0,3}\]|\(\s{1,3}\)(?=\s*\w))/;
const weight = (s: string) => { let n = 0; for (const c of s) n += /[ilI.,;:'|!()\[\] ftjr]/.test(c) ? 0.3 : /[mwMW@☐□]/.test(c) ? 0.85 : /[A-Z]/.test(c) ? 0.67 : 0.52; return n || 0.1; };
function split(run: TextRun): Tok[] {
  const parts = run.str.split(SPLIT).filter(Boolean); const total = weight(run.str); let x = run.x;
  return parts.map((text) => { const w = (weight(text) / total) * run.w; const kind: Tok['kind'] = /^\{\{/.test(text) ? 'tag' : /^_+$/.test(text) ? 'blank' : SPLIT.test(text) ? 'box' : 'text'; const t = { kind, text, x, w, size: run.size }; x += w; return t; });
}
function linesOf(p: PageScan): Line[] {
  const lines: Line[] = [];
  const at = (y: number, size: number) => { let l = lines.find((q) => Math.abs(q.y - y) <= Math.max(2.5, size * 0.25)); if (!l) { l = { y, size, toks: [] }; lines.push(l); } l.size = Math.max(l.size, size); return l; };
  p.runs.forEach((r) => { if (r.str.trim()) at(r.y, r.size).toks.push(...split(r)); });
  const text = lines.flatMap((l) => l.toks.map((t) => ({ ...t, y: l.y })));
  for (const r of p.rules || []) {
    if (r.w < 28 || r.w > p.w * 0.72) continue;
    const under = text.filter((t) => t.kind === 'text' && r.y - t.y > -2 && r.y - t.y < t.size * 0.6).reduce((n, t) => n + Math.max(0, Math.min(t.x + t.w, r.x + r.w) - Math.max(t.x, r.x)), 0);
    if (under > r.w * 0.25) continue; // an underlined word, not a blank
    if (text.some((t) => t.kind === 'blank' && Math.abs(t.y - r.y) < 6 && t.x < r.x + r.w && t.x + t.w > r.x)) continue;
    const near = lines.filter((l) => r.y - l.y > -3 && r.y - l.y < 8).sort((a, b) => Math.abs(a.y - r.y) - Math.abs(b.y - r.y))[0];
    (near || at(r.y, 12)).toks.push({ kind: 'blank', text: '', x: r.x, w: r.w, size: near?.size || 12 });
  }
  for (const b of p.boxes || []) at(b.y + b.h - 1, b.h).toks.push({ kind: 'box', text: '', x: b.x, w: b.w, size: b.h });
  lines.sort((a, b) => a.y - b.y);
  for (const l of lines) {
    l.toks.sort((a, b) => a.x - b.x);
    const out: Tok[] = [];
    for (const t of l.toks) { const prev = out[out.length - 1]; if (prev && prev.kind === t.kind && (t.kind === 'blank' ? t.x - (prev.x + prev.w) < 5 : t.kind === 'text' && t.x - (prev.x + prev.w) < t.size * 1.6)) { prev.text += (t.x - (prev.x + prev.w) > t.size * 0.18 ? ' ' : '') + t.text; prev.w = t.x + t.w - prev.x; } else if (t.kind !== 'text' || t.text.trim()) out.push({ ...t }); }
    l.toks = out;
  }
  return lines;
}
const tidy = (s: string) => s.replace(/\s+/g, ' ').replace(/^[\s\-–•*.,;)]+|^\(?[0-9a-z]{1,2}[.)]\s+/gi, '').replace(/[\s:;,.\-–_(]+$/g, '').trim();
/** The words right before a blank that name it: the end of the sentence, not all of it. */
function tail(s: string) { const t = tidy(s.split(/[.;](?=\s+[A-Z])/).pop() || ''); const w = t.split(' '); return w.length > 7 ? w.slice(-5).join(' ') : t; }

interface Hint { label: string; before: string; after: string }
function hintFor(lines: Line[], li: number, b: { x: number; w: number }, ti: number, reach = 70): Hint {
  const l = lines[li]; const cx = b.x + b.w / 2;
  const prev = l.toks[ti - 1]; const next = l.toks[ti + 1];
  const before = prev?.kind === 'text' && b.x - (prev.x + prev.w) < reach ? prev.text : '';
  const after = next?.kind === 'text' ? next.text : '';
  const near = (dir: 1 | -1, reach: number) => { for (let j = li + dir; lines[j] && Math.abs(lines[j].y - l.y) <= reach; j += dir) { const t = lines[j].toks.find((k) => k.kind === 'text' && k.text.length < 48 && k.x < b.x + b.w && k.x + k.w > b.x && (Math.abs(k.x - b.x) < 40 || (k.x < cx && k.x + k.w > cx))); if (t) return t.text; } return ''; };
  const below = near(1, 24);
  const own = tail(before);
  if (before && (/:\s*$/.test(before) || readLabel(own, 'driver'))) return { label: own, before, after };
  if (below && !/:\s*$/.test(below)) return { label: tidy(below), before, after };
  if (own) return { label: own, before, after };
  return { label: tidy(near(-1, 26)), before, after };
}
/** Who a blank belongs to: its own label, then the words of the signature block above it. */
function partyFor(lines: Line[], li: number, b: { x: number; w: number }, label: string): PartyKey {
  const own = partyOf(label); if (own) return own;
  for (let j = li, seen = 0; j >= 0 && seen < 7 && lines[li].y - lines[j].y < 190; j--, seen++) {
    const words = lines[j].toks.filter((t) => t.kind === 'text' && t.text.length < 60 && (j === li ? t.x < b.x : t.x < b.x + b.w + 30 && t.x + t.w > b.x - 160)).map((t) => t.text).join(' ');
    const p = partyOf(words); if (p) return p;
    if (/[.]\s*$/.test(words) && words.length > 50) break;
  }
  return 'driver';
}
const inSentence = (h: Hint): { merge: string; label: string } | null => {
  const a = h.after.slice(0, 60), b = h.before;
  const q = a.match(/^[,\s]*(?:an?\s[\w ]{0,30})?\(?\s*(?:the\s+)?["“'‘](?:the\s+)?([\w\- ]+)["”'’]/i); const who = q && partyOf(q[1]);
  if (who) return who === 'carrier' ? { merge: 'carrier.name', label: 'Carrier' } : { merge: 'driver.name', label: 'Driver name' };
  if (/^\s*day of/i.test(a)) return { merge: 'today.day', label: 'Day' };
  if (/day of\s*$/i.test(b)) return { merge: 'today.month', label: 'Month' };
  if (/\b20\s*$/.test(b)) return { merge: 'today.year', label: 'Year' };
  if (/^\s*(cents\s+)?(per|a|\/)\s*(loaded |practical )?mile/i.test(a) || /\bcpm\b/i.test(a.slice(0, 12))) return { merge: 'emp.payRate', label: 'Pay rate' };
  if (/(^|[.\s])I,?\s*$/.test(b)) return { merge: 'driver.name', label: 'Driver name' };
  return null;
};
const human = (name: string) => tidy((name.split('.').pop() || '').replace(/\[\d+\]/g, '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_\-]+/g, ' ')).replace(/^./, (c) => c.toUpperCase()).replace(/ ([A-Z])(?=[a-z])/g, (m) => m.toLowerCase());
const nameless = (s: string) => !s || /^(text|field|check ?box|check|untitled|undefined|topmost|radio ?button|button|group|dropdown|combo|f\d|c\d|fill)[\w ]{0,8}$/i.test(s) || /^\d+$/.test(s);

export function findFields(pages: PageScan[], custom: { key: string; label: string }[] = []): Found[] {
  const out: Found[] = [];
  pages.forEach((p, page) => {
    const lines = linesOf(p);
    const widgets = p.widgets || [];
    const box = (t: { x: number; w: number }, y: number, h: number): Box => ({ x: Math.max(0, t.x), y: Math.max(0, y - h), w: Math.min(t.w, p.w - t.x), h });
    for (const w of widgets) {
      let label = tidy(w.tip || ''); if (nameless(label)) label = human(w.name);
      let li = lines.findIndex((l) => l.y >= w.y + w.h * 0.4); if (li < 0) li = lines.length - 1;
      if (nameless(label) && li >= 0) {
        const vis = [...lines, { y: w.y + w.h - 3, size: 12, toks: [{ kind: 'blank', text: '', x: w.x, w: w.w, size: 12 }] } as Line];
        const same = lines.find((l) => Math.abs(l.y - (w.y + w.h - 3)) < 7);
        const merged = same ? vis.slice(0, -1).map((l) => (l === same ? { ...l, toks: [...l.toks.filter((t) => t.kind !== 'blank' || t.x + t.w < w.x || t.x > w.x + w.w), vis[vis.length - 1].toks[0]].sort((a, b) => a.x - b.x) } : l)) : vis.sort((a, b) => a.y - b.y);
        for (let i = 0; i < merged.length; i++) { const ti = merged[i].toks.findIndex((t) => t.kind === 'blank' && t.x === w.x && t.w === w.w && t.text === ''); if (ti >= 0) { const next = merged[i].toks[ti + 1]; label = /checkbox|radio/.test(w.kind) && next?.kind === 'text' ? tidy(next.text).slice(0, 70) : hintFor(merged, i, w, ti, 260).label; break; } }
      }
      const party = li >= 0 ? partyFor(lines, li, w, label) : partyOf(label) || 'driver';
      const said = w.kind === 'text' ? readLabel(label, party) : null;
      const type: FieldType = w.kind === 'text' ? (said && !(said.type === 'signature' && w.h < 12) ? said.type : 'text') : w.kind;
      const extra: Partial<Draft> = { required: !!w.required || type === 'signature', value: w.value || '' };
      if (w.options?.length) extra.options = w.options;
      if (w.kind === 'radio') { extra.group = human(w.name) || 'Choice'; extra.optionValue = w.optionValue || 'Yes'; extra.required = true; }
      if (said?.validation) extra.validation = said.validation;
      if (said?.merge && !w.value) Object.assign(extra, mergeProps(said.merge), { required: !!w.required });
      out.push({ field: draft(page, w, type, label || FIELD_DEFS[type].label, extra), party, how: 'form', sure: w.kind !== 'text' || !!said });
    }
    const taken = (t: Tok, y: number) => widgets.some((w) => w.x < t.x + t.w && w.x + w.w > t.x && w.y - 4 < y && w.y + w.h + 6 > y);
    lines.forEach((l, li) => l.toks.forEach((t, ti) => {
      if (t.kind === 'text' || taken(t, l.y)) return;
      if (t.kind === 'tag') {
        const tag = parseTag(t.text, custom); if (!tag) return;
        const h = tag.type === 'checkbox' ? 14 : PLACE[tag.type] || Math.max(18, l.size * 1.4);
        const w = tag.type === 'checkbox' ? 14 : tag.block ? 230 : Math.max(t.w, Math.min(tag.w, p.w - t.x - 10));
        // never run over the words that follow the tag
        const next = l.toks[ti + 1]; const room = next && !tag.block ? Math.max(t.w, next.x - t.x - 3) : w;
        out.push({ field: draft(page, box({ x: t.x, w: Math.min(w, room) }, l.y + l.size * 0.28, h), tag.type, tag.label, tag.extra), party: tag.party, how: 'tag', sure: true, cover: { x: t.x, y: l.y - l.size * 0.95, w: t.w, h: l.size * 1.28 } });
        return;
      }
      if (t.kind === 'box') {
        const next = l.toks[ti + 1]; const label = tidy(next?.kind === 'text' ? next.text : '').slice(0, 70) || 'Checkbox'; const s = Math.max(12, Math.min(18, l.size));
        out.push({ field: draft(page, { x: t.x + (t.w - s) / 2, y: l.y - s + 2, w: s, h: s }, 'checkbox', label, { required: false }), party: partyFor(lines, li, t, ''), how: 'blank', sure: label !== 'Checkbox' });
        return;
      }
      const h = hintFor(lines, li, t, ti);
      const inline = inSentence(h);
      const party = inline ? 'driver' : partyFor(lines, li, t, h.label);
      const cdl = /^(state|class)$/i.test(h.label) && l.toks.slice(0, ti).some((k) => k.kind === 'text' && /\b(cdl|licen[sc]e)\b/i.test(k.text)); // "CDL #: ___ State: __ Class: __"
      const said = inline ? { type: 'text' as FieldType, merge: inline.merge, validation: undefined } : readLabel(cdl ? `cdl ${h.label}` : h.label, party);
      const type = said?.type || 'text';
      const above = lines.slice(0, li).filter((q) => q.toks.some((k) => k.x < t.x + t.w && k.x + k.w > t.x)).pop();
      const room = above ? l.y - above.y - 4 : 60;
      const height = Math.max(18, Math.min(PLACE[type] || 20, room));
      const label = inline?.label || (h.label ? h.label.slice(0, 60) : FIELD_DEFS[type].label);
      out.push({ field: draft(page, box(t, l.y + 3, height), type, label, { ...(said?.merge ? mergeProps(said.merge) : {}), ...(said?.validation ? { validation: said.validation } : {}) }), party, how: 'blank', sure: !!said });
    }));
  });
  // a lone radio button behaves as a checkbox
  const groups = new Map<string, number>(); out.forEach((f) => f.field.type === 'radio' && groups.set(f.field.group!, (groups.get(f.field.group!) || 0) + 1));
  out.forEach((f) => { if (f.field.type === 'radio' && groups.get(f.field.group!) === 1) { f.field.type = 'checkbox'; f.field.group = undefined; f.field.required = false; } });
  return out;
}
