/**
 * Gemensamma delar för e2e-testerna. Varje test får en egen Chromium med en
 * tom profil där det byggda tillägget (dist/) är inläst som "unpacked".
 */
import fs from 'node:fs';
import type http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  test as base,
  chromium,
  expect,
  type BrowserContext,
  type Page,
  type Worker,
} from '@playwright/test';
import { createProxyServer, type LogEvent, type ServerConfig } from '../../proxy/server';
import type { Settings } from '../../src/core/types';
import { messages, type Messages } from '../../src/i18n';
import { closeServer, listen, startServer, type SeenRequest, type TestServer } from '../helpers/http';
import {
  assessment,
  cite,
  discovery,
  fakeBackend,
  fakeFetcher,
  opened,
  PIPELINE,
  type FakeBackend,
} from '../helpers/proxy-fakes';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const DIST = path.resolve(HERE, '../../dist');
const SITE_DIR = path.join(HERE, 'fixtures/site');

export const sv: Messages = messages('sv');
export const en: Messages = messages('en');

export interface Site extends TestServer {
  url(page: 'nyhet' | 'blogg' | 'forum' | 'news-en'): string;
}

export interface Guard {
  /** Fel i tilläggets sidor eller service worker (konsolfel, undantag, CSP-brott). */
  problems: string[];
  /** Tillåt förväntade fel i just det här testet. */
  allow(pattern: RegExp): void;
  /** Alla nätverksanrop som inte går till tilläggets egna filer och som webbläsaren släppte iväg. */
  external: string[];
  /** Försök som webbläsaren själv stoppade (CSP) innan något lämnade datorn. */
  blocked: string[];
}

export interface Proxy {
  origin: string;
  port: number;
  backend: FakeBackend;
  logs: LogEvent[];
  /** Råa HTTP-förfrågningar som nått proxyn. */
  seen: Array<Pick<SeenRequest, 'method' | 'url' | 'headers'> & { body: string }>;
  close(): Promise<void>;
}

export const PROXY_PAGE_A = 'https://statistik.example/befolkning-2023';
export const PROXY_PAGE_B = 'https://tidning.example/nyheter/befolkning';
const PROXY_TEXT =
  'Folkmängden i Exempelköpings kommun uppgick den 31 december 2023 till 52 300 personer enligt registret.';
const PROXY_QUOTE = 'uppgick den 31 december 2023 till 52 300 personer';
// En annan sida med egen formulering: två sidor med samma text räknas som en källa.
const PROXY_TEXT_B =
  'Vid årsskiftet 2023/2024 bodde 52 300 personer i Exempelköpings kommun, skriver den syntetiska tidningen.';
const PROXY_QUOTE_B = 'bodde 52 300 personer i Exempelköpings kommun';

interface Fixtures {
  context: BrowserContext;
  sw: Worker;
  extensionId: string;
  site: Site;
  guard: Guard;
  startProxy: (options?: {
    backend?: FakeBackend;
    config?: Partial<ServerConfig>;
    allowExtension?: boolean;
  }) => Promise<Proxy>;
}

