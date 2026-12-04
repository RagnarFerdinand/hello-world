import { SV } from '../fixtures/samples';
import { startServer } from '../helpers/http';
import { claims, en, expect, factCheck, openExtensionPage, setSettings, sv, test } from './fixtures';

test.describe('inställningssidan', () => {
  test('standard: demoläge, proxyfälten avstängda, integritetstext visas', async ({
    context,
    extensionId,
    sw,
  }) => {
    const options = await openExtensionPage(context, extensionId, 'options.html');
    await expect(options.locator('#mode-mock')).toBeChecked();
    // Fältgruppen är avstängd som helhet, så fälten i den går inte att använda.
    await expect(options.locator('#proxy-fields')).toHaveJSProperty('disabled', true);
    await expect(options.locator('#proxyUrl')).toBeDisabled();
    await expect(options.locator('#test')).toBeDisabled();
    await expect(options.locator('#confirmBeforeSend')).toBeChecked();
    await expect(options.locator('#display')).toHaveValue('sidepanel');
    await expect(options.locator('#uiLanguage')).toHaveValue('sv');
    await expect(options.locator('#privacy-list li')).toHaveCount(sv.optPrivacy.length);
    expect(sv.optPrivacy.join(' ')).toMatch(/sparas inte|lagras inte/i);
    // Ingenting sparas förrän användaren väljer det.
    expect(await sw.evaluate(() => chrome.storage.local.get(null))).toEqual({});
  });

  test('ogiltig proxyadress avvisas med tydligt fel och sparas inte', async ({
    context,
    extensionId,
    sw,
  }) => {
    const options = await openExtensionPage(context, extensionId, 'options.html');
    await options.locator('#label-mode-proxy').click();
    await expect(options.locator('#proxyUrl')).toBeEnabled();
    for (const bad of [
      'https://api.example.com',
      'http://192.168.1.5:8787',
      'http://127.0.0.1:8787/v1',
      'javascript:alert(1)',
      'http://localhost.evil.example',
      '',
      'http://user:pw@127.0.0.1:8787',
    ]) {
      await options.locator('#proxyUrl').fill(bad);
      await options.getByRole('button', { name: sv.optSave }).click();
      await expect(options.locator('#proxyUrl-error')).toHaveText(sv.optProxyUrlInvalid);
      await expect(options.locator('#proxyUrl')).toHaveAttribute('aria-invalid', 'true');
      await expect(options.locator('#proxyUrl')).toBeFocused();
      await expect(options.locator('#save-result')).toHaveText('');
    }
    expect(await sw.evaluate(() => chrome.storage.local.get(null))).toEqual({});

    await options.locator('#timeoutSeconds').fill('9999');
    await options.locator('#proxyUrl').fill('http://127.0.0.1:8787');
    await options.getByRole('button', { name: sv.optSave }).click();
    await expect(options.locator('#timeout-error')).not.toHaveText('');
    expect(await sw.evaluate(() => chrome.storage.local.get(null))).toEqual({});
  });

  test('giltiga inställningar sparas lokalt, finns kvar efter omladdning och kan återställas', async ({
    context,
    extensionId,
    sw,
  }) => {
    const options = await openExtensionPage(context, extensionId, 'options.html');
    await options.locator('#label-mode-proxy').click();
    await options.locator('#proxyUrl').fill('http://localhost:9999/');
    await options.locator('#timeoutSeconds').fill('45');
    await options.locator('#display').selectOption('window');
    await options.getByRole('button', { name: sv.optSave }).click();
    await expect(options.locator('#save-result')).toHaveText(sv.optSaved);

    const stored = await sw.evaluate(() => chrome.storage.local.get(null));
    expect(stored).toEqual({
      settings: {
        providerMode: 'proxy',
        proxyUrl: 'http://localhost:9999',
        confirmBeforeSend: true,
        timeoutSeconds: 45,
        display: 'window',
        uiLanguage: 'sv',
      },
    });
    // Inget hemligt lagras: inga nycklar, ingen text.
    expect(JSON.stringify(stored)).not.toMatch(/key|token|secret|sk-/i);
    expect(await sw.evaluate(() => chrome.storage.sync.get(null).catch(() => ({})))).toEqual({});

    await options.reload();
    await options.waitForSelector('body[data-ready="true"]');
    await expect(options.locator('#mode-proxy')).toBeChecked();
    await expect(options.locator('#proxyUrl')).toHaveValue('http://localhost:9999');
    await expect(options.locator('#timeoutSeconds')).toHaveValue('45');
    await expect(options.locator('#display')).toHaveValue('window');

    await options.getByRole('button', { name: sv.optReset }).click();
    await expect(options.locator('#save-result')).toHaveText(sv.optResetDone);
    await expect(options.locator('#mode-mock')).toBeChecked();
    expect(await sw.evaluate(() => chrome.storage.local.get(null))).toMatchObject({
      settings: { providerMode: 'mock' },
    });
  });

  test('språkbyte ändrar gränssnittet på inställningssidan och i panelen', async ({
    context,
    extensionId,
  }) => {
    const options = await openExtensionPage(context, extensionId, 'options.html');
    const panel = await openExtensionPage(context, extensionId, 'panel.html?view=window');
    await expect(panel.locator('#view h2')).toHaveText(sv.idleTitle);

    await options.bringToFront();
    await options.locator('#uiLanguage').selectOption('en');
    await options.getByRole('button', { name: sv.optSave }).click();
    await expect(options.locator('h1')).toHaveText(en.optTitle);
    await expect(options.locator('html')).toHaveAttribute('lang', 'en');
    await expect(options.locator('#save-result')).toHaveText(en.optSaved);
    // Panelen följer med utan omladdning.
    await expect(panel.locator('#view h2')).toHaveText(en.idleTitle);
    await expect(panel.locator('html')).toHaveAttribute('lang', 'en');
    await expect(panel.locator('#mode')).toHaveText(en.modeDemo);
  });

  test('”Testa anslutning” skickar bara en hälsokontroll – ingen användardata', async ({
    context,
    extensionId,
    startProxy,
    guard,
  }) => {
    guard.allow(/Failed to load resource|net::ERR/);
    const proxy = await startProxy();
    const options = await openExtensionPage(context, extensionId, 'options.html');
    await options.locator('#label-mode-proxy').click();
    await options.locator('#proxyUrl').fill(proxy.origin);
    await options.getByRole('button', { name: sv.optTest }).click();
    await expect(options.locator('#test-result')).toHaveText('Proxyn svarar (fake).');
    expect(proxy.seen.map((request) => `${request.method} ${request.url}`)).toEqual(['GET /v1/health']);
    expect(proxy.seen[0]?.body).toBe('');
    expect(proxy.backend.discoverInputs).toEqual([]);

    const closed = await startServer(() => undefined);
    await closed.close();
    await options.locator('#proxyUrl').fill(closed.origin);
    await options.getByRole('button', { name: sv.optTest }).click();
    await expect(options.locator('#test-result')).toHaveText(sv.optTestFail);

    // En ogiltig adress testas aldrig.
    await options.locator('#proxyUrl').fill('https://example.org');
    await options.getByRole('button', { name: sv.optTest }).click();
    await expect(options.locator('#proxyUrl-error')).toHaveText(sv.optProxyUrlInvalid);
    expect(guard.external.filter((entry) => entry.includes('example.org'))).toEqual([]);
  });

  test('”Testa anslutning” säger rent ut när proxyn svarar men inte godkänner tillägget', async ({
    context,
    extensionId,
    startProxy,
    guard,
  }) => {
    guard.allow(/Failed to load resource|net::ERR|CORS/);
    const proxy = await startProxy({ allowExtension: false });
    const options = await openExtensionPage(context, extensionId, 'options.html');
    await options.locator('#label-mode-proxy').click();
    await options.locator('#proxyUrl').fill(proxy.origin);
    await options.getByRole('button', { name: sv.optTest }).click();
    await expect(options.locator('#test-result')).toHaveText(sv.optTestForbidden);
    // Tilläggets ursprung, som ska in i ALLOWED_ORIGINS, står på sidan.
    await expect(options.locator('body')).toContainText(`chrome-extension://${extensionId}`);
    expect(proxy.backend.discoverInputs).toEqual([]);
  });

  test('en hälsokontroll som svarar med skräp räknas inte som godkänd', async ({
    context,
    extensionId,
    guard,
  }) => {
    guard.allow(/Failed to load resource/);
    const fake = await startServer((request, res) => {
      res.writeHead(200, {
        'Content-Type': 'application/json',
        'Access-Control-Allow-Origin': request.headers.origin ?? '*',
      });
      res.end(JSON.stringify({ status: 'ok', backend: '<img src=x onerror=alert(1)>' }));
    });
    try {
      const options = await openExtensionPage(context, extensionId, 'options.html');
      await options.locator('#label-mode-proxy').click();
      await options.locator('#proxyUrl').fill(fake.origin);
      await options.getByRole('button', { name: sv.optTest }).click();
      await expect(options.locator('#test-result')).toHaveText(sv.optTestFail);
      expect(await options.locator('#test-result img').count()).toBe(0);
    } finally {
      await fake.close();
    }
  });

  test('manipulerade sparade inställningar faller tillbaka till det säkra demoläget', async ({
    context,
    sw,
    guard,
  }) => {
    await sw.evaluate(() =>
      chrome.storage.local.set({
        settings: {
          providerMode: 'proxy',
          proxyUrl: 'https://angripare.example',
          confirmBeforeSend: false,
          timeoutSeconds: 99999,
          display: 'popup',
          uiLanguage: 'xx',
        },
      }),
    );
    const panel = await factCheck(context, SV.correct);
    await expect(panel.locator('#mode')).toHaveText(sv.modeDemo);
    await expect(claims(panel).first()).toHaveAttribute('data-verdict', 'BELAGT');
    await expect(panel.locator('.banner-demo')).toBeVisible();
    expect(guard.external).toEqual([]);
  });

  test('ändrat läge slår igenom i panelen direkt', async ({ context, extensionId, startProxy }) => {
    const proxy = await startProxy();
    const panel = await openExtensionPage(context, extensionId, 'panel.html?view=window');
    await expect(panel.locator('#mode')).toHaveText(sv.modeDemo);
    await expect(panel.locator('#mode-help')).toBeVisible();
    await setSettings(context, { providerMode: 'proxy', proxyUrl: proxy.origin });
    await expect(panel.locator('#mode')).toHaveText(sv.modeProxy);
    await expect(panel.locator('#mode-help')).toBeHidden();
  });
});
