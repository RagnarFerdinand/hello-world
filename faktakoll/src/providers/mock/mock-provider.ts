import { LIMITS, SCHEMA_VERSION } from '../../core/limits';
import type { FactCheckRequest, Language, ProviderClaim, ProviderResponse } from '../../core/types';
import { ProviderError, type FactCheckProvider } from '../provider';
import { classifySentence } from './classify';
import { FIXTURES, fixtureClaim, nonFactualClaim, unknownClaim } from './fixtures';
import { normalizeForMatch, splitSentences } from './segment';

const TRIMMED: Record<Language, (total: number, shown: number) => string> = {
  sv: (total, shown) => `Texten innehöll ${total} uttalanden. Endast de första ${shown} har granskats.`,
  en: (total, shown) => `The text contained ${total} statements. Only the first ${shown} were checked.`,
};

/** Ren funktion: samma text ger alltid samma svar (utom hämtningstiden). */
export function buildMockResponse(text: string, language: Language, now: Date): ProviderResponse {
  const retrievedAt = now.toISOString();
  const claims: ProviderClaim[] = [];
  // En lång text kan innehålla hundratals meningar. Bara de första granskas,
  // och det sägs tydligt i svaret.
  const sentences = splitSentences(text);
  const checked = sentences.slice(0, LIMITS.maxClaims);

  for (const sentence of checked) {
    const normalized = normalizeForMatch(sentence);
    const kind = classifySentence(normalized, sentence);
    // En instruktionsliknande mening är alltid bara text – den får aldrig
    // matcha testdata eller påverka andra meningars bedömning.
    if (kind === 'INSTRUKTION') {
      claims.push(nonFactualClaim(kind, sentence, language));
      continue;
    }
    let matched = false;
    for (const fixture of FIXTURES) {
      for (const pattern of fixture.patterns) {
        const match = pattern.exec(normalized);
        if (match) {
          claims.push(fixtureClaim(fixture.resolve(match), sentence, language, retrievedAt));
          matched = true;
          break;
        }
      }
      if (matched) break;
    }
    if (matched) continue;
    claims.push(
      kind === 'SAKPASTAENDE' ? unknownClaim(sentence, language) : nonFactualClaim(kind, sentence, language),
    );
  }

  return {
    schemaVersion: SCHEMA_VERSION,
    provider: { id: 'mock', name: 'Demoläge', synthetic: true },
    claims,
    ...(sentences.length > checked.length
      ? { notes: [TRIMMED[language](sentences.length, checked.length)] }
      : {}),
  };
}

function delay(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new ProviderError('ABORTED'));
      return;
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(new ProviderError('ABORTED'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * Demoläge utan nätverk och utan API-nyckel. Arbetar helt lokalt mot
 * syntetiska testdata (se fixtures.ts). Ingenting lämnar datorn.
 */
export class MockProvider implements FactCheckProvider {
  readonly id = 'mock';
  readonly local = true;

  constructor(private readonly options: { delayMs?: number; now?: () => Date } = {}) {}

  async check(request: FactCheckRequest, options: { signal: AbortSignal }): Promise<unknown> {
    await delay(this.options.delayMs ?? 200, options.signal);
    return buildMockResponse(request.text, request.language, (this.options.now ?? (() => new Date()))());
  }
}
