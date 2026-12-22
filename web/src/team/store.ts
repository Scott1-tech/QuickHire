/* The team (shared through the server) and who is using this browser.
   There are no logins, so "me" is only a name for the record, not a permission. */
import React from 'react';
import { api } from '../comms/api';

export type Member = { id: string; name: string; role: string; active: boolean };
export const ROLES = ['Recruiter', 'Manager', 'Admin'];

const TEAM = 'qh_team_v1'; const ME = 'qh_me';
const read = (k: string) => { try { return localStorage.getItem(k) || ''; } catch { return ''; } };
const write = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* private window */ } };
function cached(): Member[] { try { const m = JSON.parse(read(TEAM)); return Array.isArray(m) ? m : []; } catch { return []; } }

/** `rev` is null until the server has answered; the list is a saved copy until then. */
export const team = { members: cached(), rev: null as number | null, meId: read(ME) };

const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
export const onTeamChange = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export function useTeam() {
  const [, force] = React.useReducer((x: number) => x + 1, 0);
  React.useEffect(() => onTeamChange(force), []);
  return team;
}

export const member = (id?: string) => team.members.find((m) => m.id === id);
export const activeMembers = () => team.members.filter((m) => m.active);
/** The person using this browser, or undefined until someone is picked. */
export const me = () => { const m = member(team.meId); return m?.active ? m : undefined; };
export const meId = () => me()?.id || '';
export const meName = () => me()?.name || 'Team member';
export function setMe(id: string) { team.meId = id; write(ME, id); emit(); }
export const initials = (name?: string) => (name || '?').split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
/** Choices for an "assigned to" menu. Keeps showing someone who left if they still have the work. */
export function memberOptions(current?: string) {
  const now = member(current);
  return [{ value: '', label: 'Unassigned' }, ...activeMembers().map((m) => ({ value: m.id, label: m.name })), ...(now && !now.active ? [{ value: now.id, label: `${now.name} (left)` }] : [])];
}

function adopt(r: { rev: number; members: Member[] }) { team.rev = r.rev; team.members = r.members; write(TEAM, JSON.stringify(r.members)); emit(); }
export async function loadTeam(): Promise<boolean> {
  try { const r = await api.team(); if (team.rev === null || r.rev > team.rev) adopt(r); return true; } catch { return false; }
}
/** Returns an error message, or '' when saved. The list only changes once the server has it. */
async function save(members: Member[]): Promise<string> {
  if (team.rev === null && !await loadTeam()) return "The team couldn't be reached. Check your connection and try again.";
  try { adopt(await api.saveTeam(team.rev!, members)); return ''; } catch (e: any) {
    if (!/ 409$/.test(e?.message || '')) return "That couldn't be saved. Try again.";
    await loadTeam(); return 'A teammate changed the team at the same time. Please make your change again.';
  }
}
const clash = (name: string, id = '') => activeMembers().some((m) => m.id !== id && m.name.toLowerCase() === name.toLowerCase());
const tidy = (name: string) => name.trim().replace(/\s+/g, ' ');

export async function addMember(name: string, role: string): Promise<string> {
  const n = tidy(name); if (!n) return 'Enter a name.';
  if (team.rev === null) await loadTeam();
  if (clash(n)) return `${n} is already on the team. Add a last name or initial to tell them apart.`;
  return save([...team.members, { id: `m_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`, name: n, role, active: true }]);
}
export async function editMember(id: string, patch: Partial<Pick<Member, 'name' | 'role' | 'active'>>): Promise<string> {
  const m = { ...member(id)!, ...patch }; m.name = tidy(m.name);
  if (!m.name) return 'Enter a name.';
  if (m.active && clash(m.name, id)) return `${m.name} is already on the team. Add a last name or initial to tell them apart.`;
  return save(team.members.map((x) => (x.id === id ? m : x)));
}
