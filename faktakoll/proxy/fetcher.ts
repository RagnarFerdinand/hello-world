/**
 * Hämtar en källsida så att den kan läsas innan den används som underlag.
 *
 * Säkerhetsegenskaper:
 *  - bara http/https på standardport, aldrig inloggningsuppgifter eller kakor
 *  - värdnamn och varje uppslagen IP-adress kontrolleras (skydd mot SSRF och
 *    DNS-rebinding); kontrollen görs i själva anslutningens DNS-uppslag
 *  - omdirigeringar följs manuellt och kontrolleras på nytt i varje steg
 *  - hårda gränser för tid och storlek (även efter dekomprimering)
 *  - proxyn uppger ärligt vad den är, loggar aldrig in och försöker inte ta
 *    sig förbi betalväggar, robotspärrar eller felkoder
 */
import dns from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import { isIP, type LookupFunction } from 'node:net';
import zlib from 'node:zlib';
import { parseHttpUrl } from '../src/core/url';
import { decodeBody, extractPage } from './html';
import { isLoginPlatform } from './sources';
import { isForbiddenHostname, isPublicAddress } from './ssrf';

export type FetchFailure =
  | 'BLOCKED'
  | 'LOGIN_PLATFORM'
  | 'HTTP_STATUS'
  | 'CONTENT_TYPE'
  | 'TIMEOUT'
  | 'NETWORK'
  | 'REDIRECTS'
  | 'EMPTY';

export interface OpenedPage {
  ok: true;
  requestedUrl: string;
  /** Adressen efter eventuella omdirigeringar. */
  url: string;
  hostname: string;
  title: string;
  siteName: string;
  publishedAt: string | null;
  updatedAt: string | null;
  text: string;
  retrievedAt: string;
}

export interface FailedPage {
  ok: false;
  requestedUrl: string;
  url: string;
  hostname: string;
  reason: FetchFailure;
  status?: number;
  retrievedAt: string;
}

export type FetchedPage = OpenedPage | FailedPage;

export interface FetchPolicy {
  isForbiddenHostname(hostname: string): boolean;
  isPublicAddress(address: string): boolean;
  /** Tillåtna portar utöver protokollets standardport. */
  extraPorts: ReadonlySet<string>;
}

export const DEFAULT_POLICY: FetchPolicy = {
  isForbiddenHostname,
  isPublicAddress,
  extraPorts: new Set(),
};

export interface PageFetcher {
  fetch(url: string, options: { signal: AbortSignal }): Promise<FetchedPage>;
}

export interface FetcherOptions {
  timeoutMs: number;
  maxBytes?: number;
  maxRedirects?: number;
  policy?: FetchPolicy;
  now?: () => Date;
}

const USER_AGENT = 'Faktakoll/0.1 (lokal faktagranskningsproxy; hamtar enstaka sidor pa anvandarens begaran)';
const ALLOWED_TYPES = ['text/html', 'application/xhtml+xml', 'text/plain'];
const REDIRECTS = new Set([301, 302, 303, 307, 308]);

class FetchError extends Error {
  constructor(
    readonly reason: FetchFailure,
    readonly status?: number,
  ) {
    super(`fetch:${reason}`);
  }
}

function checkUrl(raw: string, policy: FetchPolicy): URL {
  const parsed = parseHttpUrl(raw);
  if (!parsed) throw new FetchError('BLOCKED');
  const url = new URL(parsed.href);
  url.hash = '';
  if (url.port !== '' && !policy.extraPorts.has(url.port)) throw new FetchError('BLOCKED');
  if (policy.isForbiddenHostname(url.hostname)) throw new FetchError('BLOCKED');
  // En IP-adress i klartext slås aldrig upp i DNS, så uppslagskontrollen nedan
  // körs inte för den. Kontrollera adressen här, innan någon anslutning görs.
  const literal = url.hostname.replace(/^\[|\]$/g, '');
  if (isIP(literal) !== 0 && !policy.isPublicAddress(literal)) throw new FetchError('BLOCKED');
  if (isLoginPlatform(url.hostname)) throw new FetchError('LOGIN_PLATFORM');
  return url;
}

