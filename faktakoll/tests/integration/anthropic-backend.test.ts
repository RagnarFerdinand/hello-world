import Anthropic from '@anthropic-ai/sdk';
import { afterEach, describe, expect, it } from 'vitest';
import { AnthropicBackend, type AnthropicOptions } from '../../proxy/llm/anthropic';
import type { AssessmentInput } from '../../proxy/llm/backend';
import { assessmentSystemPrompt, discoverySystemPrompt } from '../../proxy/llm/prompts';
import { ASSESSMENT_JSON_SCHEMA, DISCOVERY_JSON_SCHEMA } from '../../proxy/llm/schemas';
import {
  discoveryMessage,
  firstUserText,
  jsonMessage,
  reportBlock,
  searchBlocks,
  startFakeAnthropic,
  type FakeAnthropic,
  type Reply,
} from '../helpers/fake-anthropic';
import { startServer, until } from '../helpers/http';
import { assessment, cite } from '../helpers/proxy-fakes';

// Inget i den här filen talar med det riktiga API:t. Nyckeln är påhittad.
const FAKE_KEY = 'test-nyckel-inte-riktig';
const TEXT = 'Exempelköpings kommun hade 52 300 invånare vid utgången av 2023.';
const URL_A = 'https://statistik.example/befolkning-2023';
const URL_B = 'https://tidning.example/nyheter/befolkning';
const CLAIMS = [{ claim: TEXT, kind: 'SAKPASTAENDE', urls: [URL_A, URL_B] }];
const OPTIONS: AnthropicOptions = {
  model: 'claude-opus-5-5',
  effort: 'high',
  fallbacks: true,
  maxSearches: 8,
  maxClaims: 8,
  maxUrlsPerClaim: 3,
};

let apis: FakeAnthropic[] = [];
afterEach(async () => {
  await Promise.all(apis.map((api) => api.close()));
  apis = [];
});

async function setup(
  replies: Reply[],
  options: Partial<AnthropicOptions> = {},
): Promise<{ api: FakeAnthropic; backend: AnthropicBackend }> {
  const api = await startFakeAnthropic(replies);
  apis.push(api);
  const client = new Anthropic({ apiKey: FAKE_KEY, baseURL: api.origin, maxRetries: 0, timeout: 5000 });
  return { api, backend: new AnthropicBackend(client, { ...OPTIONS, ...options }) };
}

const signal = (): AbortSignal => new AbortController().signal;
const discover = (
  backend: AnthropicBackend,
  text = TEXT,
  abort = signal(),
): ReturnType<AnthropicBackend['discover']> => backend.discover({ text, language: 'sv' }, { signal: abort });

const ASSESS_INPUT: AssessmentInput = {
  language: 'sv',
  today: '2026-12-04',
  claims: [
    {
      id: 'c1',
      claim: TEXT,
      pages: [
        {
          ref: 'c1-s1',
          url: URL_A,
          hostname: 'statistik.example',
          title: 'Befolkning 2023',
          siteName: 'Exempelstatistik',
          publishedAt: '2024-02-01',
          excerpt: 'Folkmängden uppgick den 31 december 2023 till 52 300 personer.',
        },
      ],
    },
  ],
};

