/**
 * Scheman för språkmodellens strukturerade svar: dels JSON Schema som skickas
 * till API:t, dels valibot-scheman som proxyn själv validerar mot. Modellens
 * svar används aldrig utan att ha passerat valideringen.
 */
import * as v from 'valibot';
import { CONFIDENCES, SOURCE_ROLES, SOURCE_TIERS, STANCES, STATEMENT_KINDS } from '../../src/core/schema';

export const ASSESSABLE_VERDICTS = [
  'BELAGT',
  'DELVIS_BELAGT',
  'MISSVISANDE_UTAN_SAMMANHANG',
  'MOTSAGS_AV_KALLOR',
  'OBESTYRKT',
  'OTILLRACKLIGT_UNDERLAG',
] as const;

const text = (max: number, min = 0): v.GenericSchema<string> =>
  v.pipe(v.string(), v.minLength(min), v.maxLength(max));

export const DiscoverySchema = v.object({
  claims: v.pipe(
    v.array(
      v.object({
        claim: text(600, 1),
        kind: v.picklist(STATEMENT_KINDS),
        urls: v.pipe(v.array(text(2048)), v.maxLength(12)),
      }),
    ),
    v.maxLength(20),
  ),
});
export type Discovery = v.InferOutput<typeof DiscoverySchema>;

export const AssessmentSchema = v.object({
  assessments: v.pipe(
    v.array(
      v.object({
        id: text(20, 1),
        verdict: v.picklist(ASSESSABLE_VERDICTS),
        explanation: text(2000, 1),
        supporting: v.pipe(v.array(text(600)), v.maxLength(12)),
        contradicting: v.pipe(v.array(text(600)), v.maxLength(12)),
        uncertainties: v.pipe(v.array(text(600)), v.maxLength(12)),
        confidence: v.picklist(CONFIDENCES),
        confidenceReason: text(600, 1),
        sources: v.pipe(
          v.array(
            v.object({
              ref: text(20, 1),
              stance: v.picklist(STANCES),
              quote: text(600),
              tier: v.picklist(SOURCE_TIERS),
              role: v.picklist(SOURCE_ROLES),
              userGenerated: v.boolean(),
            }),
          ),
          v.maxLength(20),
        ),
      }),
    ),
    v.maxLength(20),
  ),
});
export type Assessment = v.InferOutput<typeof AssessmentSchema>;

type JsonSchema = Record<string, unknown>;
const str: JsonSchema = { type: 'string' };
const strings: JsonSchema = { type: 'array', items: str };
const oneOf = (values: readonly string[]): JsonSchema => ({ type: 'string', enum: [...values] });

/** Indataschema för verktyget report_candidates (steg 1). */
export const DISCOVERY_JSON_SCHEMA: JsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['claims'],
  properties: {
    claims: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['claim', 'kind', 'urls'],
        properties: {
          claim: str,
          kind: oneOf(STATEMENT_KINDS),
          urls: strings,
        },
      },
    },
  },
};

/** Utdataschema för bedömningen (steg 3). */
export const ASSESSMENT_JSON_SCHEMA: JsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['assessments'],
  properties: {
    assessments: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: [
          'id',
          'verdict',
          'explanation',
          'supporting',
          'contradicting',
          'uncertainties',
          'confidence',
          'confidenceReason',
          'sources',
        ],
        properties: {
          id: str,
          verdict: oneOf(ASSESSABLE_VERDICTS),
          explanation: str,
          supporting: strings,
          contradicting: strings,
          uncertainties: strings,
          confidence: oneOf(CONFIDENCES),
          confidenceReason: str,
          sources: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['ref', 'stance', 'quote', 'tier', 'role', 'userGenerated'],
              properties: {
                ref: str,
                stance: oneOf(STANCES),
                quote: str,
                tier: oneOf(SOURCE_TIERS),
                role: oneOf(SOURCE_ROLES),
                userGenerated: { type: 'boolean' },
              },
            },
          },
        },
      },
    },
  },
};
