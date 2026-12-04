import * as v from 'valibot';
import { parseIso } from './dates';
import { LIMITS, SCHEMA_VERSION } from './limits';
import { parseLoopbackOrigin } from './url';

/**
 * Validerar okänd data mot ett schema. Returnerar null om datan inte följer
 * schemat – anroparen avgör vad som då händer, men datan används aldrig.
 * (valibot använder varken eval eller new Function.)
 */
export function validate<TSchema extends v.GenericSchema>(
  schema: TSchema,
  data: unknown,
): v.InferOutput<TSchema> | null {
  const result = v.safeParse(schema, data);
  return result.success ? result.output : null;
}

const text = (max: number, min = 0): v.GenericSchema<string> =>
  v.pipe(v.string(), v.minLength(min), v.maxLength(max));

export const VERDICTS = [
  'BELAGT',
  'DELVIS_BELAGT',
  'MISSVISANDE_UTAN_SAMMANHANG',
  'MOTSAGS_AV_KALLOR',
  'OBESTYRKT',
  'OTILLRACKLIGT_UNDERLAG',
  'INTE_KONTROLLERBART',
] as const;
export const CONFIDENCES = ['HOG', 'MEDEL', 'LAG'] as const;
export const STATEMENT_KINDS = ['SAKPASTAENDE', 'ASIKT', 'VARDERING', 'FORUTSAGELSE', 'RETORIK'] as const;
/** Källtyper i prioritetsordning (lägst index = högst prioritet). */
export const SOURCE_TIERS = [
  'LAG_MYNDIGHET_DOMSTOL',
  'OFFICIELL_STATISTIK',
  'VETENSKAP',
  'PRIMARDOKUMENT',
  'FAKTAGRANSKARE',
  'JOURNALISTIK',
  'OVRIGT',
] as const;
export const SOURCE_ROLES = ['PRIMARKALLA', 'OBEROENDE_VERIFIERING', 'PARTSKALLA'] as const;
export const ACCESS_STATUSES = ['OPPNAD', 'EJ_TILLGANGLIG'] as const;
export const STANCES = ['STODER', 'MOTSAGER', 'NYANSERAR'] as const;
export const LANGUAGES = ['sv', 'en'] as const;

const isoDateOrDateTime = v.pipe(
  v.string(),
  v.maxLength(40),
  v.check((value) => parseIso(value) !== null, 'ogiltigt ISO-datum'),
);
const isoDateTime = v.pipe(
  v.string(),
  v.maxLength(40),
  v.check((value) => value.includes('T') && parseIso(value) !== null, 'ogiltig ISO-tidsstämpel'),
);
const requestId = v.pipe(v.string(), v.regex(/^[a-zA-Z0-9-]{8,64}$/));

export const SourceSchema = v.object({
  title: text(300, 1),
  /** Organisation eller författare. */
  publisher: text(200, 1),
  publishedAt: v.nullable(isoDateOrDateTime),
  updatedAt: v.optional(v.nullable(isoDateOrDateTime)),
  /** Valideras separat – en ogiltig adress fäller källan, inte hela svaret. */
  url: text(LIMITS.maxUrlLength, 1),
  retrievedAt: isoDateTime,
  tier: v.picklist(SOURCE_TIERS),
  role: v.picklist(SOURCE_ROLES),
  accessStatus: v.picklist(ACCESS_STATUSES),
  stance: v.picklist(STANCES),
  /** Blogg, sociala medier eller annat användargenererat innehåll. */
  userGenerated: v.boolean(),
  /** Kort ordagrant utdrag ur den öppnade sidan. */
  quote: v.optional(v.nullable(text(600))),
});

const textList = v.pipe(v.array(text(600)), v.maxLength(12));

export const ClaimSchema = v.object({
  claim: text(1000, 1),
  kind: v.picklist(STATEMENT_KINDS),
  verdict: v.picklist(VERDICTS),
  explanation: text(2000, 1),
  supporting: textList,
  contradicting: textList,
  uncertainties: textList,
  sources: v.pipe(v.array(SourceSchema), v.maxLength(20)),
  confidence: v.picklist(CONFIDENCES),
  confidenceReason: text(600, 1),
  details: v.optional(v.nullable(text(4000))),
});

/** Svar från en provider (mock eller proxy). Okända fält tas bort. */
export const ProviderResponseSchema = v.object({
  schemaVersion: v.literal(SCHEMA_VERSION),
  provider: v.object({
    id: text(60, 1),
    name: text(100, 1),
    /** Sant om underlaget är syntetiska testdata. */
    synthetic: v.boolean(),
  }),
  claims: v.pipe(v.array(ClaimSchema), v.maxLength(50)),
  notes: v.optional(v.pipe(v.array(text(400)), v.maxLength(10))),
});

/**
 * Det enda som lämnar tillägget i proxyläge. Strikt: okända fält avvisas,
 * så att ingenting utöver den markerade texten kan följa med av misstag.
 */
export const FactCheckRequestSchema = v.strictObject({
  schemaVersion: v.literal(SCHEMA_VERSION),
  requestId,
  text: text(LIMITS.maxInputChars, 1),
  /** Språk för svaret. */
  language: v.picklist(LANGUAGES),
});

export const SettingsSchema = v.object({
  providerMode: v.optional(v.picklist(['mock', 'proxy']), 'mock'),
  proxyUrl: v.optional(
    v.pipe(
      v.string(),
      v.maxLength(200),
      v.check(
        (value) => parseLoopbackOrigin(value) !== null,
        'endast http://127.0.0.1 eller http://localhost',
      ),
    ),
    'http://127.0.0.1:8787',
  ),
  confirmBeforeSend: v.optional(v.boolean(), true),
  timeoutSeconds: v.optional(
    v.pipe(
      v.number(),
      v.integer(),
      v.minValue(LIMITS.minTimeoutSeconds),
      v.maxValue(LIMITS.maxTimeoutSeconds),
    ),
    LIMITS.defaultTimeoutSeconds,
  ),
  display: v.optional(v.picklist(['sidepanel', 'window']), 'sidepanel'),
  uiLanguage: v.optional(v.picklist(LANGUAGES), 'sv'),
});

export const PendingRequestSchema = v.object({
  id: requestId,
  text: text(LIMITS.maxStoredSelectionChars),
  /** Antal tecken i den ursprungliga markeringen (före hård kapning). */
  originalLength: v.pipe(v.number(), v.integer(), v.minValue(0)),
  createdAt: v.pipe(v.number(), v.integer(), v.minValue(0)),
  target: v.picklist(['sidepanel', 'window']),
  windowId: v.nullable(v.pipe(v.number(), v.integer())),
});

export const ProxyErrorSchema = v.object({
  error: v.object({ code: text(40) }),
});

export const HealthSchema = v.object({
  status: v.literal('ok'),
  service: v.literal('faktakoll-proxy'),
  schemaVersion: v.literal(SCHEMA_VERSION),
  backend: text(60),
});
