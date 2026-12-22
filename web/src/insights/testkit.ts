/* Fixtures for the Insights unit tests (plain objects, no stores). */
import { LEAD_DEFAULT_STAGES, LEAD_STAGE, HIRING_STAGE, ACTIVE_STAGE } from '../pipes/stages';
import { makeDataset, type RawData } from './dataset';
import type { CallFact, Dataset, LeadFact, SmsFact } from './types';

export const NOW = Date.UTC(2026, 10, 27, 15, 0, 0);
export const MIN = 6e4, HOUR = 36e5, DAY = 864e5;
export const ago = (ms: number) => new Date(NOW - ms).toISOString();
export const STAGES = LEAD_DEFAULT_STAGES.map(([name, maxDays, outcome], i) => ({ id: 's' + i, name, order: i, maxDays, disabled: false, terminal: !!outcome, outcome }));
const DOCS = ['Driver Application', 'CDL Front', 'CDL Back', 'Medical Card', 'MVR', 'PSP Report', 'Clearinghouse Consent', 'Drug Test Consent', 'Background Check Authorization', 'W-9', 'Offer Letter', 'Driver Agreement'];

let n = 0;
export function lead(over: any = {}) {
  n++;
  return {
    id: `l${n}`, name: `Lead ${n}`, phone: `+1 469-555-${String(1000 + n).slice(-4)}`, email: `lead${n}@example.com`, location: 'Dallas, TX', source: 'website', ownerId: 'NP',
    stageName: LEAD_STAGE.CONTACTED, createdAt: ago(2 * HOUR), stageSince: ago(HOUR), activities: [], consent: { status: 'in', doNotContact: false },
    nextAction: { title: 'Call', due: ago(-DAY), status: 'open' }, screening: {}, documents: [], licenseType: 'Class A', experienceYears: 3, carrier: 'GRAND ONE LLC', ...over,
  };
}
export function driver(over: any = {}) {
  n++;
  return {
    id: `d${n}`, name: `Driver ${n}`, phone: `(469) 555-${String(2000 + n).slice(-4)}`, email: `driver${n}@example.com`, carrier: 'GRAND ONE LLC', ownerName: 'Nina Patel', cdlClass: 'A',
    lifecycle: 'hiring', stage: HIRING_STAGE.DOCS, stageSince: ago(DAY), appliedAt: ago(2 * DAY), drugTest: 'passed', clearinghouse: 'clear', medicalCard: 'valid',
    application: { submitted: false }, documents: DOCS.map((name) => ({ key: name, name, required: true, status: 'collected', exp: null })), activities: [], checkIns: [], tenures: [],
    nextStep: { title: 'Next', due: ago(-DAY), status: 'open' }, ...over,
  };
}
export const activeDriver = (over: any = {}) => driver({ lifecycle: 'active', stage: HIRING_STAGE.HIRED, activeStage: ACTIVE_STAGE.ACTIVE, activeSince: ago(10 * DAY), hireDate: ago(200 * DAY), truckNo: '101', ...over });

export function ds(over: Partial<RawData> = {}, opts: { exampleHistory?: boolean } = {}): Dataset {
  return makeDataset({ leads: [], leadStages: STAGES, drivers: [], envelopes: [], tasks: [], messages: [], phoneHistory: [], phone: { mode: 'ringcentral', status: 'ready' }, ...over }, { now: NOW, exampleHistory: opts.exampleHistory ?? false });
}

/* fact builders for trend rules */
export const callF = (o: Partial<CallFact>): CallFact => ({ id: 'c' + (n++), at: NOW - DAY, direction: 'outbound', recruiterId: 'NP', outcome: 'connected', talkSec: 200, noted: true, notes: 'note', recordKind: null, recordId: null, name: '', number: '', source: 'website', carrier: 'GRAND ONE LLC', position: 'Company Driver', state: 'TX', origin: 'example', example: false, ...o });
export const leadF = (o: Partial<LeadFact>): LeadFact => ({ id: 'lf' + (n++), name: 'L', createdAt: NOW - DAY, source: 'website', ownerId: 'NP', state: 'TX', carrier: 'GRAND ONE LLC', position: 'Company Driver', firstContactMin: 5, reached: true, qualified: false, converted: false, convertedAt: null, lost: false, example: false, ...o });
export const smsF = (o: Partial<SmsFact>): SmsFact => ({ id: 's' + (n++), at: NOW - DAY, direction: 'outbound', recruiterId: 'NP', recordId: null, name: '', failed: false, replied: false, example: false, ...o });
/** `count` items spread evenly over [from, to) ms ago, `hit` of them matching. */
export function spread<T>(count: number, fromAgo: number, toAgo: number, make: (at: number, i: number) => T): T[] {
  return Array.from({ length: count }, (_, i) => make(NOW - fromAgo + ((i + 0.5) / count) * (fromAgo - toAgo), i));
}
