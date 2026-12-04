/**
 * Lokal HTTP-server som tillägget talar med.
 *
 * Skydd:
 *  - lyssnar bara på 127.0.0.1 (se main.ts)
 *  - Host-huvudet måste vara 127.0.0.1/localhost (skydd mot DNS-rebinding)
 *  - Origin måste vara ett uttryckligen tillåtet tilläggsursprung, annars
 *    avvisas anropet – en vanlig webbsida kan därför inte använda proxyn
 *  - strikt schema, storleksgräns, hastighetsgräns och tidsgräns
 *  - loggar aldrig text, bara längder, antal och felkoder
 */
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { SCHEMA_VERSION } from '../src/core/limits';
import { FactCheckRequestSchema, validate } from '../src/core/schema';
import { EXTENSION_ORIGIN } from './config';
import type { PageFetcher } from './fetcher';
import { BackendError, type BackendErrorCode, type LlmBackend } from './llm/backend';
import { runProxyFactCheck, type PipelineConfig, type PipelineStats } from './pipeline';

export interface ServerConfig {
  allowedOrigins: readonly string[];
  requestsPerMinute: number;
  requestTimeoutMs: number;
  maxConcurrent?: number;
  pipeline: PipelineConfig;
}

export type LogEvent =
  | {
      event: 'request';
      route: string;
      status: number;
      code?: string;
      ms: number;
      textLength?: number;
      stats?: PipelineStats;
    }
  | { event: 'rejected'; reason: string; status: number };

export interface ServerDeps {
  config: ServerConfig;
  backend: LlmBackend;
  fetcher: PageFetcher;
  log: (event: LogEvent) => void;
  now?: () => Date;
}

export type ProxyErrorCode =
  | BackendErrorCode
  | 'FORBIDDEN_ORIGIN'
  | 'FORBIDDEN_HOST'
  | 'NOT_FOUND'
  | 'METHOD_NOT_ALLOWED'
  | 'UNSUPPORTED_MEDIA_TYPE'
  | 'PAYLOAD_TOO_LARGE'
  | 'INVALID_REQUEST'
  | 'INTERNAL';

const MAX_BODY_BYTES = 64 * 1024;

const STATUS: Record<ProxyErrorCode, number> = {
  ABORTED: 499,
  REFUSED: 422,
  RATE_LIMITED: 429,
  NOT_CONFIGURED: 503,
  UPSTREAM_TIMEOUT: 504,
  UPSTREAM_ERROR: 502,
  UPSTREAM_INVALID: 502,
  FORBIDDEN_ORIGIN: 403,
  FORBIDDEN_HOST: 403,
  NOT_FOUND: 404,
  METHOD_NOT_ALLOWED: 405,
  UNSUPPORTED_MEDIA_TYPE: 415,
  PAYLOAD_TOO_LARGE: 413,
  INVALID_REQUEST: 400,
  INTERNAL: 500,
};

class HttpError extends Error {
  constructor(readonly code: ProxyErrorCode) {
    super(code);
  }
}

function readBody(request: http.IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const declared = Number(request.headers['content-length'] ?? '0');
    if (declared > MAX_BODY_BYTES) {
      reject(new HttpError('PAYLOAD_TOO_LARGE'));
      return;
    }
    const chunks: Buffer[] = [];
    let total = 0;
    request.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        reject(new HttpError('PAYLOAD_TOO_LARGE'));
        request.destroy();
        return;
      }
      chunks.push(chunk);
    });
    request.on('end', () => resolve(Buffer.concat(chunks)));
    request.on('error', () => reject(new HttpError('INVALID_REQUEST')));
  });
}

