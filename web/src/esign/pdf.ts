/* PDF reading + page rendering (pdfjs-dist). Documents are rendered lazily,
   page by page, into cached object URLs; a small queue keeps big packets from
   freezing the UI. The original PDF bytes stay the source of truth. */
import React from 'react';
import * as pdfjsLib from 'pdfjs-dist';
// @ts-ignore — Vite resolves ?url to the emitted worker asset URL.
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { EDoc, PAGE_W } from './model';
import { getDocBytes } from './pdfgen';
import { getBlob, dataUrlToBytes } from './blobs';
import { SPLIT, type Box, type PageScan, type Rule, type TextRun, type Widget } from './autofields';

pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;

export const PDF_DISPLAY_W = PAGE_W;
export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

function readArrayBuffer(file: Blob): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(r.result as ArrayBuffer); r.onerror = () => reject(r.error); r.readAsArrayBuffer(file); });
}

export class PdfError extends Error { code: string; constructor(code: string, msg: string) { super(msg); this.code = code; } }

/** Read an uploaded PDF: bytes + page geometry (display units). Throws PdfError with a friendly message. */
export async function readPdfFile(file: File): Promise<{ name: string; bytes: Uint8Array; pages: { w: number; h: number }[]; size: number }> {
  if (file.type !== 'application/pdf' && !/\.pdf$/i.test(file.name)) throw new PdfError('type', `${file.name} is not a PDF.`);
  if (file.size > MAX_UPLOAD_BYTES) throw new PdfError('size', `${file.name} is larger than 25 MB.`);
  const bytes = new Uint8Array(await readArrayBuffer(file));
  let pdf: any;
  try { pdf = await pdfjsLib.getDocument({ data: bytes.slice() }).promise; }
  catch (e: any) { throw new PdfError(e?.name === 'PasswordException' ? 'password' : 'read', e?.name === 'PasswordException' ? `${file.name} is password-protected.` : `${file.name} could not be read.`); }
  const pages: { w: number; h: number }[] = [];
  for (let i = 1; i <= pdf.numPages; i++) { const vp = (await pdf.getPage(i)).getViewport({ scale: 1 }); pages.push({ w: PAGE_W, h: Math.round(PAGE_W * (vp.height / vp.width)) }); }
  try { await pdf.destroy(); } catch { /* noop */ }
  return { name: file.name.replace(/\.pdf$/i, ''), bytes, pages, size: file.size };
}

