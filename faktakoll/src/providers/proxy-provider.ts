import { LIMITS } from '../core/limits';
import { ProxyErrorSchema, validate } from '../core/schema';
import type { FactCheckRequest } from '../core/types';
import { parseLoopbackOrigin } from '../core/url';
import { ProviderError, type FactCheckProvider, type ProviderErrorCode } from './provider';

const PROXY_CODES: Record<string, ProviderErrorCode> = {
  FORBIDDEN_ORIGIN: 'FORBIDDEN',
  RATE_LIMITED: 'RATE_LIMITED',
  UPSTREAM_TIMEOUT: 'TIMEOUT',
  UPSTREAM_ERROR: 'UPSTREAM',
  UPSTREAM_INVALID: 'INVALID_RESPONSE',
  NOT_CONFIGURED: 'CONFIG',
  REFUSED: 'REFUSED',
};

/** Läser svarskroppen med ett hårt tak så att ett jättesvar inte fyller minnet. */
async function readLimited(response: Response, maxBytes: number): Promise<string> {
  const declared = Number(response.headers.get('content-length') ?? '0');
  if (declared > maxBytes) throw new ProviderError('TOO_LARGE');
  const body = response.body;
  if (!body) return '';
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw new ProviderError('TOO_LARGE');
    }
    chunks.push(value);
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(merged);
}

/**
 * Talar med den lokala proxyn. Skickar exakt FactCheckRequest – ingenting annat –
 * utan kakor, utan referrer och utan att följa omdirigeringar.
 * Inga API-nycklar finns eller hanteras här; de ligger bara hos proxyn.
 */
export class ProxyProvider implements FactCheckProvider {
  readonly id = 'proxy';
  readonly local = false;

  constructor(
    private readonly baseUrl: string,
    private readonly fetchImpl: typeof fetch = (input, init) => fetch(input, init),
  ) {}

  async check(request: FactCheckRequest, options: { signal: AbortSignal }): Promise<unknown> {
    const origin = parseLoopbackOrigin(this.baseUrl);
    if (!origin) throw new ProviderError('CONFIG');

    let response: Response;
    try {
      response = await this.fetchImpl(`${origin}/v1/fact-check`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(request),
        signal: options.signal,
        credentials: 'omit',
        cache: 'no-store',
        redirect: 'error',
        referrerPolicy: 'no-referrer',
        mode: 'cors',
      });
    } catch {
      if (options.signal.aborted) throw new ProviderError('ABORTED');
      throw new ProviderError('NETWORK');
    }

    let text: string;
    try {
      text = await readLimited(response, LIMITS.maxResponseBytes);
    } catch (error) {
      if (error instanceof ProviderError) throw error;
      if (options.signal.aborted) throw new ProviderError('ABORTED');
      throw new ProviderError('NETWORK');
    }

    if (!response.ok) {
      let code: ProviderErrorCode = response.status === 429 ? 'RATE_LIMITED' : 'HTTP_ERROR';
      try {
        const parsed = validate(ProxyErrorSchema, JSON.parse(text));
        if (parsed) code = PROXY_CODES[parsed.error.code] ?? code;
      } catch {
        // Felkroppen var inte JSON – behåll den generiska koden.
      }
      throw new ProviderError(code, response.status);
    }

    const contentType = response.headers.get('content-type') ?? '';
    if (!contentType.toLowerCase().startsWith('application/json')) {
      throw new ProviderError('INVALID_RESPONSE');
    }
    try {
      return JSON.parse(text) as unknown;
    } catch {
      throw new ProviderError('INVALID_RESPONSE');
    }
  }
}
