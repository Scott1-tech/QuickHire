/* Who is signed in. Boot.tsx puts the session on `window` before the app is
   imported, so these are plain constants for the life of the page. Without a
   server (static preview, tests) the example team is used. */
import React from 'react';

export interface Member { id: string; email: string; name: string; code: string; role: 'owner' | 'manager' | 'recruiter'; status: 'active' | 'invited' | 'disabled' }
export interface Session { user: Member; team: Member[]; company: string; email?: boolean; sms?: boolean; operator?: boolean }

const DEMO: Member[] = [
  { id: 'u_np', code: 'NP', name: 'Nina Patel', email: 'nina.patel@quickhire.app', role: 'owner', status: 'active' },
  { id: 'u_dr', code: 'DR', name: 'Dana Reed', email: 'dana.reed@grandone.example', role: 'recruiter', status: 'active' },
  { id: 'u_sp', code: 'SP', name: 'Sam Pike', email: 'sam.pike@dtnational.example', role: 'manager', status: 'active' },
];

export const session: Session | null = (typeof window !== 'undefined' && (window as any).__QH_SESSION) || null;
/** True on the page a recipient opens from their email: nothing is kept on their device. */
export const signerPage = typeof window !== 'undefined' && !!(window as any).__QH_SIGNER;

const user = session?.user || DEMO[0];
export const MY_ID = user.code;
export const MY_NAME = user.name;
export const MY_EMAIL = user.email;
export const MY_ROLE = user.role;
export const COMPANY = session?.company || 'GRAND ONE LLC';
export const isManager = user.role !== 'recruiter';

/** Everyone ever on the team (for names on old records). */
export const EVERYONE: Member[] = [...(session?.team || DEMO)];
/** People work can be given to. Mutated in place so every importer stays current. */
export const TEAM: { id: string; name: string; role: string }[] = [];
const listeners = new Set<() => void>();
export function setTeam(list: Member[]) {
  EVERYONE.splice(0, EVERYONE.length, ...list);
  TEAM.splice(0, TEAM.length, ...list.filter((m) => m.status !== 'disabled').map((m) => ({ id: m.code, name: m.name || m.email, role: m.role })));
  listeners.forEach((l) => l());
}
setTeam(EVERYONE.slice());
export function useTeam() {
  const [, force] = React.useReducer((x) => x + 1, 0);
  React.useEffect(() => { listeners.add(force); return () => { listeners.delete(force); }; }, []);
  return EVERYONE;
}
export const memberName = (code: string) => EVERYONE.find((m) => m.code === code)?.name;

export class ApiError extends Error { status: number; body: any; constructor(status: number, body: any) { super(body?.error || body?.detail || `Request failed (${status})`); this.status = status; this.body = body || {}; } }
export async function api<T = any>(method: string, path: string, body?: any, init: RequestInit = {}): Promise<T> {
  const raw = body instanceof Blob || body instanceof Uint8Array;
  const res = await fetch('/api' + path, {
    method, credentials: 'same-origin', ...init,
    headers: { ...(body !== undefined && !raw ? { 'Content-Type': 'application/json' } : {}), ...(init.headers || {}) },
    body: body === undefined ? undefined : raw ? (body as BodyInit) : JSON.stringify(body),
  });
  const type = res.headers.get('content-type') || '';
  const data: any = type.includes('json') ? await res.json().catch(() => null) : null;
  if (!res.ok) throw new ApiError(res.status, data);
  return (type.includes('json') ? data : new Uint8Array(await res.arrayBuffer())) as T;
}