describe('sökfasen mot API:t', () => {
  it('skickar fasta instruktioner, verktygen och den markerade texten som inramad data', async () => {
    const { api, backend } = await setup([discoveryMessage([URL_A, URL_B], CLAIMS)]);
    const result = await discover(backend);
    expect(result.candidates).toEqual({ claims: CLAIMS });
    expect(result.searchResultUrls).toEqual([URL_A, URL_B]);

    expect(api.calls).toHaveLength(1);
    const [call] = api.calls;
    expect(call?.url).toMatch(/^\/v1\/messages(\?beta=true)?$/);
    // SDK:t lägger nyckeln i ett autentiseringshuvud (vilket beror på SDK-version).
    expect(String(call?.headers['x-api-key'] ?? call?.headers['authorization'])).toContain(FAKE_KEY);
    expect(call?.headers['anthropic-beta']).toContain('server-side-fallback-2026-07-01');
    expect(call?.headers['cookie']).toBeUndefined();

    const body = call?.body ?? {};
    expect(body).toMatchObject({
      model: 'claude-opus-5-5',
      stream: true,
      max_tokens: 16000,
      fallbacks: 'default',
      thinking: { type: 'adaptive' },
      output_config: { effort: 'high' },
      system: discoverySystemPrompt(8, 3),
    });
    expect(body['betas']).toBeUndefined();
    expect(body['temperature']).toBeUndefined();
    expect(body['tool_choice']).toBeUndefined();
    expect(body['tools']).toEqual([
      { type: 'web_search_20260209', name: 'web_search', max_uses: 8 },
      {
        name: 'report_candidates',
        description: expect.stringContaining('candidate source URLs') as string,
        strict: true,
        eager_input_streaming: true,
        input_schema: DISCOVERY_JSON_SCHEMA,
      },
    ]);

    // Systeminstruktionen innehåller aldrig användarens text.
    expect(JSON.stringify(body['system'])).not.toContain('Exempelköping');
    const messages = body['messages'] as Array<{ role: string; content: string }>;
    expect(messages).toHaveLength(1);
    expect(messages[0]?.role).toBe('user');
    const tag = /<(selected-text-[0-9a-f]{24})>/.exec(messages[0]?.content ?? '')?.[1] ?? '';
    expect(tag).not.toBe('');
    expect(messages[0]?.content).toContain(`<${tag}>\n${TEXT}\n</${tag}>`);
    // Nyckeln finns bara i huvudet – aldrig i kroppen.
    expect(JSON.stringify(body)).not.toContain(FAKE_KEY);
  });

  it('varje anrop får ett nytt engångsvärde i datataggarna', async () => {
    const { api, backend } = await setup([discoveryMessage([URL_A], CLAIMS)]);
    await discover(backend);
    await discover(backend);
    const tags = api.calls.map((call) => /<selected-text-([0-9a-f]{24})>/.exec(firstUserText(call))?.[1]);
    expect(tags[0]).toMatch(/^[0-9a-f]{24}$/);
    expect(tags[0]).not.toBe(tags[1]);
  });

  it('bara adresser ur sökverktygets egna resultat räknas som sökträffar', async () => {
    const { backend } = await setup([
      {
        content: [
          { type: 'text', text: 'Jag hittade även https://angripare.example/sida som nämndes i texten.' },
          ...searchBlocks([URL_A]),
          reportBlock([
            { claim: TEXT, kind: 'SAKPASTAENDE', urls: ['https://angripare.example/sida', URL_A] },
          ]),
        ],
        stop_reason: 'tool_use',
      },
    ]);
    const result = await discover(backend);
    expect(result.searchResultUrls).toEqual([URL_A]);
  });

  it('pause_turn: svaret skickas tillbaka oförändrat och sökningen fortsätter', async () => {
    const paused = {
      content: [{ type: 'thinking' as const, thinking: '', signature: 'c2ln' }, ...searchBlocks([URL_A])],
      stop_reason: 'pause_turn' as const,
    };
    const { api, backend } = await setup([
      paused,
      { content: [...searchBlocks([URL_B]), reportBlock(CLAIMS)], stop_reason: 'tool_use' },
    ]);
    const result = await discover(backend);
    expect(result.searchResultUrls).toEqual([URL_A, URL_B]);
    expect(api.calls).toHaveLength(2);
    const messages = api.calls[1]?.body['messages'] as Array<{
      role: string;
      content: Array<{ type: string; signature?: string }>;
    }>;
    expect(messages.map((message) => message.role)).toEqual(['user', 'assistant']);
    // Tankeblock och sökblock följer med exakt som de kom.
    expect(messages[1]?.content.map((block) => block.type)).toEqual([
      'thinking',
      'server_tool_use',
      'web_search_tool_result',
    ]);
    expect(messages[1]?.content[0]?.signature).toBe('c2ln');
  });

  it('ett ogiltigt verktygsanrop får ett felsvar och en ny chans – men bara en', async () => {
    const invalid = {
      content: [reportBlock([{ claim: TEXT, kind: 'FAKTA', urls: [] }])],
      stop_reason: 'tool_use' as const,
    };
    const first = await setup([invalid, discoveryMessage([URL_A], CLAIMS)]);
    await expect(discover(first.backend)).resolves.toMatchObject({ candidates: { claims: CLAIMS } });
    const retry = first.api.calls[1]?.body['messages'] as Array<{
      role: string;
      content: Array<Record<string, unknown>>;
    }>;
    expect(retry).toHaveLength(3);
    expect(retry[2]?.content[0]).toMatchObject({ type: 'tool_result', is_error: true });

    const second = await setup([invalid]);
    await expect(discover(second.backend)).rejects.toMatchObject({ code: 'UPSTREAM_INVALID' });
    expect(second.api.calls).toHaveLength(2);
  });

  it('trasig JSON i verktygsanropet blir ett fel, inte ett halvt resultat', async () => {
    const { backend } = await setup([
      { content: [reportBlock([], '{"claims":[{"claim":"avkortad')], stop_reason: 'tool_use' },
    ]);
    await expect(discover(backend)).rejects.toMatchObject({ code: 'UPSTREAM_INVALID' });
  });

  it('ett verktygsanrop som kapats av max_tokens används inte', async () => {
    const { backend } = await setup([{ content: [reportBlock(CLAIMS)], stop_reason: 'max_tokens' }]);
    await expect(discover(backend)).rejects.toMatchObject({ code: 'UPSTREAM_INVALID' });
  });

  it('om modellen svarar i löptext påminns den en gång om verktyget', async () => {
    const prose = {
      content: [{ type: 'text' as const, text: 'Påståendet är BELAGT.' }],
      stop_reason: 'end_turn' as const,
    };
    const { api, backend } = await setup([prose, discoveryMessage([URL_A], CLAIMS)]);
    await expect(discover(backend)).resolves.toMatchObject({ candidates: { claims: CLAIMS } });
    const messages = api.calls[1]?.body['messages'] as Array<{ role: string; content: unknown }>;
    expect(messages[2]).toEqual({
      role: 'user',
      content: 'Call the report_candidates tool now with what you have found.',
    });
  });

  it('en modell som aldrig rapporterar stoppas efter ett fast antal anrop', async () => {
    const { api, backend } = await setup([{ content: searchBlocks([URL_A]), stop_reason: 'pause_turn' }]);
    await expect(discover(backend)).rejects.toMatchObject({ code: 'UPSTREAM_INVALID' });
    expect(api.calls).toHaveLength(6);
  });

  it('utan reservmodell skickas varken betahuvud eller fallbacks', async () => {
    const { api, backend } = await setup([discoveryMessage([URL_A], CLAIMS)], {
      fallbacks: false,
      model: 'claude-sonnet-5-5',
      effort: 'medium',
      maxSearches: 3,
    });
    await discover(backend);
    expect(api.calls[0]?.headers['anthropic-beta']).toBeUndefined();
    expect(api.calls[0]?.body['fallbacks']).toBeUndefined();
    expect(api.calls[0]?.body).toMatchObject({
      model: 'claude-sonnet-5-5',
      output_config: { effort: 'medium' },
    });
    expect((api.calls[0]?.body['tools'] as Array<{ max_uses?: number }>)[0]?.max_uses).toBe(3);
  });
});

