import type * as v from 'valibot';
import type {
  ClaimSchema,
  CONFIDENCES,
  FactCheckRequestSchema,
  LANGUAGES,
  PendingRequestSchema,
  ProviderResponseSchema,
  SettingsSchema,
  SOURCE_ROLES,
  SOURCE_TIERS,
  SourceSchema,
  STANCES,
  STATEMENT_KINDS,
  VERDICTS,
} from './schema';

export type Verdict = (typeof VERDICTS)[number];
export type Confidence = (typeof CONFIDENCES)[number];
export type StatementKind = (typeof STATEMENT_KINDS)[number];
export type SourceTier = (typeof SOURCE_TIERS)[number];
export type SourceRole = (typeof SOURCE_ROLES)[number];
export type Stance = (typeof STANCES)[number];
export type Language = (typeof LANGUAGES)[number];

export type ProviderSource = v.InferOutput<typeof SourceSchema>;
export type ProviderClaim = v.InferOutput<typeof ClaimSchema>;
export type ProviderResponse = v.InferOutput<typeof ProviderResponseSchema>;
export type FactCheckRequest = v.InferOutput<typeof FactCheckRequestSchema>;
export type Settings = v.InferOutput<typeof SettingsSchema>;
export type PendingRequest = v.InferOutput<typeof PendingRequestSchema>;

/** Automatiska anmärkningar från de deterministiska kontrollerna. */
export type SystemNote =
  | 'KIND_NOT_CHECKABLE'
  | 'NO_USABLE_SOURCES'
  | 'NO_INDEPENDENT_SUPPORT'
  | 'NOT_CORROBORATED'
  | 'NO_CONTEXT_SOURCE'
  | 'SOURCES_CONFLICT'
  | 'SINGLE_SOURCE'
  | 'UNDATED_SOURCES'
  | 'STALE_SOURCES'
  | 'NO_CONFIRMED_TIER'
  | 'CLAIM_REPHRASED'
  | 'CLAIM_NOT_IN_SELECTION'
  | 'WORDING_REMOVED'
  | 'SOURCE_UNDATED'
  | 'SOURCE_UNAVAILABLE'
  | 'UGC_NOT_COUNTED'
  | 'PARTY_SOURCE_LIMITED'
  | 'INVALID_SOURCE_REMOVED'
  | 'SOURCES_TRIMMED'
  | 'EXPLANATION_TRIMMED'
  | 'PERSONAL_JUDGEMENT_REJECTED'
  | 'CONFIDENCE_LOWERED'
  | 'VERDICT_ADJUSTED';

export interface CheckedSource extends Omit<ProviderSource, 'url' | 'quote' | 'updatedAt'> {
  url: string;
  hostname: string;
  quote: string | null;
  updatedAt: string | null;
  /** Om källan får räknas som bärande underlag för slutsatsen. */
  carrying: boolean;
}

export interface CheckedClaim {
  id: string;
  claim: string;
  kind: StatementKind;
  verdict: Verdict;
  /** Providerns ursprungliga etikett om de automatiska kontrollerna ändrade den. */
  originalVerdict: Verdict | null;
  explanation: string;
  supporting: string[];
  contradicting: string[];
  uncertainties: string[];
  sources: CheckedSource[];
  confidence: Confidence;
  confidenceReason: string;
  details: string | null;
  systemNotes: SystemNote[];
}

export type ResultNote =
  | { code: 'INPUT_TRUNCATED'; originalLength: number; analyzedLength: number }
  | { code: 'CLAIMS_TRIMMED'; shown: number; total: number }
  | { code: 'INJECTION_SUSPECTED' }
  | { code: 'NO_CLAIMS' }
  | { code: 'PROVIDER_NOTE'; text: string };

export interface FactCheckResult {
  /** När kontrollen genomfördes (tilläggets egen klocka). */
  checkedAt: string;
  provider: { id: string; name: string; synthetic: boolean };
  language: Language;
  claims: CheckedClaim[];
  notes: ResultNote[];
}

export type FactCheckErrorCode =
  | 'EMPTY_INPUT'
  | 'ABORTED'
  | 'TIMEOUT'
  | 'NETWORK'
  | 'RATE_LIMITED'
  | 'HTTP_ERROR'
  | 'INVALID_RESPONSE'
  | 'TOO_LARGE'
  | 'CONFIG'
  | 'FORBIDDEN'
  | 'UPSTREAM'
  | 'REFUSED'
  | 'INTERNAL';

export type FactCheckOutcome =
  { ok: true; result: FactCheckResult } | { ok: false; error: { code: FactCheckErrorCode; status?: number } };
