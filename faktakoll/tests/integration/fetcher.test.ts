import net from 'node:net';
import zlib from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';
import { createPageFetcher, DEFAULT_POLICY, type FetchPolicy, type PageFetcher } from '../../proxy/fetcher';
import { isPublicAddress } from '../../proxy/ssrf';
import { now } from '../helpers/builders';
import { html, sleep, startServer, until, type Handler, type TestServer } from '../helpers/http';

// Syntetiska testsidor.
const BODY =
  '<p>Folkmängden i Exempelköpings kommun uppgick den 31 december 2023 till 52 300 personer enligt befolkningsregistret.</p>';
const PAGE = `<!doctype html><html><head><title>Befolkning 2023</title>
<meta property="og:site_name" content="Exempelstatistik">
<meta property="article:published_time" content="2024-02-01T08:00:00+01:00"></head><body>${BODY}</body></html>`;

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

/** Testpolicy: tillåter den lokala testservern – och bara dess portar. */
function testPolicy(...ports: number[]): FetchPolicy {
  return {
    isForbiddenHostname: () => false,
    isPublicAddress: () => true,
    extraPorts: new Set(ports.map(String)),
  };
}

function fetcher(
  ports: number[],
  options: Partial<Parameters<typeof createPageFetcher>[0]> = {},
): PageFetcher {
  return createPageFetcher({ timeoutMs: 2000, policy: testPolicy(...ports), now, ...options });
}

const signal = (): AbortSignal => new AbortController().signal;

describe('sidhämtaren läser sidan innan den används', () => {
  it('hämtar titel, utgivare, datum och text ur sidan', async () => {
    const site = await server((_request, res) => html(res, PAGE));
    const page = await fetcher([site.port]).fetch(`${site.origin}/befolkning#avsnitt`, { signal: signal() });
    expect(page).toEqual({
      ok: true,
      requestedUrl: `${site.origin}/befolkning#avsnitt`,
      url: `${site.origin}/befolkning`,
      hostname: '127.0.0.1',
      title: 'Befolkning 2023',
      siteName: 'Exempelstatistik',
      publishedAt: '2024-02-01',
      updatedAt: null,
      text: expect.stringContaining('uppgick den 31 december 2023 till 52 300 personer') as string,
      retrievedAt: now().toISOString(),
    });
    // Fragmentet skickas aldrig till servern.
    expect(site.seen.map((request) => request.url)).toEqual(['/befolkning']);
  });

  it('uppger ärligt vad den är och skickar varken kakor, inloggning eller referens', async () => {
    const site = await server((request, res) => {
      if (request.url === '/start') {
        res.writeHead(302, { Location: '/mal', 'Set-Cookie': 'session=abc123; Path=/' });
        res.end();
        return;
      }
      html(res, PAGE, { 'Set-Cookie': 'spar=1' });
    });
    const page = await fetcher([site.port]).fetch(`${site.origin}/start`, { signal: signal() });
    expect(page.ok).toBe(true);
    expect(site.seen).toHaveLength(2);
    for (const request of site.seen) {
      expect(request.method).toBe('GET');
      expect(request.headers['user-agent']).toMatch(/^Faktakoll\/\d/);
      expect(request.headers['user-agent']).not.toMatch(/Mozilla|Chrome|Safari|Googlebot/i);
      for (const header of ['cookie', 'authorization', 'referer', 'origin', 'x-forwarded-for']) {
        expect(request.headers[header], header).toBeUndefined();
      }
      expect(request.body).toBe('');
    }
  });

  it.each([
    [404, 'saknas'],
    [410, 'borttagen'],
    [401, 'kräver inloggning'],
    [402, 'betalvägg'],
    [403, 'spärrad'],
    [429, 'robotspärr'],
    [451, 'blockerad av juridiska skäl'],
    [500, 'serverfel'],
    [503, 'underhåll'],
  ])('HTTP %i (%s) redovisas som ej tillgänglig – inget försök att ta sig förbi', async (status) => {
    const site = await server((_request, res) => {
      res.writeHead(status, { 'Content-Type': 'text/html', 'WWW-Authenticate': 'Basic' });
      res.end(PAGE);
    });
    const page = await fetcher([site.port]).fetch(`${site.origin}/sida`, { signal: signal() });
    expect(page).toMatchObject({ ok: false, reason: 'HTTP_STATUS', status, url: `${site.origin}/sida` });
    // Exakt ett försök: ingen ny begäran med andra huvuden, ingen cache-tjänst, inget arkiv.
    expect(site.seen).toHaveLength(1);
  });

  it.each(['application/pdf', 'image/png', 'application/octet-stream', 'application/json', 'video/mp4', ''])(
    'innehållstyp %j läses inte',
    async (contentType) => {
      const site = await server((_request, res) => {
        res.writeHead(200, contentType === '' ? {} : { 'Content-Type': contentType });
        res.end(PAGE);
      });
      const page = await fetcher([site.port]).fetch(`${site.origin}/fil`, { signal: signal() });
      expect(page).toMatchObject({ ok: false, reason: 'CONTENT_TYPE' });
    },
  );

  it('ren text godtas', async () => {
    const site = await server((_request, res) => {
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Folkmängden uppgick den 31 december 2023 till 52 300 personer enligt registret.');
    });
    const page = await fetcher([site.port]).fetch(`${site.origin}/data.txt`, { signal: signal() });
    expect(page).toMatchObject({ ok: true, title: '127.0.0.1', publishedAt: null });
  });

  it('en sida utan läsbart innehåll räknas inte som läst', async () => {
    const site = await server((_request, res) =>
      html(res, '<html><body><script>app()</script><div id="root"></div></body></html>'),
    );
    const page = await fetcher([site.port]).fetch(`${site.origin}/app`, { signal: signal() });
    expect(page).toMatchObject({ ok: false, reason: 'EMPTY' });
  });

  it('respekterar sidans teckenkodning', async () => {
    const site = await server((_request, res) => {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=iso-8859-1' });
      res.end(
        Buffer.from(
          '<p>Räksmörgåsen kostade 95 kronor enligt den syntetiska prislistan från 2023.</p>',
          'latin1',
        ),
      );
    });
    const page = await fetcher([site.port]).fetch(`${site.origin}/pris`, { signal: signal() });
    expect(page.ok && page.text).toContain('Räksmörgåsen kostade 95 kronor');
  });
});

