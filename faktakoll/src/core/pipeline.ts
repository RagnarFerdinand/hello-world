import { applyEvidenceRules } from './guardrails';
import { detectInjection } from './injection';
import { LIMITS, SCHEMA_VERSION } from './limits';
import { findCategoricalWording, findPersonalJudgements } from './neutrality';
import { ProviderResponseSchema, validate } from './schema';
import { capLength, cleanInline, prepareInput } from './text';
import type { FactCheckErrorCode, FactCheckOutcome, FactCheckRequest, Language, ResultNote } from './types';
import { ProviderError, type FactCheckProvider } from '../providers/provider';

export interface RunOptions {
  /** Språk för svaret. */
  language: Language;
  /** Användarens avbrytsignal. */
  signal?: AbortSignal;
  /**
   * Markeringens längd innan något kapats. Anges när texten redan har kortats
   * på vägen hit, så att användaren ändå får veta hur mycket som inte granskats.
   */
  originalLength?: number;
  timeoutMs?: number;
  now?: () => Date;
  newId?: () => string;
}

function randomId(): string {
  return globalThis.crypto.randomUUID();
}

function fail(code: FactCheckErrorCode, status?: number): FactCheckOutcome {
  return status === undefined ? { ok: false, error: { code } } : { ok: false, error: { code, status } };
}

/**
 * Hela flödet för en granskning:
 * förbered text → fråga providern → validera svaret mot schemat →
 * tillämpa evidensreglerna → returnera ett resultat som är säkert att visa.
 * Funktionen kastar aldrig; alla fel blir en felkod.
 */
export async function runFactCheck(
  rawText: unknown,
  provider: FactCheckProvider,
  options: RunOptions,
): Promise<FactCheckOutcome> {
  const now = options.now ?? (() => new Date());
  const input = prepareInput(rawText);
  if (!input) return fail('EMPTY_INPUT');

  const request: FactCheckRequest = {
    schemaVersion: SCHEMA_VERSION,
    requestId: (options.newId ?? randomId)(),
    text: input.text,
    language: options.language,
  };

  const timeoutMs = options.timeoutMs ?? LIMITS.defaultTimeoutSeconds * 1000;
  const timeout = AbortSignal.timeout(timeoutMs);
  const user = options.signal;
  const signal = user ? AbortSignal.any([user, timeout]) : timeout;
  if (user?.aborted) return fail('ABORTED');

  let raw: unknown;
  try {
    // Kapplöpning mot signalen så att även en provider som ignorerar den avbryts.
    raw = await new Promise<unknown>((resolve, reject) => {
      const onAbort = (): void => reject(new ProviderError(user?.aborted ? 'ABORTED' : 'TIMEOUT'));
      signal.addEventListener('abort', onAbort, { once: true });
      provider
        .check(request, { signal })
        .then(resolve, reject)
        .finally(() => {
          signal.removeEventListener('abort', onAbort);
        });
    });
  } catch (error) {
    if (user?.aborted) return fail('ABORTED');
    if (timeout.aborted) return fail('TIMEOUT');
    if (error instanceof ProviderError) return fail(error.code, error.status);
    return fail('INTERNAL');
  }

  const response = validate(ProviderResponseSchema, raw);
  if (!response) return fail('INVALID_RESPONSE');

  const notes: ResultNote[] = [];
  const originalLength = Math.max(input.originalLength, options.originalLength ?? 0);
  if (originalLength > input.analyzedLength) {
    notes.push({ code: 'INPUT_TRUNCATED', originalLength, analyzedLength: input.analyzedLength });
  }
  if (detectInjection(input.text)) notes.push({ code: 'INJECTION_SUSPECTED' });

  const checkedAt = now();
  const total = response.claims.length;
  const claims = response.claims.slice(0, LIMITS.maxClaims).map((claim, index) => ({
    id: `p${index + 1}`,
    ...applyEvidenceRules(claim, checkedAt, input.text),
  }));
  if (total > claims.length) notes.push({ code: 'CLAIMS_TRIMMED', shown: claims.length, total });
  if (claims.length === 0) notes.push({ code: 'NO_CLAIMS' });
  for (const note of response.notes ?? []) {
    const text = capLength(cleanInline(note), 300);
    // Samma regler för leverantörens anmärkningar som för övrig fritext.
    if (text === '') continue;
    if (findPersonalJudgements([text], input.text).length > 0) continue;
    if (findCategoricalWording([text], input.text).length > 0) continue;
    notes.push({ code: 'PROVIDER_NOTE', text });
  }

  return {
    ok: true,
    result: {
      checkedAt: checkedAt.toISOString(),
      provider: {
        id: capLength(cleanInline(response.provider.id), 60),
        name: capLength(cleanInline(response.provider.name), 100),
        synthetic: response.provider.synthetic,
      },
      language: options.language,
      claims,
      notes,
    },
  };
}
