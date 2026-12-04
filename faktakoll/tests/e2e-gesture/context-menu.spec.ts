/**
 * Hela flödet med en riktig användargest i ett riktigt webbläsarfönster:
 * markera text med musen → högerklicka → välj "Faktagranska markerad text" i
 * webbläsarens egen snabbmeny → faktarutan visas i den riktiga sidopanelen.
 *
 * Musen och tangentbordet styrs med xdotool (operativsystemets händelser), inte
 * genom webbläsarens automationsgränssnitt. Sidopanelen läses via Chromiums
 * felsökningsport, eftersom den inte är en vanlig flik.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  chromium,
  expect,
  test as base,
  type BrowserContext,
  type Page,
  type Worker,
} from '@playwright/test';
import { messages } from '../../src/i18n';
import { startServer } from '../helpers/http';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.resolve(HERE, '../../dist');
const SITE_DIR = path.resolve(HERE, '../e2e/fixtures/site');
const sv = messages('sv');
const en = messages('en');

const xdotool = (...args: string[]): void => void execFileSync('xdotool', args, { stdio: 'ignore' });
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address() as net.AddressInfo;
      probe.close(() => resolve(port));
    });
  });
}

interface Browser {
  context: BrowserContext;
  sw: Worker;
  extensionId: string;
  debugPort: number;
  siteUrl(page: string): string;
  siteRequests(): string[];
}

const test = base.extend<{ browser_: Browser }>({
  browser_: async ({}, use) => {
    try {
      execFileSync('xdotool', ['version'], { stdio: 'ignore' });
    } catch {
      throw new Error('xdotool saknas. Installera med: apt-get install -y xdotool xvfb');
    }
    if (!process.env['DISPLAY']) throw new Error('Ingen skärm (DISPLAY). Kör via: npm run test:e2e:gesture');

    const site = await startServer((request, response) => {
      const name = /^\/(nyhet|blogg|forum|news-en)$/.exec(request.url)?.[1];
      response.writeHead(name ? 200 : 404, { 'Content-Type': 'text/html; charset=utf-8' });
      response.end(name ? fs.readFileSync(path.join(SITE_DIR, `${name}.html`)) : '');
    });
    const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'faktakoll-gest-'));
    const debugPort = await freePort();
    const context = await chromium.launchPersistentContext(profile, {
      channel: 'chromium',
      headless: false,
      viewport: null,
      args: [
        `--disable-extensions-except=${DIST}`,
        `--load-extension=${DIST}`,
        '--window-position=0,0',
        '--window-size=1200,900',
        // Bara för att testet ska kunna läsa sidopanelen; lyssnar enbart lokalt.
        `--remote-debugging-port=${debugPort}`,
      ],
    });
    const sw = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
    await use({
      context,
      sw,
      extensionId: new URL(sw.url()).host,
      debugPort,
      siteUrl: (page) => `${site.origin}/${page}`,
      siteRequests: () => site.seen.map((request) => `${request.method} ${request.url}`),
    });
    await context.close();
    await site.close();
    fs.rmSync(profile, { recursive: true, force: true });
  },
});

/** Markerar ett stycke med trippelklick och öppnar snabbmenyn – med riktig mus. */
async function selectAndRightClick(page: Page, selector: string): Promise<string> {
  await page.bringToFront();
  const point = await page.evaluate((target) => {
    const box = document.querySelector(target)!.getBoundingClientRect();
    return {
      x: window.screenX + (window.outerWidth - window.innerWidth) / 2 + box.x + 40,
      y: window.screenY + (window.outerHeight - window.innerHeight) + box.y + box.height / 2,
    };
  }, selector);
  xdotool('mousemove', String(Math.round(point.x)), String(Math.round(point.y)));
  xdotool('click', '--repeat', '3', '--delay', '60', '1');
  await expect.poll(() => page.evaluate(() => window.getSelection()?.toString().trim() ?? '')).not.toBe('');
  const selected = await page.evaluate(() => window.getSelection()?.toString().trim() ?? '');
  xdotool('click', '3');
  await sleep(900);
  return selected;
}