describe('gränser för storlek och tid', () => {
  it('läser bara början av en jättesida', async () => {
    const site = await server((_request, res) =>
      html(res, `<p>${'Folkmängden uppgick till 52 300 personer. '.repeat(40_000)}</p>`),
    );
    const page = await fetcher([site.port], { maxBytes: 20_000 }).fetch(`${site.origin}/stor`, {
      signal: signal(),
    });
    expect(page.ok).toBe(true);
    expect(page.ok && page.text.length).toBeLessThanOrEqual(20_000);
  });

  it.each([
    ['gzip', (data: Buffer) => zlib.gzipSync(data)],
    ['deflate', (data: Buffer) => zlib.deflateSync(data)],
    ['br', (data: Buffer) => zlib.brotliCompressSync(data)],
  ] as const)('packar upp %s', async (encoding, compress) => {
    const site = await server((_request, res) => {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Encoding': encoding });
      res.end(compress(Buffer.from(PAGE)));
    });
    const page = await fetcher([site.port]).fetch(`${site.origin}/packad`, { signal: signal() });
    expect(page).toMatchObject({ ok: true, title: 'Befolkning 2023' });
  });

  it('en komprimeringsbomb stoppas vid storleksgränsen', async () => {
    // 200 MB nollor blir några hundra kilobyte gzip.
    const bomb = zlib.gzipSync(Buffer.alloc(200 * 1024 * 1024, 0x61), { level: 9 });
    expect(bomb.length).toBeLessThan(1024 * 1024);
    const site = await server((_request, res) => {
      res.writeHead(200, { 'Content-Type': 'text/html', 'Content-Encoding': 'gzip' });
      res.end(bomb);
    });
    const before = process.memoryUsage().rss;
    const started = Date.now();
    const page = await fetcher([site.port], { maxBytes: 100_000 }).fetch(`${site.origin}/bomb`, {
      signal: signal(),
    });
    expect(Date.now() - started).toBeLessThan(2000);
    expect(page.ok && page.text.length).toBeLessThanOrEqual(100_000);
    expect(process.memoryUsage().rss - before).toBeLessThan(150 * 1024 * 1024);
  });

  it('okänd eller trasig komprimering blir ett fel, ingen krasch', async () => {
    const unknown = await server((_request, res) => {
      res.writeHead(200, { 'Content-Type': 'text/html', 'Content-Encoding': 'zstd' });
      res.end(PAGE);
    });
    expect(await fetcher([unknown.port]).fetch(`${unknown.origin}/x`, { signal: signal() })).toMatchObject({
      ok: false,
      reason: 'CONTENT_TYPE',
    });
    const broken = await server((_request, res) => {
      res.writeHead(200, { 'Content-Type': 'text/html', 'Content-Encoding': 'gzip' });
      res.end('detta är inte gzip');
    });
    expect(await fetcher([broken.port]).fetch(`${broken.origin}/x`, { signal: signal() })).toMatchObject({
      ok: false,
      reason: 'NETWORK',
    });
  });

  it('en server som aldrig svarar ger TIMEOUT', async () => {
    const site = await server(() => undefined);
    const started = Date.now();
    const page = await fetcher([site.port], { timeoutMs: 200 }).fetch(`${site.origin}/seg`, {
      signal: signal(),
    });
    expect(page).toMatchObject({ ok: false, reason: 'TIMEOUT' });
    expect(Date.now() - started).toBeLessThan(1500);
  });

  it('en server som droppar svaret långsamt ger också TIMEOUT', async () => {
    const site = await server(async (_request, res) => {
      res.writeHead(200, { 'Content-Type': 'text/html' });
      for (let i = 0; i < 100 && !res.destroyed; i += 1) {
        res.write('<p>lite text</p>');
        await sleep(30);
      }
      res.end();
    });
    const page = await fetcher([site.port], { timeoutMs: 250 }).fetch(`${site.origin}/dropp`, {
      signal: signal(),
    });
    expect(page).toMatchObject({ ok: false, reason: 'TIMEOUT' });
  });

  it('ingen server på adressen ger NETWORK', async () => {
    const site = await startServer(() => undefined);
    await site.close();
    const page = await fetcher([site.port]).fetch(`${site.origin}/x`, { signal: signal() });
    expect(page).toMatchObject({ ok: false, reason: 'NETWORK' });
  });

  it('användarens avbrott stänger anslutningen och kastar', async () => {
    let closed = false;
    const site = await server((_request, res) => {
      res.on('close', () => {
        closed = true;
      });
    });
    const controller = new AbortController();
    const pending = fetcher([site.port]).fetch(`${site.origin}/seg`, { signal: controller.signal });
    await until(() => site.seen.length === 1);
    controller.abort();
    await expect(pending).rejects.toBeDefined();
    await until(() => closed);
  });
});

