/**
 * Låtsas-API som talar samma strömmande protokoll (SSE) som Anthropics
 * Messages-API. Används för att testa proxyns riktiga SDK-koppling utan
 * nätverk, nyckel eller kostnad. Alla svar är syntetiska.
 */
import type http from 'node:http';
import { startServer, type SeenRequest, type TestServer } from './http';

export type FakeBlock =
  | { type: 'text'; text: string }
  | { type: 'thinking'; thinking: string; signature: string }
  | { type: 'tool_use'; id: string; name: string; input: unknown; rawJson?: string }
  | { type: 'server_tool_use'; id: string; name: 'web_search'; input: unknown }
  | {
      type: 'web_search_tool_result';
      tool_use_id: string;
      content: Array<{
        type: 'web_search_result';
        url: string;
        title: string;
        encrypted_content: string;
        page_age: string | null;
      }>;
    };

export interface FakeMessage {
  content: FakeBlock[];
  stop_reason: 'end_turn' | 'tool_use' | 'pause_turn' | 'refusal' | 'max_tokens';
}

export interface ApiCall {
  headers: http.IncomingHttpHeaders;
  url: string;
  body: Record<string, unknown>;
}

export type Reply =
  | FakeMessage
  | { status: number; errorType: string }
  | { hang: true }
  | { streamError: string }
  | ((call: ApiCall, index: number) => Reply);

export interface FakeAnthropic extends TestServer {
  calls: ApiCall[];
}

const event = (name: string, data: unknown): string => `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`;

export function toSse(message: FakeMessage): string {
  let out = event('message_start', {
    type: 'message_start',
    message: {
      id: 'msg_test',
      type: 'message',
      role: 'assistant',
      model: 'claude-test',
      content: [],
      stop_reason: null,
      stop_sequence: null,
      usage: { input_tokens: 10, output_tokens: 1 },
    },
  });
  message.content.forEach((block, index) => {
    const start = (content_block: unknown): string =>
      event('content_block_start', { type: 'content_block_start', index, content_block });
    const delta = (payload: unknown): string =>
      event('content_block_delta', { type: 'content_block_delta', index, delta: payload });
    switch (block.type) {
      case 'text':
        out += start({ type: 'text', text: '' });
        // Dela texten i två delar för att öva sammanfogningen.
        out += delta({ type: 'text_delta', text: block.text.slice(0, Math.ceil(block.text.length / 2)) });
        out += delta({ type: 'text_delta', text: block.text.slice(Math.ceil(block.text.length / 2)) });
        break;
      case 'thinking':
        out += start({ type: 'thinking', thinking: '', signature: '' });
        out += delta({ type: 'thinking_delta', thinking: block.thinking });
        out += delta({ type: 'signature_delta', signature: block.signature });
        break;
      case 'tool_use':
      case 'server_tool_use': {
        out += start({ type: block.type, id: block.id, name: block.name, input: {} });
        const raw =
          block.type === 'tool_use' && block.rawJson !== undefined
            ? block.rawJson
            : JSON.stringify(block.input);
        const middle = Math.ceil(raw.length / 2);
        out += delta({ type: 'input_json_delta', partial_json: raw.slice(0, middle) });
        out += delta({ type: 'input_json_delta', partial_json: raw.slice(middle) });
        break;
      }
      case 'web_search_tool_result':
        out += start(block);
        break;
    }
    out += event('content_block_stop', { type: 'content_block_stop', index });
  });
  out += event('message_delta', {
    type: 'message_delta',
    delta: { stop_reason: message.stop_reason, stop_sequence: null },
    usage: { output_tokens: 20 },
  });
  out += event('message_stop', { type: 'message_stop' });
  return out;
}

/** Startar låtsas-API:t. Svaren ges i tur och ordning; det sista upprepas. */
export async function startFakeAnthropic(replies: Reply[]): Promise<FakeAnthropic> {
  const calls: ApiCall[] = [];
  const server = await startServer((request: SeenRequest, response) => {
    const call: ApiCall = {
      headers: request.headers,
      url: request.url,
      body: JSON.parse(request.body === '' ? '{}' : request.body) as Record<string, unknown>,
    };
    const index = calls.length;
    calls.push(call);
    let reply = replies[Math.min(index, replies.length - 1)];
    while (typeof reply === 'function') reply = reply(call, index);
    if (reply === undefined) {
      response.writeHead(500);
      response.end();
      return;
    }
    if ('status' in reply) {
      response.writeHead(reply.status, { 'Content-Type': 'application/json', 'request-id': 'req_test' });
      response.end(
        JSON.stringify({ type: 'error', error: { type: reply.errorType, message: 'syntetiskt fel' } }),
      );
      return;
    }
    response.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'request-id': 'req_test',
    });
    if ('hang' in reply) {
      response.write(toSse({ content: [], stop_reason: 'end_turn' }).split('\n\n')[0] + '\n\n');
      return;
    }
    if ('streamError' in reply) {
      response.write(toSse({ content: [], stop_reason: 'end_turn' }).split('\n\n')[0] + '\n\n');
      response.end(
        event('error', { type: 'error', error: { type: reply.streamError, message: 'syntetiskt fel' } }),
      );
      return;
    }
    response.end(toSse(reply));
  });
  return Object.assign(server, { calls });
}

let counter = 0;
const nextId = (prefix: string): string => `${prefix}_${(counter += 1)}`;

/** Ett sökanrop med träffar, så som webbsökningen redovisar dem. */
export function searchBlocks(urls: string[], query = 'syntetisk sökning'): FakeBlock[] {
  const id = nextId('srvtoolu');
  return [
    { type: 'server_tool_use', id, name: 'web_search', input: { query } },
    {
      type: 'web_search_tool_result',
      tool_use_id: id,
      content: urls.map((url) => ({
        type: 'web_search_result',
        url,
        title: 'Syntetisk träff',
        encrypted_content: 'ZW5jcnlwdGVk',
        page_age: null,
      })),
    },
  ];
}

export function reportBlock(
  claims: Array<{ claim: string; kind: string; urls: string[] }>,
  rawJson?: string,
): FakeBlock {
  return {
    type: 'tool_use',
    id: nextId('toolu'),
    name: 'report_candidates',
    input: { claims },
    ...(rawJson === undefined ? {} : { rawJson }),
  };
}

export const discoveryMessage = (
  urls: string[],
  claims: Array<{ claim: string; kind: string; urls: string[] }>,
): FakeMessage => ({
  content: [
    { type: 'thinking', thinking: '', signature: 'c2lnbmF0dXI=' },
    ...searchBlocks(urls),
    reportBlock(claims),
  ],
  stop_reason: 'tool_use',
});

export const jsonMessage = (value: unknown): FakeMessage => ({
  content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value) }],
  stop_reason: 'end_turn',
});

/** Texten i den första användarrundan i ett API-anrop. */
export function firstUserText(call: ApiCall): string {
  const messages = call.body['messages'] as Array<{ role: string; content: unknown }>;
  const first = messages[0];
  return typeof first?.content === 'string' ? first.content : JSON.stringify(first?.content);
}
