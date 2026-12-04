/** Låtsasdelar för proxyns tester: språkmodell och sidhämtare utan nätverk. */
import type { FailedPage, FetchedPage, FetchFailure, OpenedPage, PageFetcher } from '../../proxy/fetcher';
import type { AssessmentInput, DiscoveryInput, DiscoveryOutput, LlmBackend } from '../../proxy/llm/backend';
import type { PipelineConfig } from '../../proxy/pipeline';

export const PIPELINE: PipelineConfig = {
  maxClaims: 8,
  maxPagesPerClaim: 3,
  maxPagesTotal: 10,
  excerptChars: 6000,
  authorityDomains: [],
  sourceUrlPolicy: 'search-results',
};

export const RETRIEVED = '2026-12-04T09:59:30.000Z';

export function opened(url: string, text: string, extra: Partial<OpenedPage> = {}): OpenedPage {
  const hostname = new URL(url).hostname;
  return {
    ok: true,
    requestedUrl: url,
    url,
    hostname,
    title: `Sidtitel hos ${hostname}`,
    siteName: `Utgivare ${hostname}`,
    publishedAt: '2024-02-01',
    updatedAt: null,
    text,
    retrievedAt: RETRIEVED,
    ...extra,
  };
}

export function failed(url: string, reason: FetchFailure, status?: number): FailedPage {
  return {
    ok: false,
    requestedUrl: url,
    url,
    hostname: new URL(url).hostname,
    reason,
    ...(status === undefined ? {} : { status }),
    retrievedAt: RETRIEVED,
  };
}

export interface FakeFetcher extends PageFetcher {
  requested: string[];
}

export function fakeFetcher(pages: Record<string, FetchedPage>): FakeFetcher {
  const requested: string[] = [];
  return {
    requested,
    fetch(url, { signal }) {
      requested.push(url);
      if (signal.aborted) return Promise.reject(new Error('aborted'));
      return Promise.resolve(pages[url] ?? failed(url, 'NETWORK'));
    },
  };
}

type Scripted<I, O> = O | ((input: I, signal: AbortSignal) => O | Promise<O>);

export interface FakeBackend extends LlmBackend {
  discoverInputs: DiscoveryInput[];
  assessInputs: AssessmentInput[];
}

export function fakeBackend(script: {
  discover: Scripted<DiscoveryInput, DiscoveryOutput>;
  /** Ett färdigt svar (vilket JSON-värde som helst, även trasigt) eller en funktion. */
  assess?: Scripted<AssessmentInput, object | string | number | boolean | null>;
}): FakeBackend {
  const discoverInputs: DiscoveryInput[] = [];
  const assessInputs: AssessmentInput[] = [];
  return {
    id: 'fake',
    discoverInputs,
    assessInputs,
    async discover(input, { signal }) {
      discoverInputs.push(input);
      return typeof script.discover === 'function' ? script.discover(input, signal) : script.discover;
    },
    async assess(input, { signal }) {
      assessInputs.push(input);
      if (script.assess === undefined) throw new Error('bedömningssteget skulle inte ha anropats');
      return typeof script.assess === 'function'
        ? (script.assess as (input: AssessmentInput, signal: AbortSignal) => unknown)(input, signal)
        : script.assess;
    },
  };
}

/** Sökfasens svar: uttalanden med kandidatadresser; alla adresser räknas som sökträffar. */
export function discovery(
  claims: Array<{ claim: string; kind?: string; urls?: string[] }>,
  searchResultUrls?: string[],
): DiscoveryOutput {
  const full = claims.map((item) => ({
    claim: item.claim,
    kind: item.kind ?? 'SAKPASTAENDE',
    urls: item.urls ?? [],
  }));
  return {
    candidates: { claims: full },
    searchResultUrls: searchResultUrls ?? full.flatMap((item) => item.urls),
  };
}

export function cite(
  ref: string,
  quote: string,
  extra: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    ref,
    stance: 'STODER',
    quote,
    tier: 'JOURNALISTIK',
    role: 'OBEROENDE_VERIFIERING',
    userGenerated: false,
    ...extra,
  };
}

export function assessment(id: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id,
    verdict: 'BELAGT',
    explanation: 'Båda källorna anger samma uppgift som påståendet.',
    supporting: ['Två av varandra oberoende sidor anger uppgiften.'],
    contradicting: [],
    uncertainties: [],
    confidence: 'HOG',
    confidenceReason: 'Två oberoende, daterade källor anger uppgiften direkt.',
    sources: [],
    ...extra,
  };
}