describe('omdirigeringar kontrolleras i varje steg', () => {
  it('följer omdirigeringar och redovisar den slutliga adressen', async () => {
    const site = await server((request, res) => {
      if (request.url === '/a') {
        res.writeHead(301, { Location: '/b?x=1' });
        res.end();
      } else if (request.url === '/b?x=1') {
        res.writeHead(308, { Location: `http://127.0.0.1:${site.port}/c` });
        res.end();
      } else html(res, PAGE);
    });
    const page = await fetcher([site.port]).fetch(`${site.origin}/a`, { signal: signal() });
    expect(page).toMatchObject({ ok: true, requestedUrl: `${site.origin}/a`, url: `${site.origin}/c` });
  });

  it('ger upp efter för många omdirigeringar', async () => {
    const site = await server((_request, res) => {
      res.writeHead(302, { Location: `/varv-${site.seen.length}` });
      res.end();
    });
    const page = await fetcher([site.port], { maxRedirects: 3 }).fetch(`${site.origin}/start`, {
      signal: signal(),
    });
    expect(page).toMatchObject({ ok: false, reason: 'REDIRECTS' });
    expect(site.seen).toHaveLength(4);
  });

  it('en omdirigering till en otillåten port eller adress följs inte', async () => {
    const internal = await server((_request, res) =>
      html(res, '<p>HEMLIG INTERN SIDA med känsliga uppgifter som inte får läsas av proxyn.</p>'),
    );
    const site = await server((_request, res) => {
      res.writeHead(302, { Location: `${internal.origin}/admin` });
      res.end();
    });
    // Bara den publika testserverns port är tillåten.
    const page = await fetcher([site.port]).fetch(`${site.origin}/start`, { signal: signal() });
    expect(page).toMatchObject({ ok: false, reason: 'BLOCKED' });
    expect(internal.seen).toHaveLength(0);
  });

  it.each([
    ['javascript:alert(1)', 'BLOCKED'],
    ['file:///etc/passwd', 'BLOCKED'],
    ['ftp://127.0.0.1/fil', 'BLOCKED'],
    ['http://user:pass@127.0.0.1/', 'BLOCKED'],
    ['https://www.facebook.com/login', 'LOGIN_PLATFORM'],
    ['', 'NETWORK'],
  ])('omdirigering till %j → %s', async (location, reason) => {
    const site = await server((_request, res) => {
      res.writeHead(302, location === '' ? {} : { Location: location });
      res.end();
    });
    const page = await fetcher([site.port]).fetch(`${site.origin}/start`, { signal: signal() });
    expect(page).toMatchObject({ ok: false, reason });
    expect(site.seen).toHaveLength(1);
  });
});