export const test = base.extend<Fixtures>({
  context: async ({}, use) => {
    const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'faktakoll-e2e-'));
    const context = await chromium.launchPersistentContext(profile, {
      channel: 'chromium',
      headless: true,
      args: [`--disable-extensions-except=${DIST}`, `--load-extension=${DIST}`],
    });
    await use(context);
    await context.close();
    fs.rmSync(profile, { recursive: true, force: true });
  },

  sw: async ({ context }, use) => {
    await use(await serviceWorker(context));
  },

  extensionId: async ({ sw }, use) => {
    await use(new URL(sw.url()).host);
  },

  site: async ({}, use) => {
    const server = await startServer((request, response) => {
      const name = /^\/(nyhet|blogg|forum|news-en)$/.exec(request.url)?.[1];
      if (request.method === 'GET' && name) {
        response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        response.end(fs.readFileSync(path.join(SITE_DIR, `${name}.html`)));
        return;
      }
      response.writeHead(request.method === 'GET' ? 404 : 200, { 'Content-Type': 'text/plain' });
      response.end('');
    });
    const site: Site = Object.assign(server, {
      url: (page: string) => `${server.origin}/${page}`,
    });
    await use(site);
    await server.close();
  },

  guard: [
    async ({ context, sw }, use) => {
      const problems: string[] = [];
      const external: string[] = [];
      const allowed: RegExp[] = [];
      const record = (text: string): void => {
        if (!allowed.some((pattern) => pattern.test(text))) problems.push(text);
      };
      const watch = (page: Page): void => {
        page.on('console', (message) => {
          if (!page.url().startsWith('chrome-extension://')) return;
          if (message.type() === 'error' || message.type() === 'warning')
            record(`${message.type()}: ${message.text()}`);
        });
        page.on('pageerror', (error) => {
          if (page.url().startsWith('chrome-extension://')) record(`pageerror: ${error.message}`);
        });
      };
      context.pages().forEach(watch);
      context.on('page', watch);
      sw.on('console', (message) => {
        if (message.type() === 'error' || message.type() === 'warning')
          record(`sw ${message.type()}: ${message.text()}`);
      });
      const blocked: string[] = [];
      context.on('request', (request) => {
        const url = request.url();
        if (!url.startsWith('chrome-extension://') && !url.startsWith('about:') && !url.startsWith('data:'))
          external.push(`${request.method()} ${url}`);
      });
      context.on('requestfailed', (request) => {
        // Stoppat av tilläggets CSP: förfrågan skapades men skickades aldrig.
        if (!/^csp$|ERR_BLOCKED_BY_CSP/.test(request.failure()?.errorText ?? '')) return;
        const entry = `${request.method()} ${request.url()}`;
        const index = external.indexOf(entry);
        if (index !== -1) external.splice(index, 1);
        blocked.push(entry);
      });
      await use({ problems, external, blocked, allow: (pattern) => void allowed.push(pattern) });
      expect(
        problems.filter((text) => !allowed.some((pattern) => pattern.test(text))),
        'oväntade fel i tilläggets sidor eller service worker',
      ).toEqual([]);
    },
    { auto: true },
  ],

  startProxy: async ({ extensionId }, use) => {
    const running: http.Server[] = [];
    await use(async (options = {}) => {
      const backend =
        options.backend ??
        fakeBackend({
          discover: (input) =>
            discovery([{ claim: input.text.slice(0, 300), urls: [PROXY_PAGE_A, PROXY_PAGE_B] }]),
          assess: {
            assessments: [
              assessment('c1', {
                sources: [
                  cite('c1-s1', PROXY_QUOTE, { tier: 'OFFICIELL_STATISTIK' }),
                  cite('c1-s2', PROXY_QUOTE_B),
                ],
              }),
            ],
          },
        });
      const logs: LogEvent[] = [];
      const seen: Proxy['seen'] = [];
      const server = createProxyServer({
        config: {
          allowedOrigins: options.allowExtension === false ? [] : [`chrome-extension://${extensionId}`],
          requestsPerMinute: 100,
          requestTimeoutMs: 20_000,
          pipeline: PIPELINE,
          ...options.config,
        },
        backend,
        // Hämtningstiden är "nu": webbläsaren kör med riktig klocka, och källor
        // med hämtningstid i framtiden stryks av tilläggets kontroller.
        fetcher: fakeFetcher({
          [PROXY_PAGE_A]: opened(PROXY_PAGE_A, PROXY_TEXT, { retrievedAt: new Date().toISOString() }),
          [PROXY_PAGE_B]: opened(PROXY_PAGE_B, PROXY_TEXT_B, { retrievedAt: new Date().toISOString() }),
        }),
        log: (event) => logs.push(event),
      });
      // Bokför råa förfrågningar vid sidan av proxyns egen hantering.
      server.on('request', (request: http.IncomingMessage) => {
        const entry = {
          method: request.method ?? '',
          url: request.url ?? '',
          headers: request.headers,
          body: '',
        };
        seen.push(entry);
        request.on('data', (chunk: Buffer) => (entry.body += chunk.toString('utf8')));
      });
      running.push(server);
      const port = await listen(server);
      return {
        origin: `http://127.0.0.1:${port}`,
        port,
        backend,
        logs,
        seen,
        close: () => closeServer(server),
      };
    });
    await Promise.all(running.map((server) => closeServer(server).catch(() => undefined)));
  },
});

