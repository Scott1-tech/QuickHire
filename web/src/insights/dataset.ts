/* Pure Dataset builder: raw store snapshots → Dataset (facts + optional example
   history). Used by the live collector and by tests. */
import { RECRUITERS } from '../pipes/stages';
import { THRESHOLDS } from './config';
import { exampleFacts } from './example';
import { buildFacts, mergeFacts } from './facts';
import type { Dataset, Facts } from './types';
import { startOfDay } from './util';

export interface RawData {
  leads: any[]; leadStages: any[]; drivers: any[]; envelopes: any[]; tasks: any[]; messages: any[]; phoneHistory: any[];
  phone?: Dataset['phone'];
}

/* Example history is deterministic per calendar day — generate it once per day. */
let exCache: { day: number; facts: Facts } | null = null;
export function exampleFor(now: number): Facts {
  const day = startOfDay(now);
  if (!exCache || exCache.day !== day) exCache = { day, facts: exampleFacts(now) };
  return exCache.facts;
}

export function makeDataset(raw: RawData, opts: { now?: number; exampleHistory?: boolean } = {}): Dataset {
  const now = opts.now ?? Date.now();
  const exampleHistory = opts.exampleHistory ?? true;
  const real = buildFacts(raw, THRESHOLDS.calls.smsReplyWindowHours);
  return {
    now, leads: raw.leads || [], leadStages: raw.leadStages || [], drivers: raw.drivers || [], envelopes: raw.envelopes || [],
    tasks: raw.tasks || [], messages: raw.messages || [], phoneHistory: raw.phoneHistory || [],
    phone: raw.phone || { mode: 'demo', status: 'off' }, recruiters: RECRUITERS,
    facts: exampleHistory ? mergeFacts(real, exampleFor(now)) : real, exampleHistory,
  };
}
