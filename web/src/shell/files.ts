/* Shared uploaded-file store — real files, persisted to localStorage as data
   URLs so uploads survive refresh. Every "Upload" button in the app routes
   here; viewing converts the data URL to a Blob URL so PDFs/images open in
   the browser's native viewer. Oversized files degrade gracefully to
   session-only storage instead of failing. */
import { disk } from './disk';
import React from 'react';
import { api, session } from './session';
import { bringAbout } from './workset';

export type StoredFile = { id: string; name: string; type: string; size: number; dataUrl: string; at: string; persisted: boolean; uploaded?: boolean; blobId?: string };

const LS = 'qh_files_v1';
const MAX_PERSIST_BYTES = 2.5 * 1024 * 1024; // per-file cap for localStorage persistence

const uid = () => 'file_' + Math.random().toString(36).slice(2, 9);

function load(): StoredFile[] { try { const r = disk.getItem(LS); return r ? JSON.parse(r) : []; } catch { return []; } }
function persist() {
  // once the workspace holds the bytes, this browser only remembers the entry
  if (session) { try { disk.setItem(LS, JSON.stringify(files.map((f) => (f.uploaded ? { ...f, dataUrl: '' } : f)))); return; } catch { /* full: fall through */ } }
  try { disk.setItem(LS, JSON.stringify(files.filter((f) => f.persisted))); }
  catch { /* quota — newest file falls back to session-only */ const last = files.find((f) => f.persisted); if (last) { last.persisted = false; try { disk.setItem(LS, JSON.stringify(files.filter((f) => f.persisted))); } catch { /* give up quietly */ } } }
}

const files: StoredFile[] = load();
const listeners = new Set<() => void>();
if (typeof window !== 'undefined') window.addEventListener('storage', (e) => {
  if (e.key !== LS || !e.newValue) return;
  try {
    const held = new Map(files.map((f) => [f.id, f.dataUrl]));
    files.splice(0, files.length, ...(JSON.parse(e.newValue) as StoredFile[]).map((f) => ({ ...f, dataUrl: f.dataUrl || held.get(f.id) || '' }))); listeners.forEach((l) => l());
  } catch { /* ignore */ }
});
const toBlob = (dataUrl: string, type: string) => { const [head, b64] = dataUrl.split(','); const bin = atob(b64 || ''); const bytes = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i); return new Blob([bytes], { type: /data:(.*?);/.exec(head)?.[1] || type }); };
async function upload(f: StoredFile) {
  if (!session || f.uploaded || !f.dataUrl) return;
  await api('PUT', `/workspace/blobs/${f.id}`, toBlob(f.dataUrl, f.type), { headers: { 'Content-Type': f.type } });
  f.uploaded = true; f.persisted = true; emit();
}
/** Send files whose upload has not finished yet. */
export async function uploadPending() { for (const f of files.slice()) await upload(f); }
if (session) setInterval(() => { if (files.some((f) => !f.uploaded && f.dataUrl)) uploadPending().catch(() => {}); }, 15_000);
/** The file's content, fetched from the workspace when this browser lacks it. */
export async function fileBlob(id?: string | null): Promise<Blob | null> {
  if (id && !getFile(id)) await bringAbout([], [id]).catch(() => {}); // filed long ago
  const f = getFile(id); if (!f) return null;
  if (f.dataUrl) return toBlob(f.dataUrl, f.type);
  if (!session) return null;
  const bytes = await api<Uint8Array>('GET', `/workspace/blobs/${f.blobId || f.id}`).catch(() => null);
  return bytes ? new Blob([bytes as BlobPart], { type: f.type }) : null;
}
/** List a file the workspace already stores (a signed PDF). */
export function addRemoteFile(f: { id: string; name: string; type: string; size: number; blobId: string }): StoredFile {
  const have = getFile(f.id); if (have) return have;
  const rec: StoredFile = { ...f, dataUrl: '', at: new Date().toISOString(), persisted: true, uploaded: true };
  files.unshift(rec); emit(); return rec;
}
const emit = () => { persist(); listeners.forEach((l) => l()); };

export function useFiles() {
  const [, force] = React.useReducer((x) => x + 1, 0);
  React.useEffect(() => { listeners.add(force); return () => { listeners.delete(force); }; }, []);
  return files;
}
export const listFiles = () => files;
export const getFile = (id?: string | null) => (id ? files.find((f) => f.id === id) : undefined);

/** Read a File into the store. Resolves with the stored record. */
export function saveFile(file: File): Promise<StoredFile> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error);
    reader.onload = () => {
      const rec: StoredFile = { id: uid(), name: file.name, type: file.type || 'application/octet-stream', size: file.size, dataUrl: String(reader.result), at: new Date().toISOString(), persisted: file.size <= MAX_PERSIST_BYTES };
      files.unshift(rec);
      emit();
      upload(rec).catch(() => { /* retried */ });
      resolve(rec);
    };
    reader.readAsDataURL(file);
  });
}

export function removeFile(id: string) { const i = files.findIndex((f) => f.id === id); if (i >= 0) { files.splice(i, 1); emit(); } }

/** Open a stored file in a new tab via a Blob URL (data URLs are blocked for
    top-level navigation in Chromium; blob URLs render PDFs/images natively). */
export function openFile(id?: string | null): boolean {
  const f = getFile(id); if (!f && !(session && id)) return false;
  if (!f?.dataUrl) {
    // open the tab now (browsers block it later) and fill it when the file arrives
    const w = window.open('', '_blank');
    fileBlob(id).then((b) => { if (!b) { w?.close(); return; } const url = URL.createObjectURL(b); if (w) w.location.href = url; else window.open(url, '_blank'); setTimeout(() => URL.revokeObjectURL(url), 60_000); });
    return true;
  }
  try {
    const [head, b64] = f.dataUrl.split(',');
    const mime = /data:(.*?);/.exec(head)?.[1] || f.type;
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
    window.open(url, '_blank');
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    return true;
  } catch { return false; }
}

/** One-shot hidden file picker; calls back with the stored record. */
export function pickAndSave(accept: string, cb: (f: StoredFile) => void, onError?: (msg: string) => void) {
  const input = document.createElement('input');
  input.type = 'file';
  if (accept) input.accept = accept;
  input.onchange = async () => {
    const file = input.files?.[0];
    if (!file) return;
    try { const rec = await saveFile(file); cb(rec); }
    catch { onError?.('Could not read that file'); }
  };
  input.click();
}

export function fmtSize(bytes: number) { if (bytes < 1024) return bytes + ' B'; if (bytes < 1048576) return (bytes / 1024).toFixed(0) + ' KB'; return (bytes / 1048576).toFixed(1) + ' MB'; }
