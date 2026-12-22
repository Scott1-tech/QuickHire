/* Shared types for the Insights module. Facts are the normalised, store-agnostic
   rows every metric and rule reads; `example: true` marks synthetic baseline
   history (never presented as real — the UI labels it "Example data"). */
import type { QualityLabel } from '../recruit/quality';
import type { Severity, Category } from './config';

export type RecordKind = 'lead' | 'driver' | 'envelope' | 'recruiter' | 'source' | 'task';
export interface RecordRef { kind: RecordKind; id: string; name: string; example?: boolean; detail?: string }

export type ActionKind =
  | 'createTasks' | 'reassign' | 'smsDrafts' | 'call' | 'esignRemind' | 'requestDocs'
  | 'openRecord' | 'setNextSteps' | 'notifyOwners' | 'openSettings' | 'advance' | 'markAtRisk';

export interface SuggestedFix { label: string; actionKind: ActionKind; params: Record<string, any>; hint?: string }

export interface Issue {
  /** Stable across evaluations: `${ruleId}:${scope}`. */
  id: string;
  ruleId: string;
  severity: Severity;
  category: Category;
  title: string;
  /** Numbers + the comparison they are measured against. */
  evidence: string[];
  affected: RecordRef[];
  impact: string;
  suggestedFix: SuggestedFix;
  moreFixes?: SuggestedFix[];
  /** Recruiter the issue belongs to (for the owner filter), if any. */
  ownerId?: string | null;
  /** Evidence relies on example baseline history. */
  example?: boolean;
  /** Changes when the underlying data changes (drives ignore suppression). */
  fingerprint: string;
  firstSeenAt: string;
}

/* ───────── facts ───────── */
export interface LeadFact {
  id: string; name: string; createdAt: number; source: string; ownerId: string;
  state: string; carrier: string; position: string;
  firstContactMin: number | null; reached: boolean; qualified: boolean; converted: boolean; convertedAt: number | null; lost: boolean;
  /** Missing on example history, which has no driver details to rate. */
  quality?: QualityLabel;
  example: boolean;
}
export interface HireFact {
  id: string; name: string; at: number; recruiterId: string; source: string; carrier: string; position: string; state: string;
  daysToHire: number | null; example: boolean; recordId?: string;
}
export interface OfferFact { id: string; at: number; recruiterId: string; accepted: boolean; example: boolean }
export type CallOutcome = 'connected' | 'no_answer' | 'voicemail' | 'missed' | 'wrong_number' | 'not_interested' | 'other';
export interface CallFact {
  id: string; at: number; direction: 'inbound' | 'outbound'; recruiterId: string; outcome: CallOutcome;
  talkSec: number; noted: boolean; notes: string;
  recordKind: 'lead' | 'driver' | null; recordId: string | null; name: string; number: string;
  source: string; carrier: string; position: string; state: string;
  /** Where the fact came from (dedup + evidence). */
  origin: 'phone' | 'lead' | 'driver' | 'comms' | 'example';
  example: boolean;
}
export interface SmsFact {
  id: string; at: number; direction: 'inbound' | 'outbound'; recruiterId: string; recordId: string | null; name: string;
  failed: boolean; replied: boolean; example: boolean;
}
export interface NoteFact { id: string; at: number; recruiterId: string; recordId: string | null; text: string; example: boolean }
export interface TaskFact { id: string; title: string; assignee: string; due: string | null; status: string; related: string | null; tags: string[]; doneAt: number | null; example: boolean }

export interface Facts {
  leads: LeadFact[]; hires: HireFact[]; offers: OfferFact[]; calls: CallFact[]; sms: SmsFact[]; notes: NoteFact[]; tasks: TaskFact[];
}

/** Everything the rules and metrics read. Built by collect.ts from the live
    stores (or by tests from plain objects). */
export interface Dataset {
  now: number;
  leads: any[];
  leadStages: any[];
  drivers: any[];
  envelopes: any[];
  /** Workspace tasks (seed + pushed), deduplicated by id. */
  tasks: any[];
  /** Raw comms messages (SMS / calls / voicemails / notes). */
  messages: any[];
  /** In-app phone history (newest first). */
  phoneHistory: any[];
  phone: { mode: 'demo' | 'ringcentral'; status: string; error?: string };
  recruiters: { id: string; name: string }[];
  facts: Facts;
  /** True when example baseline history is blended into the facts. */
  exampleHistory: boolean;
}

export type { Severity, Category };