export { expect };

export async function serviceWorker(context: BrowserContext): Promise<Worker> {
  const [existing] = context.serviceWorkers();
  return existing ?? (await context.waitForEvent('serviceworker', { timeout: 15_000 }));
}

/** Sparar inställningar direkt i tilläggets lokala lagring (samma nyckel som inställningssidan använder). */
export async function setSettings(context: BrowserContext, settings: Partial<Settings>): Promise<void> {
  const sw = await serviceWorker(context);
  await sw.evaluate(async (value) => {
    const current = ((await chrome.storage.local.get('settings'))['settings'] ?? {}) as Record<
      string,
      unknown
    >;
    await chrome.storage.local.set({ settings: { ...current, ...value } });
  }, settings);
}

/** Markerar ett stycke med riktiga musklick (trippelklick) och returnerar det webbläsaren ser som markerat. */
export async function selectParagraph(page: Page, selector: string): Promise<string> {
  await page.locator(selector).click({ clickCount: 3 });
  const selected = await page.evaluate(() => window.getSelection()?.toString() ?? '');
  expect(selected.trim().length, 'stycket ska vara markerat').toBeGreaterThan(0);
  return selected;
}

/**
 * Utlöser högerklickskommandot ”Faktagranska markerad text”.
 *
 * Webbläsarens egen snabbmeny går inte att klicka i från ett huvudlöst
 * test, så händelsen levereras till tilläggets riktiga lyssnare med exakt de
 * uppgifter Chrome skickar: menyalternativets id, den markerade texten och fliken.
 */
export async function chooseMenuCommand(
  context: BrowserContext,
  selectionText: string | undefined,
): Promise<void> {
  const sw = await serviceWorker(context);
  await sw.evaluate(async (text) => {
    const stored = (await chrome.storage.local.get('settings'))['settings'] as
      { display?: string } | undefined;
    const display = stored?.display === 'window' ? 'window' : 'sidepanel';
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    const info = {
      menuItemId: `faktakoll-granska:${display}`,
      editable: false,
      pageUrl: 'https://skickas-aldrig-vidare.example/',
      ...(text === null ? {} : { selectionText: text }),
    };
    (chrome.contextMenus.onClicked as unknown as { dispatch(info: unknown, tab: unknown): void }).dispatch(
      info,
      tab,
    );
  }, selectionText ?? null);
}

const isPanel = (page: Page): boolean => page.url().includes('/panel.html');

/** Panelen (det egna fönstret) – öppnas av tillägget när kommandot valts. */
export async function panelPage(context: BrowserContext): Promise<Page> {
  const page =
    context.pages().find(isPanel) ??
    (await context.waitForEvent('page', { predicate: isPanel, timeout: 15_000 }));
  await page.waitForSelector('body[data-ready="true"]');
  return page;
}

/** Markera → välj kommandot → vänta på panelen. */
export async function factCheck(context: BrowserContext, selectionText: string | undefined): Promise<Page> {
  await chooseMenuCommand(context, selectionText);
  return panelPage(context);
}

export async function openExtensionPage(
  context: BrowserContext,
  extensionId: string,
  file: string,
): Promise<Page> {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/${file}`);
  await page.waitForSelector('body[data-ready="true"]');
  return page;
}

export const claims = (panel: Page): ReturnType<Page['locator']> => panel.locator('article.claim');
