/**
 * Proxyns inställningar läses från miljövariabler (se .env.example).
 * Hemligheter (API-nyckeln) läses aldrig här – Anthropic-klienten hämtar den
 * själv från miljön, och den skrivs aldrig ut eller skickas till tillägget.
 */
export const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'] as const;
export type Effort = (typeof EFFORTS)[number];

export interface ProxyConfig {
  port: number;
  /** Exakta ursprung (chrome-extension://<id>) som får anropa proxyn. */
  allowedOrigins: string[];
  model: string;
  effort: Effort;
  /** Låter API:t köra om en avböjd förfrågan på en reservmodell. */
  fallbacks: boolean;
  maxSearches: number;
  requestsPerMinute: number;
  /** Total tidsgräns för en granskning. */
  requestTimeoutMs: number;
  fetchTimeoutMs: number;
  maxPagesPerClaim: number;
  maxPagesTotal: number;
  /** Extra domäner som ska räknas som myndighet/officiell statistik. */
  authorityDomains: string[];
  /** 'search-results': bara adresser som sökningen faktiskt returnerade får hämtas. */
  sourceUrlPolicy: 'search-results' | 'any-public';
}

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConfigError';
  }
}

/** Formen på ett tilläggsursprung i Chromium. */
export const EXTENSION_ORIGIN = /^chrome-extension:\/\/[a-p]{32}$/;
const ORIGIN = EXTENSION_ORIGIN;
const DOMAIN = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

function integer(env: NodeJS.ProcessEnv, name: string, fallback: number, min: number, max: number): number {
  const raw = env[name];
  if (raw === undefined || raw.trim() === '') return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new ConfigError(`${name} måste vara ett heltal mellan ${min} och ${max}.`);
  }
  return value;
}

function list(env: NodeJS.ProcessEnv, name: string): string[] {
  return (env[name] ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item !== '');
}

export function loadConfig(env: NodeJS.ProcessEnv): { config: ProxyConfig; warnings: string[] } {
  const warnings: string[] = [];

  const allowedOrigins = list(env, 'ALLOWED_ORIGINS');
  for (const origin of allowedOrigins) {
    if (!ORIGIN.test(origin)) {
      throw new ConfigError(
        'ALLOWED_ORIGINS får bara innehålla exakta tilläggsursprung på formen chrome-extension://<32 tecken a–p>. Jokertecken tillåts inte.',
      );
    }
  }
  if (allowedOrigins.length === 0) {
    warnings.push(
      'ALLOWED_ORIGINS är tom: alla anrop avvisas. Kopiera tilläggets ursprung från inställningssidan till .env.',
    );
  }

  const effort = (env.ANTHROPIC_EFFORT ?? 'high').trim();
  if (!(EFFORTS as readonly string[]).includes(effort)) {
    throw new ConfigError(`ANTHROPIC_EFFORT måste vara något av: ${EFFORTS.join(', ')}.`);
  }

  const model = (env.ANTHROPIC_MODEL ?? 'claude-opus-5-5').trim();
  if (!/^[a-zA-Z0-9._:@-]{3,100}$/.test(model))
    throw new ConfigError('ANTHROPIC_MODEL har ett ogiltigt format.');

  const fallbackRaw = (env.ANTHROPIC_FALLBACKS ?? 'on').trim().toLowerCase();
  if (!['on', 'off'].includes(fallbackRaw))
    throw new ConfigError('ANTHROPIC_FALLBACKS måste vara on eller off.');

  const policy = (env.SOURCE_URL_POLICY ?? 'search-results').trim();
  if (policy !== 'search-results' && policy !== 'any-public') {
    throw new ConfigError('SOURCE_URL_POLICY måste vara search-results eller any-public.');
  }

  const authorityDomains = list(env, 'AUTHORITY_DOMAINS').map((domain) => domain.toLowerCase());
  for (const domain of authorityDomains) {
    if (!DOMAIN.test(domain))
      throw new ConfigError(`AUTHORITY_DOMAINS innehåller en ogiltig domän: ${domain}`);
  }

  return {
    config: {
      port: integer(env, 'PORT', 8787, 1024, 65535),
      allowedOrigins,
      model,
      effort: effort as Effort,
      fallbacks: fallbackRaw === 'on',
      maxSearches: integer(env, 'MAX_SEARCHES', 8, 1, 20),
      requestsPerMinute: integer(env, 'REQUESTS_PER_MINUTE', 6, 1, 120),
      requestTimeoutMs: integer(env, 'REQUEST_TIMEOUT_SECONDS', 170, 10, 600) * 1000,
      fetchTimeoutMs: integer(env, 'FETCH_TIMEOUT_SECONDS', 10, 1, 60) * 1000,
      maxPagesPerClaim: integer(env, 'MAX_PAGES_PER_CLAIM', 3, 1, 4),
      maxPagesTotal: integer(env, 'MAX_PAGES_TOTAL', 10, 1, 20),
      authorityDomains,
      sourceUrlPolicy: policy,
    },
    warnings,
  };
}