export function createProxyServer(deps: ServerDeps): http.Server {
  const { config, backend, fetcher, log } = deps;
  const now = deps.now ?? (() => new Date());
  const allowed = new Set(config.allowedOrigins);
  const maxConcurrent = config.maxConcurrent ?? 2;
  const recent: number[] = [];
  let running = 0;

  const send = (
    response: http.ServerResponse,
    status: number,
    body: unknown,
    origin: string | null,
    extra: Record<string, string> = {},
  ): void => {
    if (response.headersSent || response.destroyed) return;
    const payload = body === null ? '' : JSON.stringify(body);
    response.writeHead(status, {
      ...(body === null ? {} : { 'Content-Type': 'application/json; charset=utf-8' }),
      'Content-Length': Buffer.byteLength(payload),
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
      'Cross-Origin-Resource-Policy': 'same-origin',
      'Referrer-Policy': 'no-referrer',
      Vary: 'Origin',
      ...(origin ? { 'Access-Control-Allow-Origin': origin } : {}),
      ...extra,
    });
    response.end(payload);
  };

  const fail = (response: http.ServerResponse, code: ProxyErrorCode, origin: string | null): number => {
    send(response, STATUS[code], { error: { code } }, origin);
    return STATUS[code];
  };

  const handle = async (request: http.IncomingMessage, response: http.ServerResponse): Promise<void> => {
    const started = Date.now();
    const port = (server.address() as AddressInfo | null)?.port ?? 0;

    // 1. Host-kontroll: en webbsida som pekat om ett domännamn hit avvisas.
    const host = (request.headers.host ?? '').toLowerCase();
    if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) {
      log({ event: 'rejected', reason: 'host', status: fail(response, 'FORBIDDEN_HOST', null) });
      return;
    }

    // 2. Origin-kontroll: bara uttryckligen tillåtna tillägg.
    const originHeader = request.headers.origin;
    const origin = typeof originHeader === 'string' && allowed.has(originHeader) ? originHeader : null;
    if (!origin) {
      // Ett tillägg som inte står i ALLOWED_ORIGINS får ett läsbart nej. Utan
      // CORS-huvud ser tillägget bara ett nätverksfel, och användaren får veta
      // att proxyn "inte går att nå" i stället för vad som faktiskt är fel.
      // Inget arbete utförs, kroppen läses inte och bara felkoden lämnas ut.
      // Webbsidor (http/https-ursprung) får aldrig något CORS-huvud.
      const readable =
        typeof originHeader === 'string' && EXTENSION_ORIGIN.test(originHeader) ? originHeader : null;
      if (readable && request.method === 'OPTIONS') {
        // Förhandsfrågan släpps igenom så att den riktiga förfrågan skickas och får sitt 403.
        send(response, 204, null, readable, {
          'Access-Control-Allow-Methods': 'GET, POST',
          'Access-Control-Allow-Headers': 'content-type',
          ...(request.headers['access-control-request-private-network'] === 'true'
            ? { 'Access-Control-Allow-Private-Network': 'true' }
            : {}),
        });
        log({ event: 'rejected', reason: 'origin', status: 204 });
        return;
      }
      log({ event: 'rejected', reason: 'origin', status: fail(response, 'FORBIDDEN_ORIGIN', readable) });
      return;
    }

    const route = (request.url ?? '').split('?')[0] ?? '';
    const known = route === '/v1/health' || route === '/v1/fact-check';
    if (!known) {
      log({
        event: 'request',
        route: 'other',
        status: fail(response, 'NOT_FOUND', origin),
        ms: Date.now() - started,
      });
      return;
    }

    if (request.method === 'OPTIONS') {
      send(response, 204, null, origin, {
        'Access-Control-Allow-Methods': 'GET, POST',
        'Access-Control-Allow-Headers': 'content-type',
        'Access-Control-Max-Age': '600',
        ...(request.headers['access-control-request-private-network'] === 'true'
          ? { 'Access-Control-Allow-Private-Network': 'true' }
          : {}),
      });
      return;
    }

    if (route === '/v1/health') {
      if (request.method !== 'GET') {
        fail(response, 'METHOD_NOT_ALLOWED', origin);
        return;
      }
      send(
        response,
        200,
        { status: 'ok', service: 'faktakoll-proxy', schemaVersion: SCHEMA_VERSION, backend: backend.id },
        origin,
      );
      log({ event: 'request', route, status: 200, ms: Date.now() - started });
      return;
    }

    // --- POST /v1/fact-check ---------------------------------------------------
    let textLength: number | undefined;
    let acquired = false;
    const finish = (status: number, code?: string, stats?: PipelineStats): void => {
      log({
        event: 'request',
        route,
        status,
        ms: Date.now() - started,
        ...(code === undefined ? {} : { code }),
        ...(textLength === undefined ? {} : { textLength }),
        ...(stats === undefined ? {} : { stats }),
      });
    };
    try {
      if (request.method !== 'POST') throw new HttpError('METHOD_NOT_ALLOWED');
      const contentType = (request.headers['content-type'] ?? '').toLowerCase();
      if (!contentType.startsWith('application/json')) throw new HttpError('UNSUPPORTED_MEDIA_TYPE');

      const body = await readBody(request);
      let json: unknown;
      try {
        json = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body));
      } catch {
        throw new HttpError('INVALID_REQUEST');
      }
      const parsed = validate(FactCheckRequestSchema, json);
      if (!parsed) throw new HttpError('INVALID_REQUEST');
      textLength = parsed.text.length;

      // Hastighets- och samtidighetsgräns skyddar användarens API-konto.
      const nowMs = Date.now();
      while (recent.length > 0 && nowMs - (recent[0] ?? 0) > 60_000) recent.shift();
      if (recent.length >= config.requestsPerMinute || running >= maxConcurrent)
        throw new HttpError('RATE_LIMITED');
      recent.push(nowMs);
      running += 1;
      acquired = true;

      const controller = new AbortController();
      const timeout = AbortSignal.timeout(config.requestTimeoutMs);
      const signal = AbortSignal.any([controller.signal, timeout]);
      // Om användaren avbryter (anslutningen stängs) avbryts allt arbete direkt.
      response.on('close', () => {
        if (!response.writableEnded) controller.abort();
      });

      try {
        // Kapplöpning mot signalen: även om något i kedjan skulle strunta i den
        // släpps platsen (running) när tiden är ute eller användaren avbryter.
        const work = runProxyFactCheck(parsed, { backend, fetcher, config: config.pipeline, now }, signal);
        work.catch(() => undefined);
        const stopped = new Promise<never>((_resolve, reject) => {
          const onAbort = (): void => reject(new BackendError('ABORTED'));
          if (signal.aborted) onAbort();
          else signal.addEventListener('abort', onAbort, { once: true });
        });
        const { response: result, stats } = await Promise.race([work, stopped]);
        send(response, 200, result, origin);
        finish(200, undefined, stats);
      } catch (error) {
        if (timeout.aborted && !controller.signal.aborted) throw new HttpError('UPSTREAM_TIMEOUT');
        if (controller.signal.aborted) throw new HttpError('ABORTED');
        throw error;
      }
    } catch (error) {
      const code: ProxyErrorCode =
        error instanceof HttpError ? error.code : error instanceof BackendError ? error.code : 'INTERNAL';
      finish(fail(response, code, origin), code);
    } finally {
      if (acquired) running -= 1;
    }
  };

  const server = http.createServer((request, response) => {
    handle(request, response).catch(() => {
      fail(response, 'INTERNAL', null);
    });
  });
  server.headersTimeout = 10_000;
  server.requestTimeout = 30_000;
  server.keepAliveTimeout = 5_000;
  server.maxHeadersCount = 50;
  return server;
}
