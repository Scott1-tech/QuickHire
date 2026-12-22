import { beforeEach, describe, expect, it } from 'vitest';
import { buildPipes, checklistFor, nextStageOf, openStages, titleOf, dueBucket, matchesFilters } from './lifecycle';
import { addFunnel, addStage, dropStage, editStage, reorderStage, setConfig, stageKey, stageTitle } from './config';
import * as S from './service';
import { store as rStore, svc as rSvc } from '../recruit/store';
import { store as hStore, svc as hSvc } from '../hire/store';
import { normalizeHiringStage } from './stages';

const names = (id: 'leads' | 'hiring' | 'active') => openStages(S.pipeDef(id)).map((s) => titleOf(s));
const open = (id: 'leads' | 'hiring' | 'active') => S.pipeDef(id).stages.filter((s) => !s.final);
beforeEach(() => setConfig({}));

describe('customized pipelines', () => {
  it('leaves everything as it was when nothing is customized', () => { expect(names('hiring')).toEqual(['Application', 'Docs & checks', 'Offer & e-sign', 'Orientation', 'Hired']); });
  it('renames a stage without losing its rules', () => {
    editStage('hiring', open('hiring'), 'Docs & checks', { title: 'Paperwork' });
    expect(names('hiring')[1]).toBe('Paperwork'); expect(stageTitle('Docs & checks')).toBe('Paperwork'); expect(stageKey('Paperwork')).toBe('Docs & checks');
    expect(checklistFor('hiring', openStages(S.pipeDef('hiring'))[1].name, { documents: [] }).length).toBeGreaterThan(3);
  });
  it('adds, reorders and removes stages', () => {
    const key = addStage('hiring', open('hiring'), 'Application', 'Phone interview', '#FF6B00');
    expect(names('hiring')[1]).toBe('Phone interview'); expect(nextStageOf(S.pipeDef('hiring'), 'Application')).toBe(key);
    expect(normalizeHiringStage(key)).toBe(key); expect(normalizeHiringStage('Something else')).toBe('Application');
    hStore.drivers = hStore.drivers.filter((d: any) => d.stage !== 'Orientation'); // an occupied stage stays visible
    reorderStage('hiring', open('hiring'), key, null); expect(names('hiring').slice(-1)[0]).toBe('Phone interview');
    dropStage('hiring', open('hiring'), key); dropStage('hiring', open('hiring'), 'Orientation');
    expect(names('hiring')).toEqual(['Application', 'Docs & checks', 'Offer & e-sign', 'Hired']);
    editStage('hiring', S.pipeDef('hiring').stages.filter((s) => !s.final), 'Orientation', { hidden: false }); expect(names('hiring')).toContain('Orientation');
  });
  it('never reuses a stage name as a key', () => { const a = addStage('leads', open('leads'), null, 'Hired', '#000000'); expect(a).toBe('Hired 2'); expect(titleOf(openStages(S.pipeDef('leads'))[0])).toBe('Hired'); });
  it('moves people out when their stage is removed, and undo restores both', () => {
    const l = (rSvc.addLead({ name: 'Stage Tester', phone: '9725550001', stageName: 'Contacted' }) as any).lead || rStore.leads[0];
    const inside = S.recordsIn('leads').filter((r) => r.stageName === 'Contacted').length; const def = S.pipeDef('leads');
    expect(S.deleteStage(def, 'Contacted').ok).toBe(false);
    const res = S.deleteStage(def, 'Contacted', 'Qualified'); expect(res.ok).toBe(true); expect(rSvc.lead(l.id).stageName).toBe('Qualified'); expect(names('leads')).not.toContain('Contacted');
    res.undo!.undo(); expect(S.recordsIn('leads').filter((r) => r.stageName === 'Contacted').length).toBe(inside); expect(names('leads')).toContain('Contacted');
  });
  it('shows a hidden stage again while an automatic move puts someone in it', () => {
    dropStage('hiring', open('hiring'), 'Orientation'); const d = hSvc.addDriver({ name: 'Auto Moved', phone: '9725550002' }, 'Orientation');
    expect(names('hiring')).toContain('Orientation'); hSvc.remove(d.id); 
  });
  it('keeps extra pipelines separate from Leads', () => {
    const id = addFunnel('Owner-operators', [{ title: 'New', color: '#007AFF' }, { title: 'Lease', color: '#34C759' }]); const l = rStore.leads.find((x: any) => !x.archived && !x.convertedTo);
    S.moveToFunnel(l.id, id); expect(S.recordsIn('leads', id).map((x) => x.id)).toEqual([l.id]); expect(S.recordsIn('leads').some((x) => x.id === l.id)).toBe(false);
    expect(buildPipes(rStore.stages).leads.stages.some((s) => s.name === l.stageName)).toBe(true); // still counted as open
    S.deleteFunnel(id); expect(S.recordsIn('leads').some((x) => x.id === l.id)).toBe(true); expect(l.stageName).toBe('New lead');
  });
  it('starts a new driver with nothing on file', () => {
    const d = hSvc.addDriver({ name: 'Real Person', phone: '9725550003' });
    expect(d.documents.some((x: any) => x.status === 'collected')).toBe(false); expect(d.steps.every((x: any) => x.status === 'not_started')).toBe(true); expect(d.medicalCard).toBe('missing'); expect(d.experienceYears).toBeNull();
    hStore.drivers = hStore.drivers.filter((x: any) => x.id !== d.id);
  });
  it('counts due by calendar day', () => {
    const now = +new Date('2026-05-05T17:00:00'); const at = (s: string) => new Date(s).toISOString();
    expect([dueBucket(at('2026-05-05T09:00:00'), now), dueBucket(at('2026-05-04T23:00:00'), now), dueBucket(at('2026-05-06T01:00:00'), now)]).toEqual(['today', 'overdue', 'later']);
    const def = S.pipeDef('leads'); const r = { name: 'x', stageName: 'New lead', nextAction: { title: 'Call', due: at('2026-05-04T09:00:00'), status: 'open' } };
    expect(matchesFilters(def, r, { overdue: true }, now)).toBe(true); expect(matchesFilters(def, r, { today: true }, now)).toBe(false);
  });
});
