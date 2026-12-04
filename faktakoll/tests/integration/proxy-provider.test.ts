import { afterEach, describe, expect, it } from 'vitest';
import { LIMITS, SCHEMA_VERSION } from '../../src/core/limits';
import { runFactCheck } from '../../src/core/pipeline';
import type { FactCheckRequest } from '../../src/core/types';
import { ProxyProvider } from '../../src/providers/proxy-provider';
import { claim, now, response } from '../helpers/builders';
import { json, sleep, startServer, until, type Handler, type TestServer } from '../helpers/http';

const TEXT = 'Exempelköpings kommun hade 52 300 invånare vid utgången av 2023.';
const REQUEST: FactCheckRequest = {
  schemaVersion: SCHEMA_VERSION,
  requestId: 'req-1',
  text: TEXT,
  language: 'sv',
};

let servers: TestServer[] = [];
async function server(handler: Handler): Promise<TestServer> {
  const started = await startServer(handler);
  servers.push(started);
  return started;
}
afterEach(async () => {
  await Promise.all(servers.map((entry) => entry.close()));
  servers = [];
});

const check = (origin: string, signal = new AbortController().signal): Promise<unknown> =>
  new ProxyProvider(origin).check(REQUEST, { signal });

describe('ProxyProvider mot en lokal server', () => {
  it('skickar exakt begäran – och ingenting annat', async () => {
    const proxy = await server((_request, res) => json(res, 200, response([claim()])));
    const outcome = await runFactCheck(TEXT, new ProxyProvider(proxy.origin), {
      language: 'sv',
      now,
      newId: () => 'req-1',
    });
    expect(outcome.ok).toBe(true);

    expect(proxy.seen).toHaveLength(1);
    const [seen] = proxy.seen;
    expect(seen?.method).toBe('POST');
    expect(seen?.url).toBe('/v1/fact-check');
    // Kroppen innehåller bara de fyra fälten: ingen sidadress, titel eller annat.
    expect(JSON.parse(seen?.body ?? '')).toEqual(REQUEST);
    expect(seen?.headers['content-type']).toBe('application/json');
    for (const header of ['cookie', 'authorization', 'referer', 'x-api-key', 'proxy-authorization']) {
      expect(seen?.headers[header], header).toBeUndefined();
    }
  });

  it('anropet görs utan kakor, cache, referrer och omdirigeringar – och går att avbryta', async () => {
    const calls: Array<{ input: string; init: RequestInit }> = [];
    const provider = new ProxyProvider('http://127.0.0.1:8787', (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      calls.push({ input: url, init: init ?? {} });
      return Promise.resolve(
        new Response(JSON.stringify(response([claim()])), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
    });
    const controller = new AbortController();
    await provider.check(REQUEST, { signal: controller.signal });
    expect(calls).toHaveLength(1);
    const [{ input, init }] = calls as [{ input: string; init: RequestInit }];
    expect(input).toBe('http://127.0.0.1:8787/v1/fact-check');
    expect(init).toMatchObject({
      method: 'POST',
      credentials: 'omit',
      cache: 'no-store',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
      mode: 'cors',
    });
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(new Headers(init.headers).get('content-type')).toBe('application/json');
    // Inga huvuden som bär identitet: bara innehållstyp och önskat svarsformat.
    expect([...new Headers(init.headers).keys()].sort()).toEqual(['accept', 'content-type']);
    expect(typeof init.body).toBe('string');
    expect(JSON.parse(typeof init.body === 'string' ? init.body : '{}')).toEqual(REQUEST);
  });

  it('ett giltigt svar går igenom validering och evidensregler', async () => {
    const proxy = await server((_request, res) =>
      json(
        res,
        200,
        response([claim()], { provider: { id: 'proxy-x', name: 'Lokal proxy', synthetic: false } }),
      ),
    );
    const outcome = await runFactCheck(TEXT, new ProxyProvider(proxy.origin), { language: 'sv', now });
    expect(outcome.ok && outcome.result.claims[0]?.verdict).toBe('BELAGT');
    expect(outcome.ok && outcome.result.provider).toEqual({
      id: 'proxy-x',
      name: 'Lokal proxy',
      synthetic: false,
    });
  });

  it.each([
    ['skräp i stället för JSON', 'detta är <b>inte</b> JSON'],
    ['avkortad JSON', '{"schemaVersion":1,"provider":{"id":'],
    ['tomt svar', ''],
  ])('%s → INVALID_RESPONSE', async (_name, body) => {
    const proxy = await server((_request, res) => json(res, 200, body === '' ? '' : body));
    await expect(check(proxy.origin)).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });

  it.each([
    ['fel form', { hello: 'world' }],
    ['null', null],
    ['påhittad etikett', response([{ ...claim(), verdict: 'SANT' as never }])],
    ['procent som säkerhet', response([{ ...claim(), confidence: '95 %' as never }])],
    ['fel schemaversion', { ...response([claim()]), schemaVersion: 99 }],
    [
      'javascript-länk som källa',
      response([claim({ sources: [{ ...claim().sources[0]!, url: 'javascript:alert(1)' }] })]),
    ],
  ])('svar som inte följer schemat (%s) visas aldrig', async (_name, body) => {
    const proxy = await server((_request, res) => json(res, 200, body));
    const outcome = await runFactCheck(TEXT, new ProxyProvider(proxy.origin), { language: 'sv', now });
    if (_name === 'javascript-länk som källa') {
      // Schemat godtar strängen, men evidensreglerna stryker den ogiltiga källan.
      expect(
        outcome.ok && outcome.result.claims[0]?.sources.every((source) => source.url.startsWith('https://')),
      ).toBe(true);
      expect(outcome.ok && outcome.result.claims[0]?.systemNotes).toContain('INVALID_SOURCE_REMOVED');
    } else {
      expect(outcome).toEqual({ ok: false, error: { code: 'INVALID_RESPONSE' } });
    }
  });

  it('fel innehållstyp → INVALID_RESPONSE', async () => {
    const proxy = await server((_request, res) => {
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end(JSON.stringify(response([claim()])));
    });
    await expect(check(proxy.origin)).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });

  it('för stort svar avbryts (angiven längd)', async () => {
    const proxy = await server((_request, res) => json(res, 200, 'x'.repeat(LIMITS.maxResponseBytes + 1)));
    await expect(check(proxy.origin)).rejects.toMatchObject({ code: 'TOO_LARGE' });
  });

  it('för stort svar avbryts (strömmat utan angiven längd)', async () => {
    const proxy = await server((_request, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      const chunk = 'x'.repeat(64 * 1024);
      let sent = 0;
      const push = (): void => {
        if (res.destroyed || sent > 40) return;
        sent += 1;
        res.write(chunk, () => setImmediate(push));
      };
      push();
    });
    await expect(check(proxy.origin)).rejects.toMatchObject({ code: 'TOO_LARGE' });
  });

  it.each([
    [500, null, 'HTTP_ERROR'],
    [404, null, 'HTTP_ERROR'],
    [429, null, 'RATE_LIMITED'],
    [429, 'RATE_LIMITED', 'RATE_LIMITED'],
    [403, 'FORBIDDEN_ORIGIN', 'FORBIDDEN'],
    [503, 'NOT_CONFIGURED', 'CONFIG'],
    [504, 'UPSTREAM_TIMEOUT', 'TIMEOUT'],
    [502, 'UPSTREAM_ERROR', 'UPSTREAM'],
    [502, 'UPSTREAM_INVALID', 'INVALID_RESPONSE'],
    [422, 'REFUSED', 'REFUSED'],
    [400, 'INVALID_REQUEST', 'HTTP_ERROR'],
    [500, 'NÅGOT OKÄNT <script>', 'HTTP_ERROR'],
  ] as const)('HTTP %i med felkod %s → %s', async (status, code, expected) => {
    const proxy = await server((_request, res) =>
      json(
        res,
        status,
        code === null ? 'Internal Server Error' : { error: { code, message: 'ska inte visas' } },
      ),
    );
    const outcome = await runFactCheck(TEXT, new ProxyProvider(proxy.origin), { language: 'sv', now });
    expect(outcome).toEqual({ ok: false, error: { code: expected, status } });
  });

  it('omdirigeringar följs aldrig', async () => {
    const target = await server((_request, res) => json(res, 200, response([claim()])));
    const proxy = await server((_request, res) => {
      res.writeHead(307, { Location: `${target.origin}/v1/fact-check` });
      res.end();
    });
    await expect(check(proxy.origin)).rejects.toMatchObject({ code: 'NETWORK' });
    expect(target.seen).toHaveLength(0);
  });

  it('ingen server på adressen → NETWORK', async () => {
    const closed = await startServer(() => undefined);
    await closed.close();
    const outcome = await runFactCheck(TEXT, new ProxyProvider(closed.origin), { language: 'sv', now });
    expect(outcome).toEqual({ ok: false, error: { code: 'NETWORK' } });
  });

  it('servern bryter anslutningen mitt i svaret → NETWORK', async () => {
    const proxy = await server((_request, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Length': '5000' });
      res.write('{"schemaVersion":1,');
      setTimeout(() => res.destroy(), 30);
    });
    await expect(check(proxy.origin)).rejects.toMatchObject({ code: 'NETWORK' });
  });

  it('långsamt svar: användaren kan avbryta, och anslutningen stängs', async () => {
    let closed = false;
    const proxy = await server((_request, res) => {
      res.on('close', () => {
        closed = true;
      });
      // Svarar aldrig.
    });
    const controller = new AbortController();
    const started = Date.now();
    const pending = runFactCheck(TEXT, new ProxyProvider(proxy.origin), {
      language: 'sv',
      now,
      signal: controller.signal,
    });
    await until(() => proxy.seen.length === 1);
    controller.abort();
    await expect(pending).resolves.toEqual({ ok: false, error: { code: 'ABORTED' } });
    expect(Date.now() - started).toBeLessThan(2000);
    await until(() => closed);
  });

  it('långsamt svar: tidsgränsen löser ut och anslutningen stängs', async () => {
    let closed = false;
    const proxy = await server((_request, res) => {
      res.on('close', () => {
        closed = true;
      });
    });
    const started = Date.now();
    const outcome = await runFactCheck(TEXT, new ProxyProvider(proxy.origin), {
      language: 'sv',
      now,
      timeoutMs: 200,
    });
    expect(outcome).toEqual({ ok: false, error: { code: 'TIMEOUT' } });
    expect(Date.now() - started).toBeLessThan(2000);
    await until(() => closed);
  });

  it('svar som droppar in långsamt avbryts också av tidsgränsen', async () => {
    const proxy = await server(async (_request, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      for (let i = 0; i < 50 && !res.destroyed; i += 1) {
        res.write(' ');
        await sleep(50);
      }
      res.end();
    });
    const outcome = await runFactCheck(TEXT, new ProxyProvider(proxy.origin), {
      language: 'sv',
      now,
      timeoutMs: 250,
    });
    expect(outcome).toEqual({ ok: false, error: { code: 'TIMEOUT' } });
  });

  it.each([
    'https://api.example.com',
    'http://192.168.1.10:8787',
    'http://127.0.0.1:8787/path',
    'http://localhost.evil.example:8787',
    'http://user:pass@127.0.0.1:8787',
    'https://127.0.0.1:8787',
    'file:///etc/passwd',
    '',
  ])('vägrar skicka till något annat än den egna datorn: %j', async (baseUrl) => {
    const calls: unknown[] = [];
    const provider = new ProxyProvider(baseUrl, (...args) => {
      calls.push(args);
      return Promise.reject(new Error('ska aldrig anropas'));
    });
    await expect(provider.check(REQUEST, { signal: new AbortController().signal })).rejects.toMatchObject({
      code: 'CONFIG',
    });
    expect(calls).toHaveLength(0);
  });

  it('felobjekt innehåller aldrig den markerade texten', async () => {
    const proxy = await server((_request, res) =>
      json(res, 500, { error: { code: 'UPSTREAM_ERROR', message: TEXT } }),
    );
    const error = (await check(proxy.origin).catch((caught: unknown) => caught)) as Error;
    expect(error.message).toBe('provider:UPSTREAM');
    expect(JSON.stringify(error, Object.getOwnPropertyNames(error))).not.toContain('Exempelköping');
  });
});