function guardedLookup(policy: FetchPolicy): LookupFunction {
  return (hostname, options, callback) => {
    dns.lookup(hostname, { ...options, all: true }, (error, addresses) => {
      if (error) {
        callback(error, '', 0);
        return;
      }
      if (addresses.length === 0 || addresses.some((entry) => !policy.isPublicAddress(entry.address))) {
        callback(Object.assign(new Error('blocked address'), { code: 'EBLOCKED' }), '', 0);
        return;
      }
      if (options.all) {
        callback(null, addresses);
        return;
      }
      const first = addresses[0];
      callback(null, first?.address ?? '', first?.family ?? 4);
    });
  };
}

interface RawResponse {
  status: number;
  location: string | null;
  contentType: string;
  body: Uint8Array;
}

function requestOnce(
  url: URL,
  policy: FetchPolicy,
  signal: AbortSignal,
  maxBytes: number,
): Promise<RawResponse> {
  return new Promise<RawResponse>((resolveRaw, rejectRaw) => {
    // Löftet ska alltid avgöras – annars blir en granskning hängande för gott
    // och tar upp en av proxyns platser. Allt som kan avsluta en hämtning går
    // därför genom resolve/reject här, som bara verkar första gången.
    let settled = false;
    let gotResponse = false;
    let decompressor: zlib.Gunzip | zlib.Inflate | zlib.BrotliDecompress | null = null;
    const resolve = (value: RawResponse): void => {
      if (settled) return;
      settled = true;
      resolveRaw(value);
    };
    const reject = (error: FetchError): void => {
      // Sluta packa upp direkt: en "zip-bomb" ska inte få fortsätta dra processorkraft.
      decompressor?.destroy();
      if (settled) return;
      settled = true;
      rejectRaw(error);
    };
    const client = url.protocol === 'https:' ? https : http;
    const request = client.request(
      url,
      {
        method: 'GET',
        agent: false,
        lookup: guardedLookup(policy),
        signal,
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'text/html,application/xhtml+xml,text/plain;q=0.8',
          'Accept-Language': 'sv,en;q=0.8',
          'Accept-Encoding': 'gzip, deflate, br',
        },
      },
      (response) => {
        gotResponse = true;
        const remote = response.socket.remoteAddress ?? '';
        if (remote !== '' && !policy.isPublicAddress(remote)) {
          response.destroy();
          reject(new FetchError('BLOCKED'));
          return;
        }
        const status = response.statusCode ?? 0;
        const header = (name: string): string => {
          const value = response.headers[name];
          return (Array.isArray(value) ? value[0] : value) ?? '';
        };
        if (REDIRECTS.has(status)) {
          response.resume();
          resolve({ status, location: header('location') || null, contentType: '', body: new Uint8Array() });
          return;
        }
        const contentType = header('content-type').toLowerCase();
        if (status !== 200) {
          response.destroy();
          reject(new FetchError('HTTP_STATUS', status));
          return;
        }
        if (!ALLOWED_TYPES.some((type) => contentType.startsWith(type))) {
          response.destroy();
          reject(new FetchError('CONTENT_TYPE'));
          return;
        }

        const encoding = header('content-encoding').toLowerCase().trim();
        if (encoding === 'gzip' || encoding === 'x-gzip') decompressor = zlib.createGunzip();
        else if (encoding === 'deflate') decompressor = zlib.createInflate();
        else if (encoding === 'br') decompressor = zlib.createBrotliDecompress();
        else if (encoding !== '' && encoding !== 'identity') {
          response.destroy();
          reject(new FetchError('CONTENT_TYPE'));
          return;
        }
        const stream: NodeJS.ReadableStream = decompressor ? response.pipe(decompressor) : response;

        const chunks: Buffer[] = [];
        let total = 0;
        let done = false;
        const finish = (): void => {
          if (done) return;
          done = true;
          resolve({ status, location: null, contentType, body: Buffer.concat(chunks) });
          // Inget mer ska läsas eller packas upp när svaret är avgjort.
          decompressor?.destroy();
        };
        stream.on('data', (chunk: Buffer) => {
          if (done) return;
          const room = maxBytes - total;
          if (chunk.length >= room) {
            // Tillräckligt läst: behåll början av sidan och avbryt resten.
            chunks.push(chunk.subarray(0, room));
            total = maxBytes;
            finish();
            response.destroy();
            return;
          }
          chunks.push(chunk);
          total += chunk.length;
        });
        stream.on('end', finish);
        stream.on('error', () => {
          if (!done) reject(new FetchError('NETWORK'));
        });
        response.on('error', () => {
          if (!done) reject(new FetchError('NETWORK'));
        });
        // Anslutningen stängdes innan hela svaret kommit.
        response.on('close', () => {
          if (!done && !response.complete) reject(new FetchError('NETWORK'));
        });
      },
    );
    request.on('error', (error: NodeJS.ErrnoException) => {
      reject(error.code === 'EBLOCKED' ? new FetchError('BLOCKED') : new FetchError('NETWORK'));
    });
    // Ett svar som byter protokoll (101) är inte en webbsida.
    request.on('upgrade', (_response, socket) => {
      socket.destroy();
      reject(new FetchError('NETWORK'));
    });
    // Stängs förfrågan utan att något svar kommit ges inget "error" i alla
    // lägen – utan den här raden skulle löftet då aldrig avgöras.
    request.on('close', () => {
      if (!gotResponse) reject(new FetchError('NETWORK'));
    });
    signal.addEventListener('abort', () => reject(new FetchError('NETWORK')), { once: true });
    request.end();
  });
}

