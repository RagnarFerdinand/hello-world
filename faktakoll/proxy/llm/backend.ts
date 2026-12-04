/**
 * Utbytbar språkmodellskoppling. Proxyns pipeline känner bara till detta
 * gränssnitt; allt modellen returnerar är OVALIDERAD data (unknown) som
 * pipelinen validerar mot scheman och kontrollerar mot de hämtade sidorna.
 */
import type { Language } from '../../src/core/types';

export type BackendErrorCode =
  | 'ABORTED'
  | 'REFUSED'
  | 'RATE_LIMITED'
  | 'NOT_CONFIGURED'
  | 'UPSTREAM_TIMEOUT'
  | 'UPSTREAM_ERROR'
  | 'UPSTREAM_INVALID';

export class BackendError extends Error {
  constructor(readonly code: BackendErrorCode) {
    // Meddelandet innehåller aldrig användartext eller svar från modellen.
    super(`backend:${code}`);
    this.name = 'BackendError';
  }
}

export interface DiscoveryInput {
  text: string;
  language: Language;
}

export interface DiscoveryOutput {
  /** Modellens förslag: påståenden och kandidatadresser. Ovaliderat. */
  candidates: unknown;
  /** Adresser som webbsökningen faktiskt returnerade (inte modellens ord). */
  searchResultUrls: string[];
}

export interface AssessmentPage {
  /** Proxyns egen referens, t.ex. "c1-s2". Modellen hänvisar till den. */
  ref: string;
  url: string;
  hostname: string;
  title: string;
  siteName: string;
  publishedAt: string | null;
  /** Utdrag ur sidans text, valt av proxyn. Opålitlig data. */
  excerpt: string;
}

export interface AssessmentInput {
  language: Language;
  today: string;
  claims: Array<{ id: string; claim: string; pages: AssessmentPage[] }>;
}

export interface LlmBackend {
  readonly id: string;
  /** Steg 1: hitta påståenden och sök efter möjliga källor. */
  discover(input: DiscoveryInput, options: { signal: AbortSignal }): Promise<DiscoveryOutput>;
  /** Steg 3: bedöm påståendena enbart utifrån de sidor proxyn har öppnat. */
  assess(input: AssessmentInput, options: { signal: AbortSignal }): Promise<unknown>;
}