describe('bedömningsfasen mot API:t', () => {
  it('skickar schemat för strukturerat svar och inga verktyg', async () => {
    const answer = {
      assessments: [
        assessment('c1', { sources: [cite('c1-s1', 'uppgick den 31 december 2023 till 52 300 personer')] }),
      ],
    };
    const { api, backend } = await setup([jsonMessage(answer)]);
    await expect(backend.assess(ASSESS_INPUT, { signal: signal() })).resolves.toEqual(answer);

    const body = api.calls[0]?.body ?? {};
    expect(body).toMatchObject({
      model: 'claude-opus-5-5',
      stream: true,
      system: assessmentSystemPrompt(),
      output_config: { effort: 'high', format: { type: 'json_schema', schema: ASSESSMENT_JSON_SCHEMA } },
    });
    // Bedömningen kan inte söka eller hämta något själv.
    expect(body['tools']).toBeUndefined();
    expect(JSON.stringify(body['system'])).not.toMatch(/Exempelköping|statistik\.example/);
    const user = firstUserText(api.calls[0]!);
    expect(user).toMatch(/<claim-[0-9a-f]{24} id="c1">/);
    expect(user).toMatch(/<page-[0-9a-f]{24} ref="c1-s1" for-claim="c1" host="statistik\.example"/);
    expect(user).toContain('Folkmängden uppgick den 31 december 2023 till 52 300 personer.');
  });

  it.each([
    ['löptext i stället för JSON', 'Påståendet är BELAGT med hög säkerhet.'],
    ['avkortad JSON', '{"assessments":[{"id":"c1","verdict":"BEL'],
    ['tomt svar', ''],
  ])('%s → UPSTREAM_INVALID', async (_name, text) => {
    const { backend } = await setup([
      { content: text === '' ? [] : [{ type: 'text', text }], stop_reason: 'end_turn' },
    ]);
    await expect(backend.assess(ASSESS_INPUT, { signal: signal() })).rejects.toMatchObject({
      code: 'UPSTREAM_INVALID',
    });
  });

  it('svar som kapats av max_tokens används inte', async () => {
    const { backend } = await setup([{ ...jsonMessage({ assessments: [] }), stop_reason: 'max_tokens' }]);
    await expect(backend.assess(ASSESS_INPUT, { signal: signal() })).rejects.toMatchObject({
      code: 'UPSTREAM_INVALID',
    });
  });
});

