/**
 * Koppling till Anthropics API via det officiella SDK:t.
 *
 * API-nyckeln hanteras enbart av SDK:t (miljövariabeln ANTHROPIC_API_KEY eller
 * en inloggning med `ant auth login`). Den läses inte av proxyns egen kod,
 * loggas aldrig och lämnar aldrig den här processen åt något annat håll än
 * till API:t.
 */
import { randomBytes } from 'node:crypto';
import Anthropic from '@anthropic-ai/sdk';
import type * as Messages from '@anthropic-ai/sdk/resources/beta/messages/messages';
import type { Effort } from '../config';
import {
  BackendError,
  type AssessmentInput,
  type DiscoveryInput,
  type DiscoveryOutput,
  type LlmBackend,
} from './backend';
import {
  assessmentSystemPrompt,
  assessmentUserMessage,
  discoverySystemPrompt,
  discoveryUserMessage,
} from './prompts';
import { ASSESSMENT_JSON_SCHEMA, DISCOVERY_JSON_SCHEMA, DiscoverySchema } from './schemas';
import { validate } from '../../src/core/schema';

type BetaMessage = Messages.BetaMessage;
type BetaMessageParam = Messages.BetaMessageParam;
type StreamParams = Parameters<Anthropic['beta']['messages']['stream']>[0];

export interface AnthropicOptions {
  model: string;
  effort: Effort;
  fallbacks: boolean;
  maxSearches: number;
  maxClaims: number;
  maxUrlsPerClaim: number;
}

const FALLBACK_BETA = 'server-side-fallback-2026-07-01';
const REPORT_TOOL = 'report_candidates';
/** Högsta antal API-anrop i sökfasen (fortsättningar och omförsök inräknade). */
const MAX_DISCOVERY_TURNS = 6;

function mapError(error: unknown, signal: AbortSignal): BackendError {
  if (error instanceof BackendError) return error;
  if (signal.aborted || error instanceof Anthropic.APIUserAbortError) return new BackendError('ABORTED');
  if (error instanceof Anthropic.APIConnectionTimeoutError) return new BackendError('UPSTREAM_TIMEOUT');
  if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) {
    return new BackendError('NOT_CONFIGURED');
  }
  if (error instanceof Anthropic.RateLimitError) return new BackendError('RATE_LIMITED');
  if (error instanceof Anthropic.APIError) return new BackendError('UPSTREAM_ERROR');
  // SDK:t saknade inloggningsuppgifter redan innan något anrop gjordes.
  if (error instanceof Anthropic.AnthropicError && /api[_ ]?key|auth/i.test(error.message)) {
    return new BackendError('NOT_CONFIGURED');
  }
  // Allt annat: svaret gick inte att tolka (t.ex. trasig JSON i ett verktygsanrop).
  return new BackendError('UPSTREAM_INVALID');
}

/** Modellens svar skickas tillbaka oförändrat när samtalet ska fortsätta. */
function assistantTurn(message: BetaMessage): BetaMessageParam {
  return { role: 'assistant', content: message.content };
}

/** Adresser ur webbsökningens egna resultatblock – inte ur modellens text. */
function collectSearchUrls(message: BetaMessage, into: Set<string>): void {
  for (const block of message.content) {
    if (block.type !== 'web_search_tool_result' || !Array.isArray(block.content)) continue;
    for (const result of block.content) {
      if (result.type === 'web_search_result' && typeof result.url === 'string') into.add(result.url);
    }
  }
}

export class AnthropicBackend implements LlmBackend {
  readonly id = 'anthropic';

  constructor(
    private readonly client: Anthropic,
    private readonly options: AnthropicOptions,
  ) {}

  private async run(params: Omit<StreamParams, 'model'>, signal: AbortSignal): Promise<BetaMessage> {
    try {
      const stream = this.client.beta.messages.stream(
        {
          ...params,
          model: this.options.model,
          // Uttryckligt, så att även modeller där tänkandet annars är avstängt resonerar.
          thinking: { type: 'adaptive' },
          ...(this.options.fallbacks ? { betas: [FALLBACK_BETA], fallbacks: 'default' as const } : {}),
        },
        { signal },
      );
      const message = await stream.finalMessage();
      // En avböjd förfrågan kan sakna giltigt innehåll – läs det aldrig.
      if (message.stop_reason === 'refusal') throw new BackendError('REFUSED');
      return message;
    } catch (error) {
      throw mapError(error, signal);
    }
  }

