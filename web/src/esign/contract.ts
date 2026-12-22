/* Contracts written in QuickHire: plain text with {{tags}} in, a clean PDF and
   its fields out. Also prepares uploaded PDFs: finds the fields, then removes
   the old form layer and the printed tags so ours can sit in their place. */
import { EDoc, LETTER, PAGE_W, PT_TO_PX, customMerge, uid } from './model';
import { Box, Draft, Found, PartyKey, Tag, findFields, parseTag } from './autofields';
import { CATALOG } from './catalog';
import { OFFICIAL } from './official';
import { getDocBytes, pdfLib, safeText } from './pdfgen';
import { scanPdf } from './pdf';
import { getBlob, putBlob, sha256Hex } from './blobs';

const M = 60, TOP = 64, BOTTOM = 728;
export const ALL_TAGS = /\{\{[^{}]{1,120}\}\}/g;
/** Tags in the text nobody will be able to fill in, so they can be pointed out while typing. */
export const unknownTags = (text: string) => [...new Set((text.match(ALL_TAGS) || []).filter((t) => !parseTag(t, customMerge)))];

type Piece = { s: string; w: number; tag?: Tag; bold?: boolean };
export async function writeContract(name: string, text: string): Promise<{ doc: EDoc; found: Found[] }> {
  const { PDFDocument, StandardFonts, rgb } = await pdfLib();
  const pdf = await PDFDocument.create(); pdf.setTitle(name); pdf.setProducer('QuickHire e-Sign');
  const reg = await pdf.embedFont(StandardFonts.Helvetica), bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const ink = rgb(0.11, 0.11, 0.12), muted = rgb(0.42, 0.42, 0.45), rule = rgb(0.55, 0.55, 0.6);
  const found: Found[] = []; let page = pdf.addPage([LETTER.w, LETTER.h]); let y = TOP; const W = LETTER.w - M * 2;
  const newPage = () => { page = pdf.addPage([LETTER.w, LETTER.h]); y = TOP; };
  const line = (x: number, yy: number, w: number) => page.drawLine({ start: { x, y: LETTER.h - yy }, end: { x: x + w, y: LETTER.h - yy }, thickness: 0.6, color: rule });
  const put = (tag: Tag, x: number, base: number, w: number, h: number, extra: Partial<Draft> = {}) => {
    const px = (n: number) => Math.round(n * PT_TO_PX * 10) / 10;
    found.push({ party: tag.party, how: 'tag', sure: true, field: { page: pdf.getPageCount() - 1, type: tag.type, x: px(x), y: px(base - h), w: px(w), h: px(h), label: tag.label, required: tag.type !== 'attachment', value: '', ...tag.extra, ...extra } });
  };
  const flow = (src: string, size: number, font = reg, indent = 0, center = false) => {
    const lead = size * 1.55, space = font.widthOfTextAtSize(' ', size); const pieces: Piece[] = [];
    for (const part of src.split(/(\{\{[^{}]{1,120}\}\})/)) {
      const tag = part.startsWith('{{') ? parseTag(part, customMerge) : null;
      if (tag) pieces.push({ s: '', tag, w: tag.type === 'checkbox' ? 11 : tag.w / PT_TO_PX });
      else for (const word of part.split(/(\s+)/)) if (word) pieces.push({ s: safeText(font, word), w: /^\s+$/.test(word) ? space : font.widthOfTextAtSize(safeText(font, word), size) });
    }
    const rows: Piece[][] = [[]]; let used = 0;
    for (const p of pieces) { if (used + p.w > W - indent && rows[rows.length - 1].length && !/^\s*$/.test(p.s || (p.tag ? 'x' : ''))) { rows.push([]); used = 0; } if (!rows[rows.length - 1].length && !p.tag && !p.s.trim()) continue; rows[rows.length - 1].push(p); used += p.w; }
    for (const row of rows) {
      const tall = Math.max(lead, ...row.map((p) => (p.tag && /signature|initial/.test(p.tag.type) ? 32 : p.tag ? 20 : 0)));
      if (y + tall > BOTTOM) newPage();
      y += tall; let x = M + indent + (center ? (W - row.reduce((n, p) => n + p.w, 0)) / 2 : 0); const base = y - size * 0.35;
      for (const p of row) {
        if (p.tag) { if (p.tag.type === 'checkbox') { page.drawRectangle({ x, y: LETTER.h - base - 1, width: 10, height: 10, borderColor: rule, borderWidth: 0.8 }); put(p.tag, x, base + 1, 10, 10); } else { line(x, base + 2.5, p.w); put(p.tag, x, base + 2.5, p.w, /signature|initial/.test(p.tag.type) ? 27 : 16); } }
        else if (p.s.trim()) page.drawText(p.s, { x, y: LETTER.h - base, size, font, color: ink });
        x += p.w;
      }
    }
  };
  for (const raw of text.replace(/\r/g, '').split('\n')) {
    const t = raw.trim();
    if (!t) { y += 7; continue; }
    if (/^-{3,}$/.test(t)) { newPage(); continue; }
    const whole = t.match(/^\{\{[^{}]+\}\}$/) ? parseTag(t, customMerge) : null;
    if (whole?.block) {
      if (y + 76 > BOTTOM) newPage(); y += 52;
      const small = (s: string, x: number) => page.drawText(s, { x, y: LETTER.h - y - 11, size: 8, font: reg, color: muted });
      line(M, y, 215); line(M + 232, y, 150); line(M + 399, y, 93); small(`${whole.label} signature`, M); small('Printed name', M + 232); small('Date', M + 399);
      put({ ...whole, label: `${whole.label} signature` }, M, y - 1, 215, 32); put({ ...whole, type: 'fullName', label: `${whole.label} name` }, M + 232, y - 1, 150, 16); put({ ...whole, type: 'dateSigned', label: `${whole.label} date` }, M + 399, y - 1, 93, 16);
      y += 22; continue;
    }
    if (t.startsWith('# ')) { flow(t.slice(2).toUpperCase(), 15, bold, 0, true); y += 8; }
    else if (/^#{2,}\s/.test(t)) { y += 6; if (y + 50 > BOTTOM) newPage(); flow(t.replace(/^#+\s*/, ''), 11.5, bold); y += 1; }
    else if (/^[-•]\s/.test(t)) { if (y + 16 > BOTTOM) newPage(); const p0 = page, y0 = y + 15.5 - 3.5; flow(t.slice(2), 10, reg, 16); p0.drawText('•', { x: M + 4, y: LETTER.h - y0, size: 10, font: reg, color: ink }); y += 2; }
    else { flow(t, 10); y += 5; }
  }
  const pages = pdf.getPages(); pages.forEach((p, i) => { const s = safeText(reg, `${name} · Page ${i + 1} of ${pages.length}`); p.drawText(s, { x: M, y: 26, size: 7.5, font: reg, color: muted }); });
  const bytes = await pdf.save();
  return { found, doc: { id: uid('doc'), name, source: 'pdf', text, blobId: await putBlob(bytes, 'application/pdf'), size: bytes.length, sha256: await sha256Hex(bytes), pages: pages.map(() => ({ w: PAGE_W, h: Math.round(LETTER.h * PT_TO_PX) })) } };
}

/** Find the fields of an uploaded PDF. */
export async function detectFields(doc: EDoc): Promise<Found[]> { return findFields(await scanPdf(await getDocBytes(doc)), customMerge); }

/** Take the old form layer and the printed tags off the file. The words of the contract stay as they are. */
export async function cleanPdf(doc: EDoc, found: Found[]): Promise<Partial<EDoc>> {
  const covers = found.filter((f) => f.cover); const forms = found.some((f) => f.how === 'form');
  if (doc.source !== 'pdf' || (!covers.length && !forms)) return {};
  const src = await getBlob(doc.blobId); if (!src) return {};
  const { PDFDocument, PDFName, PDFDict, rgb, degrees } = await pdfLib(); const pdf = await PDFDocument.load(src.bytes, { ignoreEncryption: true });
  if (forms) {
    for (const p of pdf.getPages()) { const a = p.node.Annots(); if (!a) continue; for (let i = a.size() - 1; i >= 0; i--) { const d = a.lookupMaybe(i, PDFDict); if (d?.lookup(PDFName.of('Subtype')) === PDFName.of('Widget')) a.remove(i); } }
    pdf.catalog.delete(PDFName.of('AcroForm'));
  }
  for (const f of covers) {
    const p = pdf.getPage(f.field.page), c = f.cover as Box, b = p.getCropBox(), rot = ((p.getRotation().angle % 360) + 360) % 360;
    const wide = rot % 180 ? b.height : b.width, k = wide / PAGE_W; const x = c.x * k, y = c.y * k, w = c.w * k, h = c.h * k;
    const at = rot === 90 ? { x: b.x + y + h, y: b.y + x } : rot === 180 ? { x: b.x + b.width - x, y: b.y + y + h } : rot === 270 ? { x: b.x + b.width - y - h, y: b.y + b.height - x } : { x: b.x + x, y: b.y + b.height - y - h };
    p.drawRectangle({ ...at, width: w, height: h, rotate: degrees(rot), color: rgb(1, 1, 1) });
  }
  const bytes = await pdf.save();
  return { blobId: await putBlob(bytes, 'application/pdf'), size: bytes.length, sha256: await sha256Hex(bytes) };
}

/** Built-in agreements as editable text (agency forms can't be reworded, so they aren't offered). */
export const EDITABLE = Object.keys(CATALOG).filter((k) => !OFFICIAL[k]);
export function catalogText(key: string): string {
  const d = CATALOG[key];
  const rows = d.rows.map((r) => `${r.label}: ${r.merge ? `{{${r.merge}}}` : `{{${r.input?.type === 'number' ? 'number' : r.input?.type === 'date' ? 'askdate' : 'text'}:${r.input?.label || r.label}}}`}`);
  return [`# ${d.name}`, '', ...rows, '', ...d.body('{{carrier.name}}').flatMap((p) => [p, '']), ...(d.checks || []).map((c, i) => `{{checkbox:Acknowledgement ${i + 1}}} ${c}`), ...(d.initials ? ['Initials: {{initials}}'] : []), '', ...d.signers.map((_, i) => `{{signature block:${i ? 'carrier' : 'driver'}}}`)].join('\n');
}
export const BLANK_CONTRACT = `# Contract title

This agreement is made on {{today}} between {{carrier.name}} (“Carrier”) and {{driver.name}} (“Driver”).

## 1. Work and pay
Driver starts on {{emp.startDate}} as {{emp.position}} and is paid {{emp.payRate}}.

## 2. Your terms


{{signature block:driver}}
{{signature block:carrier}}`;
export const partyLabel = (p: PartyKey) => (p === 'carrier' ? 'Carrier representative' : 'Driver');
