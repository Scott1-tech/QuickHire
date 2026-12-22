import { beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ team: vi.fn(), saveTeam: vi.fn(), convertLead: vi.fn(), leadPipeline: vi.fn(), leadStages: vi.fn(), saveLeadBoard: vi.fn(), saveLeadStages: vi.fn() }));
vi.mock('../comms/api', () => ({ api, bg: () => {} }));

const rita = { id: 'a', name: 'Rita Real', role: 'Recruiter', active: true };
const al = { id: 'b', name: 'Al Away', role: 'Manager', active: false };
beforeEach(() => {
  localStorage.clear(); vi.resetModules(); Object.values(api).forEach((f) => f.mockReset());
  api.team.mockResolvedValue({ rev: 1, members: [rita, al] });
  api.saveTeam.mockImplementation(async (rev: number, members: any[]) => ({ rev: rev + 1, members }));
});

describe('team', () => {
  it('starts with nobody made up', async () => {
    const t = await import('./store'); expect(t.team.members).toEqual([]); expect(t.meName()).toBe('Team member');
  });

  it('adds, renames and removes people, and refuses two with the same name', async () => {
    const t = await import('./store'); await t.loadTeam();
    expect(await t.addMember('  rita  real ', 'Recruiter')).toMatch(/already on the team/);
    expect(await t.addMember('Al Away', 'Recruiter')).toBe(''); // the other Al left
    expect(await t.editMember('b', { active: true })).toMatch(/already on the team/);
    expect(await t.editMember('a', { active: false })).toBe('');
    expect(t.activeMembers().map((m) => m.name)).toEqual(['Al Away']); expect(t.member('a')?.name).toBe('Rita Real');
  });

  it('keeps the old list and says so when saving fails', async () => {
    const t = await import('./store'); await t.loadTeam();
    api.saveTeam.mockRejectedValueOnce(new Error('PUT /team → 500'));
    expect(await t.addMember('New Ned', 'Recruiter')).toMatch(/couldn't be saved/); expect(t.team.members).toHaveLength(2);
    api.saveTeam.mockRejectedValueOnce(new Error('PUT /team → 409')); api.team.mockResolvedValue({ rev: 5, members: [rita] });
    expect(await t.addMember('New Ned', 'Recruiter')).toMatch(/same time/); expect(t.team.members).toEqual([rita]);
  });

  it('forgets who I am once I am removed', async () => {
    const t = await import('./store'); await t.loadTeam(); t.setMe('a'); expect(t.meName()).toBe('Rita Real');
    await t.editMember('a', { active: false }); expect(t.meId()).toBe('');
  });

  it('gives an unassigned lead to whoever contacts it first, and records their name', async () => {
    const t = await import('./store'); const { store, svc } = await import('../recruit/store'); await t.loadTeam();
    svc.addLead({ name: 'Lee Lead', phone: '+1 512-555-0199' }); const l = store.leads[0]; expect(l.ownerId).toBe('');
    l.ownerId = 'NP'; // an old sample employee
    svc.logComm(l.id, { channel: 'call', direction: 'outbound' }); expect(l.ownerId).toBe('NP'); // nobody picked yet
    t.setMe('a'); svc.logComm(l.id, { channel: 'call', direction: 'inbound' }); expect(l.ownerId).toBe('NP');
    svc.logComm(l.id, { channel: 'call', direction: 'outbound' }); expect(l.ownerId).toBe('a'); expect(l.activities[0].user).toBe('Rita Real');
  });
});
