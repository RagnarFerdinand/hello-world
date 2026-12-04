import { BackendError } from '../../proxy/llm/backend';
import { SCHEMA_VERSION } from '../../src/core/limits';
import { fill } from '../../src/i18n';
import { SV, XSS_PAYLOADS } from '../fixtures/samples';
import { claim, response, source } from '../helpers/builders';
import { startServer, type TestServer } from '../helpers/http';
import { discovery, fakeBackend } from '../helpers/proxy-fakes';
import {
  claims,
  expect,
  factCheck,
  PROXY_PAGE_A,
  PROXY_PAGE_B,
  selectParagraph,
  setSettings,
  sv,
  test,
} from './fixtures';

/** Enkel låtsasproxy med CORS som svarar med valfritt innehåll (för felfallen). */
async function rawProxy(reply: {
  status?: number;
  body: string;
  contentType?: string;
  delayMs?: number;
}): Promise<TestServer> {
  return startServer(async (request, res) => {
    const cors = {
      'Access-Control-Allow-Origin': request.headers.origin ?? '*',
      'Access-Control-Allow-Headers': 'content-type',
      'Access-Control-Allow-Methods': 'GET, POST',
      'Access-Control-Allow-Private-Network': 'true',
    };
    if (request.method === 'OPTIONS') {
      res.writeHead(204, cors);
      res.end();
      return;
    }
    if (reply.delayMs) await new Promise((resolve) => setTimeout(resolve, reply.delayMs));
    res.writeHead(reply.status ?? 200, { 'Content-Type': reply.contentType ?? 'application/json', ...cors });
    res.end(reply.body);
  });
}