/**
 * Väljer tilläggets kommando i snabbmenyn. Tilläggets rad ligger näst sist
 * (sist ligger "Inspektera"); testet bekräftar efteråt att rätt sak hände.
 */
async function chooseExtensionItem(): Promise<void> {
  for (const key of ['Up', 'Up', 'Return']) {
    xdotool('key', key);
    await sleep(200);
  }
}

/** Kör kod i sidopanelen via felsökningsporten. */
async function inSidePanel<T>(browser: Browser, expression: string): Promise<T> {
  const targets = (await (await fetch(`http://127.0.0.1:${browser.debugPort}/json/list`)).json()) as Array<{
    url: string;
    webSocketDebuggerUrl: string;
  }>;
  const target = targets.find(
    (entry) => entry.url === `chrome-extension://${browser.extensionId}/panel.html`,
  );
  if (!target)
    throw new Error(`Sidopanelen hittades inte bland: ${targets.map((entry) => entry.url).join(', ')}`);
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  try {
    await new Promise<void>((resolve, reject) => {
      socket.addEventListener('open', () => resolve(), { once: true });
      socket.addEventListener('error', () => reject(new Error('kunde inte ansluta till sidopanelen')), {
        once: true,
      });
    });
    const reply = new Promise<T>((resolve, reject) => {
      socket.addEventListener('message', (event) => {
        const message = JSON.parse(String(event.data)) as {
          id?: number;
          result?: { result?: { value?: T }; exceptionDetails?: unknown };
        };
        if (message.id !== 1) return;
        if (message.result?.exceptionDetails)
          reject(new Error(JSON.stringify(message.result.exceptionDetails)));
        else resolve(message.result?.result?.value as T);
      });
    });
    socket.send(
      JSON.stringify({
        id: 1,
        method: 'Runtime.evaluate',
        params: { expression, returnByValue: true, awaitPromise: true },
      }),
    );
    return await reply;
  } finally {
    socket.close();
  }
}

const sidePanelContexts = (sw: Worker): Promise<string[]> =>
  sw.evaluate(async () =>
    (await chrome.runtime.getContexts({ contextTypes: ['SIDE_PANEL'] })).map(
      (entry) => entry.documentUrl ?? '',
    ),
  );

const READ_PANEL = `(() => ({
  ready: document.body.dataset.ready === 'true',
  mode: document.getElementById('mode')?.textContent ?? '',
  summary: document.getElementById('result-summary')?.textContent ?? '',
  demo: document.querySelector('.banner-demo')?.textContent ?? '',
  disclaimer: document.querySelector('.disclaimer')?.textContent ?? '',
  claims: [...document.querySelectorAll('article.claim')].map((node) => ({
    verdict: node.getAttribute('data-verdict'),
    text: node.querySelector('.claim-text')?.textContent ?? '',
    links: [...node.querySelectorAll('ol.sources a')].map((link) => link.getAttribute('href')),
  })),
}))()`;

interface PanelState {
  ready: boolean;
  mode: string;
  summary: string;
  demo: string;
  disclaimer: string;
  claims: Array<{ verdict: string | null; text: string; links: string[] }>;
}