/* ── what is printed on the pages (for finding fields) ── */
function drawnShapes(ops: any, base: number[]) {
  const O: any = pdfjsLib.OPS, U = pdfjsLib.Util; const rules: Rule[] = [], boxes: Box[] = [];
  let m = base; const stack: number[][] = [];
  const pt = (x: number, y: number) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
  const rect = (x: number, y: number, w: number, h: number) => {
    const [ax, ay] = pt(x, y), [bx, by] = pt(x + w, y + h); const r = { x: Math.min(ax, bx), y: Math.min(ay, by), w: Math.abs(ax - bx), h: Math.abs(ay - by) };
    if (r.h < 2.5 && r.w > 20) rules.push({ x: r.x, y: r.y + r.h / 2, w: r.w });
    else if (r.w > 6 && r.w < 22 && Math.abs(r.w - r.h) < 3) boxes.push(r);
  };
  ops.fnArray.forEach((fn: number, i: number) => {
    const a = ops.argsArray[i];
    if (fn === O.save || fn === O.paintFormXObjectBegin) { stack.push(m); if (fn !== O.save && a?.[0]) m = U.transform(m, a[0]); }
    else if (fn === O.restore || fn === O.paintFormXObjectEnd) m = stack.pop() || m;
    else if (fn === O.transform) m = U.transform(m, a);
    else if (fn === O.constructPath) {
      const [kinds, c] = a; let j = 0, sx = 0, sy = 0, cx = 0, cy = 0;
      const line = (x: number, y: number) => { const [ax, ay] = pt(cx, cy), [bx, by] = pt(x, y); if (Math.abs(ay - by) < 1 && Math.abs(ax - bx) > 20) rules.push({ x: Math.min(ax, bx), y: ay, w: Math.abs(ax - bx) }); cx = x; cy = y; };
      for (const k of kinds) {
        if (k === O.rectangle) { rect(c[j], c[j + 1], c[j + 2], c[j + 3]); j += 4; }
        else if (k === O.moveTo) { cx = sx = c[j]; cy = sy = c[j + 1]; j += 2; }
        else if (k === O.lineTo) { line(c[j], c[j + 1]); j += 2; }
        else if (k === O.closePath) line(sx, sy);
        else { const n = k === O.curveTo ? 6 : 4; cx = c[j + n - 2]; cy = c[j + n - 1]; j += n; }
      }
    }
  });
  const uniq = <T extends { x: number; y: number; w: number }>(l: T[]) => l.filter((r, i) => l.findIndex((q) => Math.abs(q.x - r.x) < 3 && Math.abs(q.y - r.y) < 3 && Math.abs(q.w - r.w) < 4) === i);
  return { rules: uniq(rules), boxes: uniq(boxes) };
}
/** Cut a run at its blanks and tags using real letter widths, so nothing next to them gets covered. */
let ruler: CanvasRenderingContext2D | null = null;
function cut(run: TextRun, family: string): TextRun[] {
  const parts = run.str.split(SPLIT).filter(Boolean); if (parts.length < 2) return [run];
  ruler ||= document.createElement('canvas').getContext('2d'); if (!ruler) return [run];
  ruler.font = `100px ${family || 'sans-serif'}`; const total = ruler.measureText(run.str).width || 1; let done = '';
  return parts.map((str) => { const a = ruler!.measureText(done).width; done += str; const b = ruler!.measureText(done).width; return { ...run, str, x: run.x + (a / total) * run.w, w: ((b - a) / total) * run.w }; });
}
const WIDGET: Record<string, Widget['kind']> = { Tx: 'text', Sig: 'signature', Ch: 'dropdown' };
export async function scanPdf(bytes: Uint8Array): Promise<PageScan[]> {
  const pdf = await pdfjsLib.getDocument({ data: bytes.slice() }).promise; const out: PageScan[] = [];
  try {
    for (let i = 1; i <= Math.min(pdf.numPages, 60); i++) {
      const page = await pdf.getPage(i); const one = page.getViewport({ scale: 1 }); const vp = page.getViewport({ scale: PAGE_W / one.width });
      const [text, ops, notes] = await Promise.all([page.getTextContent(), page.getOperatorList(), page.getAnnotations()]);
      const runs = text.items.filter((t: any) => t.str).map((t: any) => { const m = pdfjsLib.Util.transform(vp.transform, t.transform); return { str: t.str, x: m[4], y: m[5], w: t.width * vp.scale, size: Math.hypot(m[2], m[3]), flat: Math.abs(m[1]) < 0.5, family: (text.styles as any)[t.fontName]?.fontFamily }; }).filter((t: any) => t.flat && t.size > 2).flatMap((t: any) => cut({ str: t.str, x: t.x, y: t.y, w: t.w, size: t.size }, t.family));
      const widgets: Widget[] = notes.filter((a: any) => a.subtype === 'Widget' && !a.pushButton && !(a.annotationFlags & 2)).map((a: any) => {
        const [x1, y1, x2, y2] = vp.convertToViewportRectangle(a.rect); const kind = a.fieldType === 'Btn' ? (a.radioButton ? 'radio' : 'checkbox') : WIDGET[a.fieldType] || 'text';
        const chosen = Array.isArray(a.fieldValue) ? a.fieldValue[0] : a.fieldValue;
        return { x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x1 - x2), h: Math.abs(y1 - y2), name: a.fieldName || '', tip: a.alternativeText || '', kind, required: !!a.required, optionValue: a.buttonValue || a.exportValue, options: (a.options || []).map((o: any) => String(o.displayValue || o.exportValue)).filter(Boolean),
          value: kind === 'checkbox' ? (chosen && chosen !== 'Off' ? 'on' : '') : kind === 'radio' ? (chosen && chosen === a.buttonValue ? 'on' : '') : kind === 'signature' ? '' : String(chosen || '') } as Widget;
      }).filter((w: Widget) => w.w > 4 && w.h > 4);
      out.push({ w: PAGE_W, h: vp.height, runs, widgets, ...drawnShapes(ops, vp.transform) });
    }
  } finally { void pdf.destroy(); }
  return out;
}

