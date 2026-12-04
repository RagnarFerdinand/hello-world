import type { FactCheckRequest } from '../core/types';

export type ProviderErrorCode =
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
  | 'REFUSED';

export class ProviderError extends Error {
  constructor(
    readonly code: ProviderErrorCode,
    readonly status?: number,
  ) {
    // Meddelandet innehåller aldrig användarens text – bara felkoden.
    super(`provider:${code}`);
    this.name = 'ProviderError';
  }
}

/**
 * Utbytbar faktagranskningstjänst.
 *
 * En provider returnerar OVALIDERAD data (unknown). Pipelinen validerar alltid
 * svaret mot schemat och tillämpar evidensreglerna, så en provider kan aldrig
 * själv avgöra vad som visas som "belagt".
 */
export interface FactCheckProvider {
  readonly id: string;
  /** Sant om ingenting lämnar användarens dator. */
  readonly local: boolean;
  check(request: FactCheckRequest, options: { signal: AbortSignal }): Promise<unknown>;
}
