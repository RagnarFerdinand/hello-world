/** Fasta gränser. Alla externa data kapas eller avvisas enligt dessa. */
export const LIMITS = {
  /** Högsta antal tecken av markeringen som analyseras och skickas. */
  maxInputChars: 5000,
  /** Hård gräns för vad service workern alls tar emot från högerklicksmenyn. */
  maxStoredSelectionChars: 20000,
  maxClaims: 12,
  maxSourcesPerClaim: 8,
  maxExplanationWords: 120,
  maxListItems: 6,
  maxUrlLength: 2048,
  /** Högsta storlek på ett svar från proxyn. */
  maxResponseBytes: 512 * 1024,
  /** En väntande markering som inte hämtats inom denna tid kastas. */
  pendingMaxAgeMs: 120_000,
  defaultTimeoutSeconds: 180,
  minTimeoutSeconds: 5,
  maxTimeoutSeconds: 300,
} as const;

export const SCHEMA_VERSION = 1;
export const PENDING_KEY = 'pendingRequest';
export const SETTINGS_KEY = 'settings';