test.describe('proxyläge: uttrycklig bekräftelse och exakt vad som skickas', () => {
  test('ingenting skickas förrän användaren bekräftar – och då bara texten och språket', async ({
    context,
    site,
    startProxy,
    extensionId,
    guard,
  }) => {
    const proxy = await startProxy();
    await setSettings(context, { providerMode: 'proxy', proxyUrl: proxy.origin });
    const page = await context.newPage();
    await page.goto(site.url('nyhet'));
    const selected = await selectParagraph(page, '#korrekt');

    const panel = await factCheck(context, selected);
    // 1. Samtyckesvyn visar vart texten skickas, hur mycket och en förhandsvisning.
    await expect(panel.getByRole('heading', { name: sv.consentTitle })).toBeFocused();
    await expect(panel.locator('.consent')).toContainText(proxy.origin);
    await expect(panel.locator('.consent')).toContainText(fill(sv.consentWhat, { count: SV.correct.length }));
    await expect(panel.locator('.consent .preview')).toHaveText(SV.correct);
    await expect(panel.locator('#mode')).toHaveText(sv.modeProxy);
    await panel.waitForTimeout(700);
    // 2. Fram till klicket har proxyn inte fått ett enda anrop.
    expect(proxy.seen).toEqual([]);
    expect(guard.external.filter((entry) => entry.includes(proxy.origin))).toEqual([]);

    await panel.getByRole('button', { name: sv.consentSend }).click();
    await expect(claims(panel).first()).toHaveAttribute('data-verdict', 'BELAGT');

    // 3. Exakt en förhandsfråga och ett POST – inget annat.
    expect(proxy.seen.map((request) => `${request.method} ${request.url}`)).toEqual([
      'OPTIONS /v1/fact-check',
      'POST /v1/fact-check',
    ]);
    const post = proxy.seen[1]!;
    const sent = JSON.parse(post.body) as Record<string, unknown>;
    expect(Object.keys(sent).sort()).toEqual(['language', 'requestId', 'schemaVersion', 'text']);
    expect(sent).toMatchObject({ schemaVersion: SCHEMA_VERSION, text: SV.correct, language: 'sv' });
    expect(sent['requestId']).toMatch(/^[0-9a-f-]{36}$/);
    // Varken sidans adress, titel eller annat om sidan följer med – inte ens i huvudena.
    const wire = JSON.stringify({ body: post.body, headers: post.headers });
    expect(wire).not.toContain(site.origin);
    expect(wire).not.toContain('skickas-aldrig-vidare');
    expect(wire).not.toMatch(/Exempelköpings Nyheter|nyhet/);
    expect(post.headers.origin).toBe(`chrome-extension://${extensionId}`);
    for (const header of ['cookie', 'authorization', 'referer', 'x-api-key'])
      expect(post.headers[header], header).toBeUndefined();
    // Språkmodellssteget i proxyn fick bara texten och språket.
    expect(proxy.backend.discoverInputs).toEqual([{ text: SV.correct, language: 'sv' }]);

    // 4. Resultatet visas utan demomärkning, med källor som proxyn själv öppnat.
    await expect(panel.locator('.banner-demo')).toHaveCount(0);
    const hrefs = await claims(panel)
      .first()
      .locator('ol.sources a')
      .evaluateAll((links) => links.map((link) => link.getAttribute('href')));
    expect(hrefs.sort()).toEqual([PROXY_PAGE_A, PROXY_PAGE_B].sort());
    await expect(panel.locator('.disclaimer')).toHaveText(sv.disclaimer);
    // Proxyns logg innehåller inga texter.
    expect(JSON.stringify(proxy.logs)).not.toMatch(/Exempelköping|52 300/);
    // Allt tilläggets nätverk gick till proxyn på den egna datorn.
    expect(
      guard.external.filter((entry) => !entry.includes(site.origin) && !entry.includes(proxy.origin)),
    ).toEqual([]);
  });

  test('”Avbryt” i samtyckesvyn: ingenting skickas', async ({ context, startProxy }) => {
    const proxy = await startProxy();
    await setSettings(context, { providerMode: 'proxy', proxyUrl: proxy.origin });
    const panel = await factCheck(context, SV.correct);
    await panel.getByRole('button', { name: sv.cancel }).click();
    await expect(panel.locator('#view h2')).toHaveText(sv.idleTitle);
    await expect(panel.locator('#status')).toHaveText(sv.cancelled);
    await panel.waitForTimeout(500);
    expect(proxy.seen).toEqual([]);
    await expect(panel.locator('#view')).not.toContainText('Exempelköping');
  });

  test('lång text: samtyckesvyn säger hur mycket som skickas och att resten kapas', async ({
    context,
    startProxy,
  }) => {
    const proxy = await startProxy();
    await setSettings(context, { providerMode: 'proxy', proxyUrl: proxy.origin });
    const long = `${SV.correct} ${'Detta är utfyllnad utan sakinnehåll. '.repeat(1000)}`;
    const panel = await factCheck(context, long);
    await expect(panel.locator('.consent .banner')).toContainText(`Markeringen är ${long.length} tecken.`);
    // Förhandsvisningen visar HELA den text som skickas, i en ruta som går att rulla.
    const preview = panel.locator('#consent-preview');
    const shown = await preview.innerText();
    expect(shown.length).toBeGreaterThan(4000);
    expect(await preview.evaluate((node) => node.scrollHeight > node.clientHeight)).toBe(true);
    await panel.getByRole('button', { name: sv.consentSend }).click();
    await expect(panel.locator('#result-summary')).toBeVisible();
    const sent = JSON.parse(proxy.seen.find((request) => request.method === 'POST')?.body ?? '{}') as {
      text: string;
    };
    expect(sent.text.length).toBeLessThanOrEqual(5000);
    // Det som visades är exakt det som skickades.
    expect(shown.replace(/\s+/g, ' ').trim()).toBe(sent.text.replace(/\s+/g, ' ').trim());
    await expect(panel.locator('.notes')).toContainText(`Markeringen är ${long.length} tecken.`);
  });

  test('utan ”fråga alltid”: skickas direkt efter kommandot – som användaren själv valt', async ({
    context,
    startProxy,
  }) => {
    const proxy = await startProxy();
    await setSettings(context, { providerMode: 'proxy', proxyUrl: proxy.origin, confirmBeforeSend: false });
    const panel = await factCheck(context, SV.correct);
    await expect(claims(panel).first()).toHaveAttribute('data-verdict', 'BELAGT');
    expect(proxy.seen.filter((request) => request.method === 'POST')).toHaveLength(1);
  });

  test('åsikter skickas inte vidare till källhämtning och får ingen ”belagt”-etikett', async ({
    context,
    startProxy,
  }) => {
    const backend = fakeBackend({ discover: (input) => discovery([{ claim: input.text, kind: 'ASIKT' }]) });
    const proxy = await startProxy({ backend });
    await setSettings(context, { providerMode: 'proxy', proxyUrl: proxy.origin, confirmBeforeSend: false });
    const panel = await factCheck(context, SV.opinion);
    await expect(claims(panel).first()).toHaveAttribute('data-verdict', 'INTE_KONTROLLERBART');
    await expect(claims(panel).first().locator('.kind-tag')).toHaveText(`${sv.labelKind}: ${sv.kind.ASIKT}`);
    expect(backend.assessInputs).toEqual([]);
  });
});

