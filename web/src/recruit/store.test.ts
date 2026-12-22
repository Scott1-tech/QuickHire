import { beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ leadPipeline: vi.fn(), saveLeadBoard: vi.fn(), convertLead: vi.fn(), dismissLead: vi.fn() }));
vi.mock('../comms/api', () => ({ api, bg: () => {} }));
import { flushRemote, hydrateRemote, store, svc } from './store';

const row = (p: any = {}) => ({ id: 'r1', name: 'Real Rita', email: 'r@ex.com', phone: '1', source: 'meta', customFields: {}, createdAt: new Date().toISOString(), subStatus: 'new_unreviewed', board: null, ...p });

beforeEach(async () => {
  await flushRemote();
  Object.values(api).forEach((f) => f.mockReset());
  api.saveLeadBoard.mockResolvedValue({ ok: true });
  store.leads = store.leads.filter((l: any) => !l.remote);
});

describe('intake leads on the board', () => {
  it('never invents missing facts, and maps the ones supplied', async () => {
    api.leadPipeline.mockResolvedValue([row(), row({ id: 'r2', customFields: { cdl_class: 'Class A', years_experience: '3-5 years', city: 'Tulsa', state: 'OK' } })]);
    await hydrateRemote();
    expect(svc.lead('r1')).toMatchObject({ location: '', licenseType: '', experienceYears: null, stageName: 'New Lead', review: true });
    expect(svc.lead('r2')).toMatchObject({ location: 'Tulsa, OK', licenseType: 'Class A', experienceYears: 3 });
    expect(api.saveLeadBoard).not.toHaveBeenCalled();
  });

  it('saves moves to the server and keeps real leads out of localStorage', async () => {
    api.leadPipeline.mockResolvedValue([row()]);
    await hydrateRemote();
    svc.moveStage('r1', 'Pre-Screening');
    await flushRemote();
    expect(api.saveLeadBoard.mock.calls[0][1]).toMatchObject({ stageName: 'Pre-Screening' });
    expect(api.saveLeadBoard.mock.calls[0][1]).not.toHaveProperty('email');
    expect(localStorage.getItem('qh_recruit_v1')).not.toContain('Real Rita');
  });

  it('keeps unsaved edits across a refresh and reports the failure', async () => {
    api.leadPipeline.mockResolvedValue([row()]);
    await hydrateRemote();
    api.saveLeadBoard.mockRejectedValue(new Error('down'));
    svc.moveStage('r1', 'Pre-Screening');
    await flushRemote();
    await hydrateRemote();
    expect(store.syncError).toBe(true);
    expect(svc.lead('r1').stageName).toBe('Pre-Screening');
    api.saveLeadBoard.mockResolvedValue({ ok: true });
    await flushRemote();
    expect(store.syncError).toBe(false);
  });

  it('shows a lead whose saved stage does not exist here', async () => {
    api.leadPipeline.mockResolvedValue([row({ board: { stageName: 'Someone else’s stage' } })]);
    await hydrateRemote();
    expect(svc.lead('r1').stageName).toBe('New Lead');
  });

  it('never sends to a Do-Not-Contact lead or with unsaved consent', async () => {
    api.leadPipeline.mockResolvedValue([row()]);
    await hydrateRemote();
    svc.setConsent('r1', 'out');
    expect(await svc.sendApplication('r1')).toMatchObject({ ok: false, blocked: true });
    svc.setConsent('r1', 'in');
    api.saveLeadBoard.mockRejectedValue(new Error('down'));
    expect((await svc.sendApplication('r1')).ok).toBe(false);
    expect(api.convertLead).not.toHaveBeenCalled();
  });
});

describe('pipeline stages', () => {
  const names = () => svc.stages().map((s: any) => s.name);
  const id = (n: string) => svc.stages().find((s: any) => s.name === n).id;

  it('adds and reorders stages, and refuses a duplicate name', () => {
    expect(svc.addStage('Road Test', { beforeId: id('Approved') }).ok).toBe(true);
    expect(names().indexOf('Road Test')).toBe(names().indexOf('Approved') - 1);
    svc.placeStage(id('Road Test'), id('Pre-Screening'));
    expect(names().indexOf('Road Test')).toBe(names().indexOf('Pre-Screening') - 1);
    expect(svc.addStage('Road Test').taken).toBe(true);
    expect(svc.renameStage(id('Road Test'), 'Approved').taken).toBe(true);
    expect(svc.removeStage(id('Road Test'))).toMatchObject({ ok: true });
  });

  it('keeps approvals working after "Approved" is renamed, and will not hide leads', () => {
    const l: any = svc.addLead({ name: 'Quick Quinn', phone: '9990001111' }).lead;
    expect(l).toMatchObject({ location: '', licenseType: '', experienceYears: null }); // nothing invented
    expect(Date.now() - +new Date(l.createdAt)).toBeLessThan(5000);
    svc.renameStage(id('Approved'), 'Cleared');
    svc.close(l.id, 'acceptable', 'ok', true);
    expect(l.stageName).toBe('Cleared');
    expect((svc.disableStage(id('Cleared')) as any).hasLeads).toBe(true);
    svc.renameStage(id('Cleared'), 'Approved');
  });

  it('reopens a closed or archived lead when it is moved back to a stage', () => {
    const l: any = svc.addLead({ name: 'Back Bea', phone: '9990002222' }).lead;
    svc.close(l.id, 'refused', 'Not interested', true);
    svc.moveStage(l.id, 'Pre-Screening');
    expect(l).toMatchObject({ stageName: 'Pre-Screening', decision: null, closeReason: null });
    svc.archive(l.id, 'No response', true);
    svc.moveStage(l.id, 'Pre-Screening');
    expect(l).toMatchObject({ stageName: 'Pre-Screening', archived: false });
  });
});