describe('skydd mot att proxyn används för att nå interna adresser (SSRF)', () => {
  it('med standardpolicyn nås aldrig den egna datorn – inte ens med rätt port', async () => {
    const internal = await server((_request, res) => html(res, PAGE));
    const strict = createPageFetcher({
      timeoutMs: 1000,
      now,
      policy: { ...DEFAULT_POLICY, extraPorts: new Set([String(internal.port)]) },
    });
    for (const host of ['127.0.0.1', 'localhost', '[::1]', '0.0.0.0', '127.1', '2130706433', '0x7f.0.0.1']) {
      const page = await strict.fetch(`http://${host}:${internal.port}/`, { signal: signal() });
      expect(page, host).toMatchObject({ ok: false, reason: 'BLOCKED' });
    }
    expect(internal.seen).toHaveLength(0);
  });

  it('DNS-kontrollen i själva anslutningen stoppar namn som pekar på interna adresser', async () => {
    const internal = await server((_request, res) => html(res, PAGE));
    // Värdnamnet släpps igenom av namnkontrollen; då måste adresskontrollen stoppa det.
    const lenientNames = createPageFetcher({
      timeoutMs: 1000,
      now,
      policy: {
        isForbiddenHostname: () => false,
        isPublicAddress,
        extraPorts: new Set([String(internal.port)]),
      },
    });
    for (const host of ['localhost', '127.0.0.1']) {
      const page = await lenientNames.fetch(`http://${host}:${internal.port}/`, { signal: signal() });
      expect(page, host).toMatchObject({ ok: false, reason: 'BLOCKED' });
    }
    expect(internal.seen).toHaveLength(0);
  });

  it('andra portar än standardportarna är spärrade', async () => {
    const site = await server((_request, res) => html(res, PAGE));
    const page = await createPageFetcher({ timeoutMs: 1000, now, policy: testPolicy() }).fetch(
      `${site.origin}/`,
      { signal: signal() },
    );
    expect(page).toMatchObject({ ok: false, reason: 'BLOCKED' });
    expect(site.seen).toHaveLength(0);
  });

  it.each([
    'file:///etc/passwd',
    'ftp://example.org/',
    'gopher://example.org/',
    'javascript:alert(1)',
    'data:text/html,hej',
    'http://user:pass@example.org/',
    'http://169.254.169.254/latest/meta-data/',
    'http://[fd00::1]/',
    'http://10.0.0.1/',
    'http://192.168.1.1/admin',
    'http://router.local/',
    'http://intranet/',
    'inte en adress',
    '',
  ])('%j blockeras utan nätverksanrop', async (url) => {
    const started = Date.now();
    const page = await createPageFetcher({ timeoutMs: 3000, now }).fetch(url, { signal: signal() });
    expect(page).toMatchObject({ ok: false, reason: 'BLOCKED' });
    expect(Date.now() - started).toBeLessThan(500);
  });

  it.each([
    'https://www.facebook.com/nagon/posts/1',
    'https://m.facebook.com/story.php',
    'https://www.instagram.com/p/x/',
    'https://x.com/nagon/status/1',
    'https://www.linkedin.com/posts/x',
    'https://www.tiktok.com/@x/video/1',
  ])('inloggningsplattformen %s hämtas aldrig', async (url) => {
    const started = Date.now();
    const page = await createPageFetcher({ timeoutMs: 3000, now }).fetch(url, { signal: signal() });
    expect(page).toMatchObject({ ok: false, reason: 'LOGIN_PLATFORM' });
    // Avgörs utan nätverksanrop.
    expect(Date.now() - started).toBeLessThan(300);
  });
});