  async discover(input: DiscoveryInput, { signal }: { signal: AbortSignal }): Promise<DiscoveryOutput> {
    const nonce = randomBytes(12).toString('hex');
    const searchResultUrls = new Set<string>();
    const messages: BetaMessageParam[] = [{ role: 'user', content: discoveryUserMessage(input, nonce) }];
    let invalidReports = 0;

    for (let turn = 0; turn < MAX_DISCOVERY_TURNS; turn += 1) {
      const message = await this.run(
        {
          max_tokens: 16000,
          system: discoverySystemPrompt(this.options.maxClaims, this.options.maxUrlsPerClaim),
          output_config: { effort: this.options.effort },
          tools: [
            { type: 'web_search_20260209', name: 'web_search', max_uses: this.options.maxSearches },
            {
              name: REPORT_TOOL,
              description:
                'Report the statements found in the selected passage and the candidate source URLs for each factual claim. Call exactly once, when the search is finished.',
              strict: true,
              eager_input_streaming: true,
              input_schema: DISCOVERY_JSON_SCHEMA as Messages.BetaTool.InputSchema,
            },
          ],
          messages,
        },
        signal,
      );
      collectSearchUrls(message, searchResultUrls);

      // Sökverktygets serverloop nådde sin gräns: skicka tillbaka svaret så fortsätter den.
      if (message.stop_reason === 'pause_turn') {
        messages.push(assistantTurn(message));
        continue;
      }

      const report = message.content.find(
        (block): block is Messages.BetaToolUseBlock =>
          block.type === 'tool_use' && block.name === REPORT_TOOL,
      );
      if (report) {
        // Ett anrop som kapats av max_tokens kan se giltigt ut men vara ofullständigt.
        const complete = message.stop_reason !== 'max_tokens';
        if (complete && validate(DiscoverySchema, report.input)) {
          return { candidates: report.input, searchResultUrls: [...searchResultUrls] };
        }
        invalidReports += 1;
        if (invalidReports > 1) throw new BackendError('UPSTREAM_INVALID');
        // Varje verktygsanrop i svaret måste få ett resultat, annars avvisas nästa förfrågan.
        const calls = message.content.filter(
          (block): block is Messages.BetaToolUseBlock => block.type === 'tool_use',
        );
        messages.push(assistantTurn(message), {
          role: 'user',
          content: calls.map((call) => ({
            type: 'tool_result' as const,
            tool_use_id: call.id,
            is_error: true,
            content: JSON.stringify({
              INVALID_INPUT: 'The input did not match the tool schema. Call report_candidates again.',
            }),
          })),
        });
        continue;
      }

      if (message.stop_reason === 'max_tokens') throw new BackendError('UPSTREAM_INVALID');
      // Modellen avslutade utan att rapportera: påminn (slingan är begränsad till ett fåtal varv).
      messages.push(assistantTurn(message), {
        role: 'user',
        content: 'Call the report_candidates tool now with what you have found.',
      });
    }
    throw new BackendError('UPSTREAM_INVALID');
  }

  async assess(input: AssessmentInput, { signal }: { signal: AbortSignal }): Promise<unknown> {
    const nonce = randomBytes(12).toString('hex');
    const message = await this.run(
      {
        max_tokens: 16000,
        system: assessmentSystemPrompt(),
        output_config: {
          effort: this.options.effort,
          format: { type: 'json_schema', schema: ASSESSMENT_JSON_SCHEMA },
        },
        messages: [{ role: 'user', content: assessmentUserMessage(input, nonce) }],
      },
      signal,
    );
    if (message.stop_reason === 'max_tokens') throw new BackendError('UPSTREAM_INVALID');
    const text = message.content
      .filter((block): block is Messages.BetaTextBlock => block.type === 'text')
      .map((block) => block.text)
      .join('');
    try {
      return JSON.parse(text) as unknown;
    } catch {
      throw new BackendError('UPSTREAM_INVALID');
    }
  }
}

/** Skapar klienten. SDK:t hittar själv inloggningsuppgifterna. */
export function createAnthropicBackend(options: AnthropicOptions, timeoutMs: number): AnthropicBackend {
  // logLevel anges uttryckligen: annars läser SDK:t ANTHROPIC_LOG ur miljön, och
  // med värdet "debug" skrivs hela förfrågan – med den markerade texten – ut.
  return new AnthropicBackend(
    new Anthropic({ timeout: timeoutMs, maxRetries: 2, logLevel: 'warn' }),
    options,
  );
}
