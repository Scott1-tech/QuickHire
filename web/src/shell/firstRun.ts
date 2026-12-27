/* What a new shared workspace contains. Runs once, for the owner, then the
   page reloads and everything comes back from the server. */
import { session } from './session';
import { clearLocalData, uploadAll } from './sync';
import { DATA_KEYS, SLICES } from './slices';
import { disk } from './disk';

/** The example team never signs in, so its work goes to the owner. */
export function handOver(text: string, me: { name: string; code: string; email: string }): string {
  const s = (v: string) => JSON.stringify(v).slice(1, -1);
  return text
    .replace(/Nina Patel|Dana Reed|Sam Pike/g, () => s(me.name))
    .replace(/nina\.patel@quickhire\.app|dana\.reed@grandone\.example|sam\.pike@dtnational\.example/g, () => s(me.email))
    .replace(/"(NP|DR|SP)"/g, () => JSON.stringify(me.code));
}

/** Starter templates name the example carriers; a contract must name the real one. */
export function ownCompany(text: string, company: string): string {
  const c = JSON.stringify(company).slice(1, -1);
  return text.replace(/(GRAND ONE LLC|DT NATIONAL) — (?=Company|Owner)/g, '').replace(/DT National Representative/g, 'Carrier Representative').replace(/GRAND ONE LLC|DT NATIONAL( TRANSPORTATION LLC)?/g, () => c);
}

export async function prepareWorkspace(kind: 'empty' | 'examples' | 'keep') {
  if (kind !== 'keep') clearLocalData();
  else for (const { key } of SLICES) { const raw = localStorage.getItem(key); if (raw) disk.setItem(key, raw); }
  // importing the stores fills in whatever is missing with the examples
  await import('../pipes/service');
  const esign = await import('../esign/store');
  const { loadTasks, saveTasks } = await import('../tasks/persist');
  await import('../shell/store');
  saveTasks(loadTasks());
  window.dispatchEvent(new Event('qh:flush'));

  if (kind === 'keep') {
    const { getBlob, listBlobIds, uploadBlob } = await import('../esign/blobs');
    for (const id of await listBlobIds()) { const b = await getBlob(id); if (b) await uploadBlob(id, b.bytes, b.type); }
    const { uploadPending } = await import('./files');
    await uploadPending();
  }
  if (kind === 'empty') {
    const edit = (key: string, f: (v: any) => any) => disk.setItem(key, JSON.stringify(f(JSON.parse(disk.getItem(key) || '{}'))));
    edit('qh_recruit_v1', (v) => ({ ...v, leads: [] }));
    edit('qh_hire_v1', (v) => ({ ...v, drivers: [], trucks: [], carriers: [{ ...v.carriers?.[0], id: 'c1', name: session!.company, dot: '', mc: '', address: '', phone: '', dba: '', contact: '', email: '', insurance: [], forms: [], notes: '', activities: [] }] }));
    edit('qh_esign_v2', (v) => JSON.parse(ownCompany(JSON.stringify({ ...v, envelopes: [], notifications: [] }), session!.company)));
    edit('qh_shell_v1', () => ({ notifications: [], activities: [], records: [] }));
    disk.setItem('qh_tasks_v1', '[]');
  }
  void esign;
  for (const key of DATA_KEYS) { const at = SLICES.some((s) => s.key === key) ? disk : localStorage; const raw = at.getItem(key); if (raw) at.setItem(key, handOver(raw, session!.user)); }
  await uploadAll();
  clearLocalData();
}
