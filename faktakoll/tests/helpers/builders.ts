import { SCHEMA_VERSION } from '../../src/core/limits';
import type { ProviderClaim, ProviderResponse, ProviderSource } from '../../src/core/types';
import type { FactCheckProvider } from '../../src/providers/provider';

export const NOW = new Date('2026-12-04T10:00:00.000Z');
export const now = (): Date => new Date(NOW);

let counter = 0;

/** En öppnad, daterad, oberoende källa på en egen domän. Syntetisk. */
export function source(overrides: Partial<ProviderSource> = {}): ProviderSource {
  counter += 1;
  return {
    title: `Syntetisk källa ${counter}`,
    publisher: `Utgivare ${counter}`,
    publishedAt: '2024-02-01',
    // Varje källa får en egen registrerbar domän (.example är reserverad för test).
    url: `https://kalla-${counter}.example/sida`,
    retrievedAt: '2026-12-04T09:59:00.000Z',
    tier: 'OFFICIELL_STATISTIK',
    role: 'OBEROENDE_VERIFIERING',
    accessStatus: 'OPPNAD',
    stance: 'STODER',
    userGenerated: false,
    // Varje källa har ett eget utdrag: två källor med exakt samma utdrag räknas som en.
    quote: `Ett ordagrant utdrag ur den syntetiska källan nummer ${counter}.`,
    ...overrides,
  };
}

export function claim(overrides: Partial<ProviderClaim> = {}): ProviderClaim {
  return {
    // Samma text som SV.correct i tests/fixtures/samples.ts: ett påstående ska
    // stå ordagrant i den markerade texten.
    claim: 'Exempelköpings kommun hade 52 300 invånare vid utgången av 2023.',
    kind: 'SAKPASTAENDE',
    verdict: 'BELAGT',
    explanation: 'Källorna anger samma uppgift som påståendet.',
    supporting: ['Två av varandra oberoende källor anger uppgiften.'],
    contradicting: [],
    uncertainties: [],
    sources: [source(), source()],
    confidence: 'HOG',
    confidenceReason: 'Två oberoende, daterade källor.',
    details: null,
    ...overrides,
  };
}

export function response(
  claims: ProviderClaim[],
  overrides: Partial<ProviderResponse> = {},
): ProviderResponse {
  return {
    schemaVersion: SCHEMA_VERSION,
    provider: { id: 'test', name: 'Testprovider', synthetic: true },
    claims,
    ...overrides,
  };
}

/** Provider som returnerar exakt det den får – även ogiltig data. */
export function fixedProvider(data: unknown, local = true): FactCheckProvider & { calls: unknown[] } {
  const calls: unknown[] = [];
  return {
    id: 'fixed',
    local,
    calls,
    check(request) {
      calls.push(request);
      return Promise.resolve(data);
    },
  };
}
