import type { Page } from '@playwright/test';
import { SV } from '../fixtures/samples';
import { claims, expect, factCheck, selectParagraph, sv, test } from './fixtures';

interface PageState {
  html: string;
  events: { clicks: number; submits: number; inputs: number; mutations: number; messages: number };
  fields: string[];
  cookie: string;
  storage: number;
  url: string;
}

function snapshot(page: Page): Promise<PageState> {
  return page.evaluate(() => ({
    html: document.documentElement.outerHTML,
    events: { ...(window as unknown as { __events: PageState['events'] }).__events },
    fields: [...document.querySelectorAll<HTMLTextAreaElement | HTMLInputElement>('textarea, input')].map(
      (field) => field.value,
    ),
    cookie: document.cookie,
    storage: localStorage.length + sessionStorage.length,
    url: location.href,
  }));
}

test.describe('tillägget publicerar, kommenterar, gillar och ändrar ingenting', () => {
  for (const [name, selector] of [
    ['nyhet', '#korrekt'],
    ['blogg', '#flera'],
    ['forum', '#injektion'],
  ] as const) {
    test(`${name}: sidan är orörd efter en granskning`, async ({ context, site, guard }) => {
      const page = await context.newPage();
      await page.goto(site.url(name));
      const selected = await selectParagraph(page, selector);
      const before = await snapshot(page);
      // Webbläsaren hämtar själv sidans ikon; den räknas inte.
      const requests = (): string[] =>
        site.seen
          .filter((request) => request.url !== '/favicon.ico')
          .map((request) => `${request.method} ${request.url}`);
      const requestsBefore = requests();

      const panel = await factCheck(context, selected);
      await expect(claims(panel).first()).toBeVisible();
      // Använd alla knappar i faktarutan också – inget av det får nå sidan.
      await claims(panel).first().getByRole('button', { name: sv.showMore }).click();
      await claims(panel).first().getByRole('button', { name: sv.report }).click();
      await panel.getByRole('dialog').getByRole('button', { name: sv.close }).click();
      await panel.waitForTimeout(500);

      const after = await snapshot(page);
      // Inga klick, inga formulär, ingen inmatning, inga meddelanden – och inte en
      // enda DOM-ändring sedan ögonblicket före granskningen.
      expect(after.events).toEqual(before.events);
      expect(after.events).toMatchObject({ clicks: 0, submits: 0, inputs: 0, messages: 0 });
      expect(after.html).toBe(before.html);
      expect(after.fields).toEqual(before.fields);
      expect(after.cookie).toBe(before.cookie);
      expect(after.storage).toBe(before.storage);
      expect(after.url).toBe(before.url);
      // Markeringen ligger kvar: tillägget har inte ens rört den.
      expect(await page.evaluate(() => window.getSelection()?.toString() ?? '')).toBe(selected);

      // Webbplatsen har inte fått ett enda anrop efter sidladdningen – varken POST eller GET.
      expect(requests()).toEqual(requestsBefore);
      expect(requestsBefore).toEqual([`GET /${name}`]);
      expect(site.seen.filter((request) => request.method !== 'GET')).toEqual([]);
      // Och tillägget har inte gjort några nätverksanrop alls.
      expect(guard.external.filter((entry) => !entry.startsWith(`GET ${site.origin}/`))).toEqual([]);
    });
  }

  test('inget injiceras i sidan: inga skript, element, attribut eller globala variabler', async ({
    context,
    site,
  }) => {
    const page = await context.newPage();
    await page.goto(site.url('forum'));
    const globalsBefore = await page.evaluate(() => Object.getOwnPropertyNames(window).sort());
    await factCheck(context, await selectParagraph(page, '#parti-a-jobb'));
    const state = await page.evaluate(() => ({
      globals: Object.getOwnPropertyNames(window).sort(),
      foreign: document.querySelectorAll(
        '[class*="faktakoll" i], [id*="faktakoll" i], iframe, [src^="chrome-extension:"], link[href^="chrome-extension:"]',
      ).length,
      scripts: document.scripts.length,
      shadowHosts: [...document.querySelectorAll('*')].filter((node) => node.shadowRoot !== null).length,
      runtime: typeof (window as unknown as { chrome?: { runtime?: { sendMessage?: unknown } } }).chrome
        ?.runtime?.sendMessage,
    }));
    expect(state.globals).toEqual(globalsBefore);
    expect(state.foreign).toBe(0);
    expect(state.scripts).toBe(1);
    expect(state.shadowHosts).toBe(0);
    // Sidan kan inte ens skicka meddelanden till tillägget.
    expect(state.runtime).toBe('undefined');
  });

  test('tillägget har ingen kod som kan publicera: inga formulär, inga POST till webbplatser', async ({
    context,
    site,
    guard,
  }) => {
    const page = await context.newPage();
    await page.goto(site.url('forum'));
    const panel = await factCheck(context, await selectParagraph(page, '#parti-b-jobb'));
    await expect(claims(panel).first()).toBeVisible();
    // Panelen innehåller inga formulär och inga fält som skickas någonstans.
    expect(await panel.locator('form').count()).toBe(0);
    expect(await panel.locator('[action], [formaction]').count()).toBe(0);
    // Alla länkar i panelen är vanliga källänkar som användaren själv måste klicka på.
    const links = await panel
      .locator('a')
      .evaluateAll((nodes) =>
        nodes.map((node) => [
          node.getAttribute('href') ?? '',
          node.getAttribute('target'),
          node.getAttribute('rel'),
        ]),
      );
    expect(links.length).toBeGreaterThan(0);
    for (const [href, target, rel] of links) {
      expect(href).toMatch(/^https:\/\//);
      expect(target).toBe('_blank');
      expect(rel).toContain('noopener');
    }
    // Ingen länk följs automatiskt: inga nya flikar, inga anrop.
    const urls = context.pages().map((entry) => entry.url());
    expect(
      urls.filter(
        (url) =>
          !url.startsWith('chrome-extension://') && !url.startsWith(site.origin) && url !== 'about:blank',
      ),
    ).toEqual([]);
    expect(guard.external.filter((entry) => !entry.startsWith(`GET ${site.origin}/`))).toEqual([]);
  });

  test('ingen bakgrundsaktivitet: utan användarens kommando händer ingenting', async ({
    context,
    site,
    guard,
    sw,
  }) => {
    const page = await context.newPage();
    await page.goto(site.url('nyhet'));
    // Användaren läser, rullar och markerar text – men väljer inte kommandot.
    await selectParagraph(page, '#korrekt');
    await page.mouse.wheel(0, 600);
    await selectParagraph(page, '#falskt');
    await page.waitForTimeout(1500);
    expect(context.pages().filter((entry) => entry.url().includes('/panel.html'))).toEqual([]);
    expect(await sw.evaluate(() => chrome.storage.session.get(null))).toEqual({});
    expect(guard.external.filter((entry) => !entry.startsWith(`GET ${site.origin}/`))).toEqual([]);
    expect(
      site.seen
        .filter((request) => request.url !== '/favicon.ico')
        .map((request) => `${request.method} ${request.url}`),
    ).toEqual(['GET /nyhet']);
  });

  test('utan nätverk fungerar demoläget fullt ut', async ({ context, site }) => {
    const page = await context.newPage();
    await page.goto(site.url('nyhet'));
    const selected = await selectParagraph(page, '#korrekt');
    await context.setOffline(true);
    const panel = await factCheck(context, selected);
    await expect(claims(panel).first()).toHaveAttribute('data-verdict', 'BELAGT');
    await expect(claims(panel).first().locator('.claim-text')).toHaveText(SV.correct);
    await context.setOffline(false);
  });
});
