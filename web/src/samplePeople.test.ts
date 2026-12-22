import { beforeEach, describe, expect, it, vi } from 'vitest';
import { isSamplePerson } from './samplePeople';

const sample = { id: 's', name: 'Marcus Bell', email: 'marcus.bell@example.com', phone: '+1 469-555-0188', activities: [] };
const real = { id: 'r', name: 'Marcus Bell', email: 'marcus@realmail.com', phone: '2', activities: [] };

const agreement = (id: string, history: number) => ({ id, documentKeys: ['mvr_consent'], recipients: [{ name: 'Robert Johnson', email: 'robert.johnson@example.com' }], audit: Array(history).fill({}) });

beforeEach(() => { localStorage.clear(); vi.resetModules(); });

describe('sample drivers', () => {
  it('never matches a real driver who shares a name or got an automatic address', () => {
    expect(isSamplePerson(sample)).toBe(true);
    expect(isSamplePerson(real)).toBe(false);
    expect(isSamplePerson({ email: 'robert.johnson@example.com', phone: '(512) 555-0100' })).toBe(false);
    expect(isSamplePerson({ email: 'robert.johnson@example.com', phone: '' })).toBe(false);
    expect(isSamplePerson({ email: 'james.wilson@example.com', phone: '(555) 010-0000' })).toBe(true);
  });

  it('a new browser starts empty', async () => {
    expect((await import('./recruit/store')).store.leads).toEqual([]);
    const hire = (await import('./hire/store')).store;
    expect(hire.drivers).toEqual([]);
    expect(hire.carriers.length).toBeGreaterThan(0);
    expect((await import('./esign/store')).store.envelopes).toEqual([]);
  });

  it('saved samples go, real people and settings stay', async () => {
    localStorage.setItem('qh_recruit_v1', JSON.stringify({ leads: [sample, real] }));
    localStorage.setItem('qh_hire_v1', JSON.stringify({ drivers: [{ ...sample, assignedTruckId: 't1' }], carriers: [{ id: 'mine', name: 'My Carrier' }], trucks: [{ id: 't1', status: 'Assigned' }, { id: 't2', status: 'Shop' }] }));
    localStorage.setItem('qh_esign_v1', JSON.stringify({ envelopes: [agreement('e1', 1), agreement('e2', 2)], packages: [{ id: 'p' }] }));
    expect((await import('./recruit/store')).store.leads.map((l: any) => l.id)).toEqual(['r']);
    const hire = (await import('./hire/store')).store;
    expect(hire.drivers).toEqual([]);
    expect(hire.carriers).toEqual([{ id: 'mine', name: 'My Carrier' }]);
    expect(hire.trucks.map((t: any) => t.status)).toEqual(['Available', 'Shop']);
    const esign = (await import('./esign/store')).store;
    expect(esign.envelopes.map((e: any) => e.id)).toEqual(['e2']);
    expect(esign.packages).toEqual([{ id: 'p' }]);
  });

  it('a driver added by hand gets no invented records', async () => {
    const { svc } = await import('./hire/store');
    const d = svc.addDriver({ name: 'Real Rita', phone: '', email: '', carrier: 'GRAND ONE LLC', position: 'Company Driver' });
    expect(d.documents.every((x: any) => x.status === 'missing')).toBe(true);
    expect(d.steps.every((x: any) => x.status === 'not_started')).toBe(true);
    expect(d.medicalCard).toBe('missing');
  });
});