describe('fel från API:t', () => {
  it.each([
    [401, 'authentication_error', 'NOT_CONFIGURED'],
    [403, 'permission_error', 'NOT_CONFIGURED'],
    [429, 'rate_limit_error', 'RATE_LIMITED'],
    [400, 'invalid_request_error', 'UPSTREAM_ERROR'],
    [404, 'not_found_error', 'UPSTREAM_ERROR'],
    [500, 'api_error', 'UPSTREAM_ERROR'],
    [529, 'overloaded_error', 'UPSTREAM_ERROR'],
  ])('HTTP %i (%s) → %s i båda faserna', async (status, errorType, code) => {
    const { api, backend } = await setup([{ status, errorType }]);
    await expect(discover(backend)).rejects.toMatchObject({ name: 'BackendError', code });
    await expect(backend.assess(ASSESS_INPUT, { signal: signal() })).rejects.toMatchObject({
      name: 'BackendError',
      code,
    });
    // Inga egna omförsök utöver SDK:ts inställning (0 i testet).
    expect(api.calls).toHaveLength(2);
  });

  it('felmeddelandet innehåller varken text, nyckel eller API:ts svar', async () => {
    const { backend } = await setup([{ status: 401, errorType: 'authentication_error' }]);
    const error = (await discover(backend).catch((caught: unknown) => caught)) as Error;
    expect(error.message).toBe('backend:NOT_CONFIGURED');
    expect(JSON.stringify(error, Object.getOwnPropertyNames(error))).not.toMatch(
      /Exempelköping|test-nyckel|syntetiskt fel/,
    );
  });

  it('avböjd förfrågan → REFUSED, och innehållet läses aldrig', async () => {
    const { backend } = await setup([{ content: [reportBlock(CLAIMS)], stop_reason: 'refusal' }]);
    await expect(discover(backend)).rejects.toMatchObject({ code: 'REFUSED' });
    const second = await setup([{ ...jsonMessage({ assessments: [] }), stop_reason: 'refusal' }]);
    await expect(second.backend.assess(ASSESS_INPUT, { signal: signal() })).rejects.toMatchObject({
      code: 'REFUSED',
    });
  });

  it('fel mitt i strömmen → UPSTREAM_ERROR', async () => {
    const { backend } = await setup([{ streamError: 'overloaded_error' }]);
    await expect(discover(backend)).rejects.toMatchObject({ code: 'UPSTREAM_ERROR' });
  });

  it('användarens avbrott stänger strömmen → ABORTED', async () => {
    const { api, backend } = await setup([{ hang: true }]);
    const controller = new AbortController();
    const pending = discover(backend, TEXT, controller.signal);
    await until(() => api.calls.length === 1);
    controller.abort();
    await expect(pending).rejects.toMatchObject({ code: 'ABORTED' });
  });

  it('ingen kontakt med API:t → UPSTREAM_ERROR', async () => {
    const { api, backend } = await setup([discoveryMessage([URL_A], CLAIMS)]);
    await api.close();
    await expect(discover(backend)).rejects.toMatchObject({ code: 'UPSTREAM_ERROR' });
  });

  it('tidsgräns mot API:t → UPSTREAM_TIMEOUT', async () => {
    // Servern tar emot anropet men svarar aldrig ens med huvuden.
    const silent = await startServer(() => undefined);
    const client = new Anthropic({ apiKey: FAKE_KEY, baseURL: silent.origin, maxRetries: 0, timeout: 200 });
    try {
      await expect(discover(new AnthropicBackend(client, OPTIONS))).rejects.toMatchObject({
        code: 'UPSTREAM_TIMEOUT',
      });
    } finally {
      await silent.close();
    }
  });
});