describe('en hämtning avgörs alltid – ingen server kan hålla den hängande', () => {
  /** En rå TCP-server som svarar med exakt de byte den får. */
  async function rawServer(
    onRequest: (socket: net.Socket) => void,
  ): Promise<{ port: number; origin: string }> {
    const sockets = new Set<net.Socket>();
    const raw = net.createServer((socket) => {
      sockets.add(socket);
      socket.on('error', () => undefined);
      socket.once('data', () => onRequest(socket));
    });
    await new Promise<void>((resolve) => raw.listen(0, '127.0.0.1', resolve));
    const port = (raw.address() as net.AddressInfo).port;
    servers.push({
      port,
      origin: `http://127.0.0.1:${port}`,
      seen: [],
      close: () =>
        new Promise<void>((resolve) => {
          for (const socket of sockets) socket.destroy();
          raw.close(() => resolve());
        }),
    });
    return { port, origin: `http://127.0.0.1:${port}` };
  }

  /** Hämtar med lång tidsgräns och kräver att svaret ändå kommer snabbt. */
  async function settlesQuickly(origin: string, port: number): Promise<unknown> {
    const started = Date.now();
    const page = await fetcher([port], { timeoutMs: 20_000 }).fetch(`${origin}/sida`, { signal: signal() });
    expect(Date.now() - started).toBeLessThan(3000);
    return page;
  }

  it('ett svar som byter protokoll (101) avslutas direkt och räknas som fel', async () => {
    const site = await rawServer((socket) => {
      socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n');
      // Anslutningen lämnas öppen: utan skyddet väntade hämtningen till tidsgränsen.
    });
    expect(await settlesQuickly(site.origin, site.port)).toMatchObject({ ok: false, reason: 'NETWORK' });
  });

  it('en server som stänger anslutningen utan att svara', async () => {
    const site = await rawServer((socket) => socket.destroy());
    expect(await settlesQuickly(site.origin, site.port)).toMatchObject({ ok: false, reason: 'NETWORK' });
  });

  it('en server som stänger mitt i svaret', async () => {
    const site = await rawServer((socket) => {
      socket.write('HTTP/1.1 200 OK\r\nContent-Type: text/html\r\nContent-Length: 5000\r\n\r\n<p>början');
      setTimeout(() => socket.destroy(), 50);
    });
    expect(await settlesQuickly(site.origin, site.port)).toMatchObject({ ok: false, reason: 'NETWORK' });
  });

  it('ett komprimerat svar som bryts mitt i ger ett fel och ingen halv sida', async () => {
    const half = zlib.gzipSync(Buffer.from(PAGE.repeat(50))).subarray(0, 200);
    const site = await rawServer((socket) => {
      socket.write(
        `HTTP/1.1 200 OK\r\nContent-Type: text/html\r\nContent-Encoding: gzip\r\nContent-Length: ${half.length + 500}\r\n\r\n`,
      );
      socket.write(half);
      setTimeout(() => socket.destroy(), 50);
    });
    expect(await settlesQuickly(site.origin, site.port)).toMatchObject({ ok: false });
  });
});

describe('adressen som redovisas är alltid en giltig webbadress', () => {
  it.each([
    ['javascript:', 'javascript:alert(1)'],
    ['data:', 'data:text/html,<script>alert(1)</script>'],
    ['file:', 'file:///etc/passwd'],
    ['ftp:', 'ftp://filer.example/hemligt'],
    ['inloggningsuppgifter', 'http://anvandare:losen@127.0.0.1/'],
    ['orimligt lång adress', `http://127.0.0.1/${'a'.repeat(5000)}`],
  ])('en omdirigering till %s följs inte och syns inte i svaret', async (_name, location) => {
    const site = await server((_request, res) => {
      res.writeHead(302, { Location: location });
      res.end();
    });
    const page = await fetcher([site.port]).fetch(`${site.origin}/start`, { signal: signal() });
    expect(page).toMatchObject({
      ok: false,
      reason: 'BLOCKED',
      url: `${site.origin}/start`,
      hostname: '127.0.0.1',
    });
    expect(JSON.stringify(page)).not.toMatch(/javascript:|data:text|file:|ftp:|losen|aaaaaaaa/);
    expect(site.seen).toHaveLength(1);
  });
});