test.describe('riktig användargest i ett riktigt fönster', () => {
  test('markera → högerklicka → välj kommandot → faktarutan visas i sidopanelen', async ({ browser_ }) => {
    const { context, sw } = browser_;
    const page = context.pages()[0] ?? (await context.newPage());
    await page.goto(browser_.siteUrl('nyhet'));
    const before = await page.evaluate(() => ({
      html: document.documentElement.outerHTML,
      events: JSON.stringify((window as unknown as { __events: unknown }).__events),
    }));
    expect(await sidePanelContexts(sw)).toEqual([]);

    const selected = await selectAndRightClick(page, '#falskt');
    expect(selected).toBe('Exempelköpings kommun hade 75 000 invånare vid utgången av 2023.');
    // Att bara markera och högerklicka startar ingenting.
    expect(await sidePanelContexts(sw)).toEqual([]);
    expect(await sw.evaluate(() => chrome.storage.session.get(null))).toEqual({});

    await chooseExtensionItem();
    await expect
      .poll(() => sidePanelContexts(sw))
      .toEqual([`chrome-extension://${browser_.extensionId}/panel.html`]);
    await expect
      .poll(async () => (await inSidePanel<PanelState>(browser_, READ_PANEL)).claims.length)
      .toBe(1);

    const panel = await inSidePanel<PanelState>(browser_, READ_PANEL);
    expect(panel.mode).toBe(sv.modeDemo);
    expect(panel.claims[0]).toMatchObject({ verdict: 'MOTSAGS_AV_KALLOR', text: selected });
    expect(panel.claims[0]?.links.length).toBeGreaterThanOrEqual(2);
    for (const link of panel.claims[0]?.links ?? [])
      expect(link).toMatch(/^https:\/\/example\.(org|com|net)\/syntetisk-testdata\//);
    expect(panel.demo).toBe(sv.syntheticTag);
    expect(panel.disclaimer).toBe(sv.disclaimer);

    // Den väntande texten är förbrukad, och ingen ny flik eller nytt fönster öppnades.
    expect(await sw.evaluate(() => chrome.storage.session.get(null))).toEqual({});
    expect(context.pages().map((entry) => entry.url())).toEqual([browser_.siteUrl('nyhet')]);
    // Webbsidan är orörd: samma HTML, inga klick på sidans knappar, inga formulär skickade.
    const after = await page.evaluate(() => ({
      html: document.documentElement.outerHTML,
      events: JSON.stringify((window as unknown as { __events: unknown }).__events),
    }));
    expect(after).toEqual(before);
    expect(browser_.siteRequests().filter((entry) => !entry.endsWith('/favicon.ico'))).toEqual([
      'GET /nyhet',
    ]);
  });

  test('en ny markering ersätter den gamla i samma sidopanel, även på en engelsk sida', async ({
    browser_,
  }) => {
    const { context, sw } = browser_;
    const page = context.pages()[0] ?? (await context.newPage());
    await page.goto(browser_.siteUrl('nyhet'));
    await selectAndRightClick(page, '#korrekt');
    await chooseExtensionItem();
    await expect.poll(async () => (await sidePanelContexts(sw)).length).toBe(1);
    await expect
      .poll(async () => (await inSidePanel<PanelState>(browser_, READ_PANEL)).claims[0]?.verdict)
      .toBe('BELAGT');

    await page.goto(browser_.siteUrl('news-en'));
    const selected = await selectAndRightClick(page, '#false');
    await chooseExtensionItem();
    await expect
      .poll(async () => (await inSidePanel<PanelState>(browser_, READ_PANEL)).claims[0]?.text)
      .toBe(selected);
    const panel = await inSidePanel<PanelState>(browser_, READ_PANEL);
    expect(panel.claims).toHaveLength(1);
    expect(panel.claims[0]?.verdict).toBe('MOTSAGS_AV_KALLOR');
    expect(await sidePanelContexts(sw)).toHaveLength(1);
  });

  test('visningsläget "eget fönster" öppnar faktarutan i ett separat fönster', async ({ browser_ }) => {
    const { context, sw } = browser_;
    await sw.evaluate(() => chrome.storage.local.set({ settings: { display: 'window', uiLanguage: 'en' } }));
    // Menyn registreras om när inställningen ändras.
    await sleep(500);
    const page = context.pages()[0] ?? (await context.newPage());
    await page.goto(browser_.siteUrl('blogg'));
    const selected = await selectAndRightClick(page, '#asikt');
    const opened = context.waitForEvent('page');
    await chooseExtensionItem();
    const panel = await opened;
    await panel.waitForSelector('body[data-ready="true"]');
    expect(panel.url()).toBe(`chrome-extension://${browser_.extensionId}/panel.html?view=window`);
    await expect(panel.locator('article.claim')).toHaveCount(1);
    await expect(panel.locator('article.claim')).toHaveAttribute('data-verdict', 'INTE_KONTROLLERBART');
    await expect(panel.locator('.claim-text')).toHaveText(selected);
    await expect(panel.locator('.verdict-badge')).toContainText(en.verdict.INTE_KONTROLLERBART);
    expect(await sidePanelContexts(sw)).toEqual([]);
  });
});