export function createPageFetcher(options: FetcherOptions): PageFetcher {
  const policy = options.policy ?? DEFAULT_POLICY;
  const maxBytes = options.maxBytes ?? 1_500_000;
  const maxRedirects = options.maxRedirects ?? 4;
  const now = options.now ?? (() => new Date());

  return {
    async fetch(requestedUrl, { signal }) {
      const retrievedAt = now().toISOString();
      let current = requestedUrl;
      // Den adress som redovisas utåt. Uppdateras bara med adresser som är
      // giltiga http(s)-adresser av rimlig längd – en omdirigering till något
      // annat får inte följa med ut i svaret.
      const first = parseHttpUrl(requestedUrl);
      let shownUrl = first?.href ?? requestedUrl;
      let hostname = first?.hostname ?? '';
      const timeout = AbortSignal.timeout(options.timeoutMs);
      const combined = AbortSignal.any([signal, timeout]);
      try {
        for (let hop = 0; hop <= maxRedirects; hop += 1) {
          const candidate = parseHttpUrl(current);
          if (candidate) {
            shownUrl = candidate.href;
            hostname = candidate.hostname;
          }
          const url = checkUrl(current, policy);
          current = url.href;
          shownUrl = url.href;
          hostname = url.hostname;
          const response = await requestOnce(url, policy, combined, maxBytes);
          if (response.location !== null || REDIRECTS.has(response.status)) {
            if (response.location === null) throw new FetchError('NETWORK');
            let next: URL;
            try {
              next = new URL(response.location, url);
            } catch {
              throw new FetchError('BLOCKED');
            }
            // En säker sida får inte nedgraderas till okrypterad trafik.
            if (url.protocol === 'https:' && next.protocol !== 'https:') throw new FetchError('BLOCKED');
            current = next.href;
            continue;
          }
          const html = decodeBody(response.body, response.contentType);
          const page = extractPage(html, hostname, now());
          if (page.text.length < 40) throw new FetchError('EMPTY');
          return { ok: true, requestedUrl, url: current, hostname, ...page, retrievedAt };
        }
        throw new FetchError('REDIRECTS');
      } catch (error) {
        if (signal.aborted) throw signal.reason instanceof Error ? signal.reason : new Error('aborted');
        const failure =
          error instanceof FetchError ? error : new FetchError(timeout.aborted ? 'TIMEOUT' : 'NETWORK');
        const reason = timeout.aborted && failure.reason === 'NETWORK' ? 'TIMEOUT' : failure.reason;
        return {
          ok: false,
          requestedUrl,
          url: shownUrl,
          hostname,
          reason,
          ...(failure.status === undefined ? {} : { status: failure.status }),
          retrievedAt,
        };
      }
    },
  };
}