/* ── render cache ── */
const docCache = new Map<string, Promise<any>>();
const urlCache = new Map<string, Promise<string>>();
const docKey = (d: EDoc) => `${d.id}|${d.blobId || ''}|${d.catalogKey || ''}|${d.carrier || ''}`;

function loadPdfjs(doc: EDoc) {
  const k = docKey(doc);
  if (!docCache.has(k)) docCache.set(k, getDocBytes(doc).then((b) => pdfjsLib.getDocument({ data: b.slice() }).promise));
  return docCache.get(k)!;
}

let active = 0; const waiters: (() => void)[] = [];
async function slot<T>(fn: () => Promise<T>): Promise<T> {
  if (active >= 2) await new Promise<void>((r) => waiters.push(r));
  active++;
  try { return await fn(); } finally { active--; waiters.shift()?.(); }
}

/** Object URL for one rendered page (cached). */
export function pageUrl(doc: EDoc, pageIndex: number): Promise<string> {
  const k = `${docKey(doc)}#${pageIndex}`;
  if (urlCache.has(k)) return urlCache.get(k)!;
  const p = slot(async () => {
    if (doc.source === 'images') {
      const id = doc.imageBlobIds?.[pageIndex];
      if (id) { const b = await getBlob(id); if (b) return URL.createObjectURL(new Blob([b.bytes as BlobPart], { type: b.type })); }
      const legacy = doc.legacyImages?.[pageIndex];
      if (legacy) { const { bytes, type } = dataUrlToBytes(legacy); return URL.createObjectURL(new Blob([bytes as BlobPart], { type })); }
      throw new Error('Page image missing');
    }
    const pdf = await loadPdfjs(doc);
    const page = await pdf.getPage(pageIndex + 1);
    const base = page.getViewport({ scale: 1 });
    const scale = (PAGE_W * Math.min(2, Math.max(1.5, window.devicePixelRatio || 1))) / base.width;
    const vp = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(vp.width); canvas.height = Math.ceil(vp.height);
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport: vp, canvas } as any).promise;
    const blob: Blob = await new Promise((res) => canvas.toBlob((b) => res(b || new Blob()), 'image/jpeg', 0.88));
    canvas.width = canvas.height = 0;
    return URL.createObjectURL(blob);
  });
  urlCache.set(k, p);
  p.catch(() => urlCache.delete(k));
  return p;
}

/** Lazily renders a page when it scrolls near the viewport. */
export function usePageUrl(doc: EDoc | undefined, pageIndex: number, ref: React.RefObject<HTMLElement>, eager = false) {
  const [url, setUrl] = React.useState<string | null>(null);
  const [err, setErr] = React.useState(false);
  const [near, setNear] = React.useState(eager);
  React.useEffect(() => {
    if (near || !ref.current || typeof IntersectionObserver === 'undefined') { setNear(true); return; }
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { setNear(true); io.disconnect(); } }, { rootMargin: '800px 0px' });
    io.observe(ref.current);
    return () => io.disconnect();
  }, [ref, near]);
  React.useEffect(() => {
    if (!doc || !near) return;
    let live = true;
    setErr(false);
    pageUrl(doc, pageIndex).then((u) => { if (live) setUrl(u); }).catch(() => { if (live) setErr(true); });
    return () => { live = false; };
  }, [doc && docKey(doc), pageIndex, near]);
  return { url, err };
}

/** Render a full PDF into data URLs (legacy helper kept for callers of the v1 API). */
export async function renderPdf(file: File) {
  const info = await readPdfFile(file);
  return { name: info.name, pages: info.pages.map((p) => ({ dataUrl: '', w: p.w, h: p.h })), width: PAGE_W, totalHeight: info.pages.reduce((n, p) => n + p.h, 0), bytes: info.bytes };
}

export function downloadBytes(bytes: Uint8Array | string, filename: string, type = 'application/pdf') {
  const blob = new Blob([typeof bytes === 'string' ? bytes : (bytes as BlobPart)], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = filename; a.rel = 'noopener';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
export const safeFilename = (s: string) => String(s || 'document').replace(/[\\/:*?"<>|]+/g, '').replace(/\s+/g, ' ').trim().slice(0, 90) || 'document';