test.describe('proxyläge: långsamma och felaktiga svar', () => {
  test('långsamt svar: pågående arbete visas och kan avbrytas', async ({ context, startProxy }) => {
    let aborted = false;
    const backend = fakeBackend({
      discover: (_input, signal) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => {
            aborted = true;
            reject(new BackendError('ABORTED'));
          });
        }),
    });
    const proxy = await startProxy({ backend });
    await setSettings(context, { providerMode: 'proxy', proxyUrl: proxy.origin, confirmBeforeSend: false });
    const panel = await factCheck(context, SV.correct);
    await expect(panel.locator('.running')).toContainText(sv.running);
    await expect.poll(() => backend.discoverInputs.length).toBe(1);

    await panel.getByRole('button', { name: sv.cancel }).click();
    await expect(panel.locator('#view h2')).toHaveText(sv.idleTitle);
    await expect(panel.locator('#status')).toHaveText(sv.cancelled);
    // Avbrottet når hela vägen: proxyn avbryter sitt arbete.
    await expect.poll(() => aborted).toBe(true);
    await expect.poll(() => proxy.logs.at(-1)).toMatchObject({ status: 499, code: 'ABORTED' });
  });

  test('tidsgränsen i inställningarna gäller', async ({ context, startProxy, guard }) => {
    guard.allow(/Failed to load resource/);
    const backend = fakeBackend({
      discover: (_input, signal) =>
        new Promise((_resolve, reject) =>
          signal.addEventListener('abort', () => reject(new BackendError('ABORTED'))),
        ),
    });
    const proxy = await startProxy({ backend });
    await setSettings(context, {
      providerMode: 'proxy',
      proxyUrl: proxy.origin,
      confirmBeforeSend: false,
      timeoutSeconds: 5,
    });
    const started = Date.now();
    const panel = await factCheck(context, SV.correct);
    await expect(panel.getByRole('alert')).toContainText(fill(sv.error.TIMEOUT, { status: '–' }), {
      timeout: 15_000,
    });
    expect(Date.now() - started).toBeGreaterThan(4500);
    expect(Date.now() - started).toBeLessThan(12_000);
  });

  test('panelen stängs mitt i en granskning: arbetet avbryts', async ({ context, startProxy }) => {
    let aborted = false;
    const backend = fakeBackend({
      discover: (_input, signal) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => {
            aborted = true;
            reject(new BackendError('ABORTED'));
          });
        }),
    });
    const proxy = await startProxy({ backend });
    await setSettings(context, { providerMode: 'proxy', proxyUrl: proxy.origin, confirmBeforeSend: false });
    const panel = await factCheck(context, SV.correct);
    await expect.poll(() => backend.discoverInputs.length).toBe(1);
    await panel.close();
    await expect.poll(() => aborted).toBe(true);
  });

  const ERRORS: Array<[string, Parameters<typeof rawProxy>[0], keyof typeof sv.error]> = [
    ['skräp i stället för JSON', { body: '<html>502 Bad Gateway</html>' }, 'INVALID_RESPONSE'],
    ['avkortad JSON', { body: '{"schemaVersion":1,"provider":{' }, 'INVALID_RESPONSE'],
    ['fel innehållstyp', { body: '{}', contentType: 'text/html' }, 'INVALID_RESPONSE'],
    [
      'svar som inte följer schemat',
      { body: JSON.stringify({ verdict: 'SANT', confidence: '99 %' }) },
      'INVALID_RESPONSE',
    ],
    [
      'påhittad etikett',
      { body: JSON.stringify(response([{ ...claim(), verdict: 'SANT' as never }])) },
      'INVALID_RESPONSE',
    ],
    ['HTTP 500', { status: 500, body: 'Internal Server Error', contentType: 'text/plain' }, 'HTTP_ERROR'],
    ['HTTP 429', { status: 429, body: JSON.stringify({ error: { code: 'RATE_LIMITED' } }) }, 'RATE_LIMITED'],
    [
      'proxyn saknar API-nyckel',
      { status: 503, body: JSON.stringify({ error: { code: 'NOT_CONFIGURED' } }) },
      'CONFIG',
    ],
    ['modellen avböjde', { status: 422, body: JSON.stringify({ error: { code: 'REFUSED' } }) }, 'REFUSED'],
    ['för stort svar', { body: `{"x":"${'y'.repeat(600 * 1024)}"}` }, 'TOO_LARGE'],
  ];
  for (const [name, reply, code] of ERRORS) {
    test(`${name} → begripligt fel, ingen faktaruta`, async ({ context, guard }) => {
      guard.allow(/Failed to load resource/);
      const proxy = await rawProxy(reply);
      try {
        await setSettings(context, {
          providerMode: 'proxy',
          proxyUrl: proxy.origin,
          confirmBeforeSend: false,
        });
        const panel = await factCheck(context, SV.correct);
        const alert = panel.getByRole('alert');
        await expect(alert.getByRole('heading')).toHaveText(sv.errorTitle);
        await expect(alert).toContainText(fill(sv.error[code], { status: reply.status ?? '–' }));
        await expect(claims(panel)).toHaveCount(0);
        // Råa felmeddelanden från servern visas aldrig.
        await expect(alert).not.toContainText(/Bad Gateway|Internal Server Error|<html>/);
        // Panelen går att använda igen direkt.
        await setSettings(context, { providerMode: 'mock' });
        const again = await factCheck(context, SV.correct);
        await expect(claims(again).first()).toHaveAttribute('data-verdict', 'BELAGT');
      } finally {
        await proxy.close();
      }
    });
  }

  test('proxyn är inte igång → tydligt nätverksfel', async ({ context, guard }) => {
    guard.allow(/Failed to load resource|net::ERR/);
    const closed = await startServer(() => undefined);
    await closed.close();
    await setSettings(context, { providerMode: 'proxy', proxyUrl: closed.origin, confirmBeforeSend: false });
    const panel = await factCheck(context, SV.correct);
    await expect(panel.getByRole('alert')).toContainText(fill(sv.error.NETWORK, { status: '–' }));
    await expect(claims(panel)).toHaveCount(0);
  });

  test('utan nätverk → tydligt nätverksfel i proxyläge', async ({ context, startProxy, guard }) => {
    guard.allow(/Failed to load resource|net::ERR/);
    const proxy = await startProxy();
    await setSettings(context, { providerMode: 'proxy', proxyUrl: proxy.origin, confirmBeforeSend: false });
    await context.setOffline(true);
    const panel = await factCheck(context, SV.correct);
    await expect(panel.getByRole('alert')).toContainText(fill(sv.error.NETWORK, { status: '–' }));
    expect(proxy.seen.filter((request) => request.method === 'POST')).toEqual([]);
    await context.setOffline(false);
  });

  test('en proxy som inte tillåter just det här tillägget ger fel – aldrig ett resultat', async ({
    context,
    startProxy,
    guard,
  }) => {
    guard.allow(/CORS|Failed to load resource|net::ERR/);
    const proxy = await startProxy({ allowExtension: false });
    await setSettings(context, { providerMode: 'proxy', proxyUrl: proxy.origin, confirmBeforeSend: false });
    const panel = await factCheck(context, SV.correct);
    // Felet går att förstå: det säger vad som är fel och hur det rättas.
    await expect(panel.getByRole('alert')).toContainText(fill(sv.error.FORBIDDEN, { status: 403 }));
    await expect(panel.locator('#error-title')).toBeFocused();
    await expect(claims(panel)).toHaveCount(0);
    expect(proxy.backend.discoverInputs).toEqual([]);
    expect(proxy.logs.every((entry) => entry.event === 'rejected')).toBe(true);

    // "Försök igen" gör ett nytt försök – som avvisas lika bestämt.
    const before = proxy.logs.length;
    await panel.getByRole('alert').getByRole('button', { name: sv.retry }).click();
    await expect.poll(() => proxy.logs.length).toBeGreaterThan(before);
    await expect(panel.getByRole('alert')).toContainText(fill(sv.error.FORBIDDEN, { status: 403 }));
    await expect(panel.getByRole('alert').getByRole('button', { name: sv.settings })).toBeVisible();
    expect(proxy.backend.discoverInputs).toEqual([]);
  });

  test('efter ett tillfälligt fel går det att försöka igen utan att markera om texten', async ({
    context,
    startProxy,
    guard,
  }) => {
    guard.allow(/Failed to load resource/);
    let calls = 0;
    const backend = fakeBackend({
      discover: () => {
        calls += 1;
        if (calls === 1) throw new BackendError('UPSTREAM_ERROR');
        return discovery([{ claim: 'Det här är bra.', kind: 'VARDERING' }]);
      },
    });
    const proxy = await startProxy({ backend });
    await setSettings(context, { providerMode: 'proxy', proxyUrl: proxy.origin, confirmBeforeSend: false });
    const panel = await factCheck(context, 'Det här är bra.');
    await expect(panel.getByRole('alert')).toBeVisible();
    await panel.getByRole('alert').getByRole('button', { name: sv.retry }).click();
    await expect(claims(panel).first()).toHaveAttribute('data-verdict', 'INTE_KONTROLLERBART');
    expect(calls).toBe(2);
    expect(proxy.seen.filter((request) => request.method === 'POST')).toHaveLength(2);
  });

  test('fientligt svar från proxyn visas som text – aldrig som HTML, skript eller farliga länkar', async ({
    context,
    guard,
  }) => {
    const payload = XSS_PAYLOADS.join(' ');
    const retrievedAt = new Date().toISOString();
    const hostile = response(
      [
        claim({
          claim: payload,
          explanation: payload,
          supporting: [payload],
          contradicting: [payload],
          uncertainties: [payload],
          confidenceReason: payload,
          details: payload,
          sources: [
            source({
              title: payload.slice(0, 280),
              publisher: payload.slice(0, 180),
              quote: payload,
              retrievedAt,
            }),
            source({ title: 'Farlig länk', url: 'javascript:window.__xss=1', retrievedAt }),
            source({ title: 'Datalänk', url: 'data:text/html,<script>window.__xss=1</script>', retrievedAt }),
            source({
              title: 'Tilläggslänk',
              url: 'chrome-extension://abcdefghijklmnopabcdefghijklmnop/options.html',
              retrievedAt,
            }),
            source({ title: 'Filänk', url: 'file:///etc/passwd', retrievedAt }),
          ],
        }),
      ],
      {
        provider: { id: payload.slice(0, 50), name: payload.slice(0, 90), synthetic: false },
        notes: [payload],
      },
    );
    const proxy = await rawProxy({ body: JSON.stringify(hostile) });
    try {
      await setSettings(context, { providerMode: 'proxy', proxyUrl: proxy.origin, confirmBeforeSend: false });
      const panel = await factCheck(context, SV.correct);
      await expect(claims(panel).first()).toBeVisible();
      await claims(panel).first().getByRole('button', { name: sv.showMore }).click();
      await panel.waitForTimeout(300);

      const state = await panel.evaluate(() => ({
        xss: (window as unknown as { __xss?: number }).__xss,
        dangerous: document.querySelectorAll(
          '#view img, #view script, #view iframe, #view svg, #view style, #view object, #view embed, #view form, #view [onerror], #view [onload], #view [onclick]',
        ).length,
        hrefs: [...document.querySelectorAll<HTMLAnchorElement>('#view a')].map(
          (link) => link.getAttribute('href') ?? '',
        ),
        text: document.getElementById('view')?.textContent ?? '',
      }));
      expect(state.xss).toBeUndefined();
      expect(state.dangerous).toBe(0);
      // Bara den enda giltiga http(s)-länken finns kvar; de farliga källorna har strukits.
      expect(state.hrefs).toHaveLength(1);
      expect(state.hrefs[0]).toMatch(/^https:\/\/kalla-\d+\.example\/sida$/);
      // Nyttolasten syns som vanlig text.
      expect(state.text).toContain('<img src=x onerror="window.__xss=1">');
      expect(state.text).toContain('<script>window.__xss=1</script>');
      await expect(claims(panel).first().locator('.more')).toContainText(
        sv.systemNote.INVALID_SOURCE_REMOVED,
      );
      expect(guard.problems).toEqual([]);
    } finally {
      await proxy.close();
    }
  });
});
