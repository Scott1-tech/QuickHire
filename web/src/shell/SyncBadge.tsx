/* Says nothing while everything is saved; speaks up when it is not. */
import React from 'react';
import { api, session } from './session';
import { clearLocalData, pushNow, useSyncState } from './sync';

export async function signOut() {
  window.dispatchEvent(new Event('qh:flush'));
  await pushNow();
  try { await api('POST', '/auth/logout', {}); } catch { /* the cookie may already be gone */ }
  clearLocalData(); // nothing about drivers stays on a shared computer
  try { indexedDB.deleteDatabase('qh_esign_blobs'); } catch { /* ignore */ }
  sessionStorage.setItem('qh_signing_out', '1');
  location.href = '/app/';
}
const TEXT = { offline: 'Offline. Changes are kept on this device', signed_out: 'You were signed out. Sign in again', error: 'Some changes could not be saved' } as const;
export function SyncBadge() {
  const { status, problem } = useSyncState();
  if (!session || status === 'saved' || status === 'saving') return null;
  return <button type="button" data-sync={status} title={problem || TEXT[status]} onClick={() => { if (status === 'signed_out') location.reload(); }} style={{ flex: 'none', height: 32, padding: '0 12px', border: 0, borderRadius: 99, background: '#FFF1E0', color: '#7A4100', fontSize: 12.5, fontWeight: 600, fontFamily: 'inherit', cursor: status === 'signed_out' ? 'pointer' : 'default', whiteSpace: 'nowrap' }}>{TEXT[status]}</button>;
}
