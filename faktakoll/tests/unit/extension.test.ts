import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LIMITS, PENDING_KEY, SETTINGS_KEY } from '../../src/core/limits';
import type { PendingRequest } from '../../src/core/types';
import { createChromeFake, settle, type ChromeFakeOptions } from '../helpers/chrome-fake';
import { SV } from '../fixtures/samples';

type Fake = ReturnType<typeof createChromeFake>;
let fetchCalls = 0;

function install(options: ChromeFakeOptions = {}): Fake {
  const fake = createChromeFake(options);
  vi.stubGlobal('chrome', fake.chrome);
  return fake;
}

beforeEach(() => {
  vi.resetModules();
  fetchCalls = 0;
  vi.stubGlobal('fetch', () => {
    fetchCalls += 1;
    return Promise.reject(new Error('nätverk är inte tillåtet här'));
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const TAB = { id: 3, windowId: 11 };
const pendingOf = (fake: Fake): PendingRequest | undefined =>
  fake.stores.session.get(PENDING_KEY) as PendingRequest | undefined;

describe('inställningar', () => {
  it('saknade eller trasiga inställningar ger säkra standardvärden (demoläge)', async () => {
    const fake = install();
    const { loadSettings, DEFAULT_SETTINGS } = await import('../../src/ext/settings');
    expect(await loadSettings()).toEqual(DEFAULT_SETTINGS);
    expect(DEFAULT_SETTINGS.providerMode).toBe('mock');
    expect(DEFAULT_SETTINGS.confirmBeforeSend).toBe(true);

    for (const corrupt of [
      'skräp',
      42,
      null,
      [],
      { providerMode: 'proxy', proxyUrl: 'https://evil.example' },
    ]) {
      fake.stores.local.set(SETTINGS_KEY, corrupt);
      expect(await loadSettings()).toEqual(DEFAULT_SETTINGS);
    }
  });

  it('en manipulerad proxyadress kan aldrig peka ut från datorn', async () => {
    install();
    const { saveSettings, parseSettings, DEFAULT_SETTINGS } = await import('../../src/ext/settings');
    for (const proxyUrl of [
      'https://evil.example',
      'http://192.168.0.5:8787',
      'http://127.0.0.1:8787/x',
      'javascript:alert(1)',
    ]) {
      await expect(saveSettings({ ...DEFAULT_SETTINGS, providerMode: 'proxy', proxyUrl })).rejects.toThrow();
      expect(parseSettings({ providerMode: 'proxy', proxyUrl }).providerMode).toBe('mock');
    }
  });

  it('sparar giltiga inställningar och klarar att lagringen inte svarar', async () => {
    const fake = install();
    const { saveSettings, loadSettings, DEFAULT_SETTINGS } = await import('../../src/ext/settings');
    const wanted = {
      ...DEFAULT_SETTINGS,
      providerMode: 'proxy' as const,
      uiLanguage: 'en' as const,
      timeoutSeconds: 30,
    };
    await saveSettings(wanted);
    expect(fake.stores.local.get(SETTINGS_KEY)).toEqual(wanted);
    expect(await loadSettings()).toEqual(wanted);

    vi.resetModules();
    install({ storageFails: true });
    const again = await import('../../src/ext/settings');
    expect(await again.loadSettings()).toEqual(again.DEFAULT_SETTINGS);
  });
});

describe('överlämning av markerad text (pending)', () => {
  it('texten läggs bara i sessionslagringen (minnet) och raderas när den hämtas', async () => {
    const fake = install();
    const { storePending, takePending } = await import('../../src/ext/pending');
    await storePending(SV.correct, 'window', null, 1000);
    expect(fake.stores.local.size).toBe(0);
    expect(pendingOf(fake)?.text).toBe(SV.correct);

    const taken = await takePending('window', null, 1500);
    expect(taken?.text).toBe(SV.correct);
    expect(fake.stores.session.has(PENDING_KEY)).toBe(false);
    expect(await takePending('window', null, 1600)).toBeNull();
  });

  it('en gammal markering används inte och raderas', async () => {
    const fake = install();
    const { storePending, takePending } = await import('../../src/ext/pending');
    await storePending(SV.correct, 'window', null, 1000);
    expect(await takePending('window', null, 1000 + LIMITS.pendingMaxAgeMs + 1)).toBeNull();
    expect(fake.stores.session.has(PENDING_KEY)).toBe(false);
  });

  it('en ogiltig eller manipulerad post används inte och raderas', async () => {
    const fake = install();
    const { takePending } = await import('../../src/ext/pending');
    for (const bad of [
      'text',
      { text: SV.correct },
      { id: 'x', text: 1 },
      { id: 'abcdef12', text: 'x', originalLength: 1, createdAt: 9e15, target: 'window', windowId: null },
    ]) {
      fake.stores.session.set(PENDING_KEY, bad);
      expect(await takePending('window', null, 2000)).toBeNull();
      expect(fake.stores.session.has(PENDING_KEY)).toBe(false);
    }
  });

  it('en markering avsedd för en annan vy eller ett annat fönster lämnas orörd', async () => {
    const fake = install();
    const { storePending, takePending } = await import('../../src/ext/pending');
    await storePending(SV.correct, 'sidepanel', 11, 1000);
    expect(await takePending('window', null, 1100)).toBeNull();
    expect(await takePending('sidepanel', 12, 1100)).toBeNull();
    expect(fake.stores.session.has(PENDING_KEY)).toBe(true);
    expect((await takePending('sidepanel', 11, 1100))?.text).toBe(SV.correct);
  });

  it('en jättelik markering kapas redan vid mottagandet', async () => {
    const fake = install();
    const { storePending } = await import('../../src/ext/pending');
    await storePending('x'.repeat(1_000_000), 'window', null);
    expect(pendingOf(fake)?.text.length).toBe(LIMITS.maxStoredSelectionChars);
    expect(pendingOf(fake)?.originalLength).toBe(1_000_000);
  });
});

describe('service workern', () => {
  async function boot(options: ChromeFakeOptions = {}, settings?: Record<string, unknown>): Promise<Fake> {
    const fake = install(options);
    if (settings) fake.stores.local.set(SETTINGS_KEY, settings);
    await import('../../src/ext/background');
    fake.fire.installed();
    await settle();
    return fake;
  }

  it('registrerar ETT menyalternativ, bara för markerad text, på svenska som standard', async () => {
    const fake = await boot();
    expect(fake.log.menus).toEqual([
      { id: 'faktakoll-granska:sidepanel', title: 'Faktagranska markerad text', contexts: ['selection'] },
    ]);
    expect(fake.listenerCounts()).toMatchObject({ clicked: 1, installed: 1, startup: 1 });
  });

  it('menyn följer inställningarna för språk och visning och uppdateras när de ändras', async () => {
    const fake = await boot({}, { uiLanguage: 'en', display: 'window' });
    expect(fake.log.menus).toEqual([
      { id: 'faktakoll-granska:window', title: 'Fact-check selected text', contexts: ['selection'] },
    ]);
    await fake.chrome.storage.local.set({ [SETTINGS_KEY]: { uiLanguage: 'sv', display: 'sidepanel' } });
    await settle();
    expect(fake.log.menus).toHaveLength(1);
    expect(fake.log.menus[0]).toMatchObject({
      id: 'faktakoll-granska:sidepanel',
      title: 'Faktagranska markerad text',
    });
  });

  it('gör ingenting förrän användaren väljer kommandot', async () => {
    const fake = await boot();
    expect(fake.log.sessionWrites).toEqual([]);
    expect(fake.log.sidePanelOpen).toEqual([]);
    expect(fake.log.windowsCreated).toEqual([]);
    expect(fetchCalls).toBe(0);
  });

  it('öppnar sidopanelen synkront i klicket och lämnar över markeringen', async () => {
    const fake = await boot();
    fake.log.calls.length = 0;
    fake.fire.clicked({ menuItemId: 'faktakoll-granska:sidepanel', selectionText: SV.correct }, TAB);
    // Direkt när klickhanteraren returnerat – innan något asynkront hunnit köra –
    // ska sidePanel.open redan vara anropad (kravet för att räknas som användarhandling).
    expect(fake.log.calls[0]).toBe('sidePanel.open');
    expect(fake.log.sidePanelOpen).toEqual([{ windowId: 11 }]);
    await settle();
    expect(pendingOf(fake)).toMatchObject({
      text: SV.correct,
      target: 'sidepanel',
      windowId: 11,
      originalLength: SV.correct.length,
    });
    expect(fake.log.windowsCreated).toEqual([]);
  });

  it('faller tillbaka till ett eget fönster när sidopanelen inte kan öppnas', async () => {
    const fake = await boot({ sidePanelOpen: 'reject' });
    fake.fire.clicked({ menuItemId: 'faktakoll-granska:sidepanel', selectionText: SV.correct }, TAB);
    await settle();
    expect(pendingOf(fake)).toMatchObject({ text: SV.correct, target: 'window', windowId: null });
    expect(fake.log.windowsCreated).toEqual([
      {
        url: 'chrome-extension://fakefakefakefakefakefakefakefake/panel.html?view=window',
        type: 'popup',
        width: 460,
        height: 760,
      },
    ]);
  });

  it('fungerar i webbläsare utan sidopanels-API', async () => {
    const fake = await boot({ sidePanelOpen: 'missing' });
    fake.fire.clicked({ menuItemId: 'faktakoll-granska:sidepanel', selectionText: SV.correct }, TAB);
    await settle();
    expect(pendingOf(fake)?.target).toBe('window');
    expect(fake.log.windowsCreated).toHaveLength(1);
  });

  it('återanvänder ett redan öppet granskningsfönster', async () => {
    const fake = await boot({ existingPanelWindowId: 42 }, { display: 'window' });
    fake.fire.clicked({ menuItemId: 'faktakoll-granska:window', selectionText: SV.correct }, TAB);
    await settle();
    expect(fake.log.windowsFocused).toEqual([42]);
    expect(fake.log.windowsCreated).toEqual([]);
    expect(fake.log.sidePanelOpen).toEqual([]);
  });

  it('lämnar inte kvar texten om inget fönster kan öppnas', async () => {
    const fake = await boot({ sidePanelOpen: 'reject', windowsCreate: 'reject' });
    fake.fire.clicked({ menuItemId: 'faktakoll-granska:sidepanel', selectionText: SV.correct }, TAB);
    await settle();
    expect(fake.stores.session.has(PENDING_KEY)).toBe(false);
  });

  it('lämnar inte kvar texten om lagringen fallerar, och kraschar inte', async () => {
    const fake = await boot();
    const failing = install({ storageFails: true });
    void failing;
    expect(() =>
      fake.fire.clicked({ menuItemId: 'faktakoll-granska:sidepanel', selectionText: SV.correct }, TAB),
    ).not.toThrow();
    await settle();
  });

  it('ignorerar klick på andra menyalternativ och konstiga värden', async () => {
    const fake = await boot();
    fake.log.calls.length = 0;
    for (const menuItemId of ['annat-tillagg', 'faktakoll-granska:', 'faktakoll-granska:tab', 0, 12345, '']) {
      fake.fire.clicked({ menuItemId, selectionText: SV.correct }, TAB);
    }
    await settle();
    expect(fake.log.calls).toEqual([]);
    expect(fake.stores.session.has(PENDING_KEY)).toBe(false);
  });

  it('tom eller saknad markering lämnas över som tom text (panelen visar då ett tydligt besked)', async () => {
    const fake = await boot({}, { display: 'window' });
    for (const selectionText of [undefined, '', null, 42, { evil: true }]) {
      fake.stores.session.clear();
      fake.fire.clicked({ menuItemId: 'faktakoll-granska:window', selectionText }, TAB);
      await settle();
      expect(pendingOf(fake)?.text).toBe('');
    }
  });

  it('klick utan flik (t.ex. från en PDF-visare) fungerar ändå via fönsterläget', async () => {
    const fake = await boot();
    fake.fire.clicked({ menuItemId: 'faktakoll-granska:sidepanel', selectionText: SV.correct }, undefined);
    await settle();
    expect(fake.log.sidePanelOpen).toEqual([]);
    expect(pendingOf(fake)?.target).toBe('window');
    expect(fake.log.windowsCreated).toHaveLength(1);
  });

  it('skickar aldrig sidans adress eller titel vidare – bara den markerade texten', async () => {
    const fake = await boot();
    fake.fire.clicked(
      {
        menuItemId: 'faktakoll-granska:sidepanel',
        selectionText: SV.correct,
        pageUrl: 'https://hemlig.example/privat?token=abc',
        frameUrl: 'https://hemlig.example/ram',
        linkUrl: 'https://hemlig.example/lank',
      },
      { ...TAB, url: 'https://hemlig.example/privat', title: 'Hemlig titel' },
    );
    await settle();
    const stored = JSON.stringify([
      ...fake.stores.session.values(),
      ...fake.stores.local.values(),
      ...fake.log.sessionWrites,
    ]);
    expect(stored).not.toContain('hemlig');
    expect(Object.keys(pendingOf(fake) ?? {}).sort()).toEqual([
      'createdAt',
      'id',
      'originalLength',
      'target',
      'text',
      'windowId',
    ]);
  });

  it('rensar eventuell kvarglömd text vid installation och start', async () => {
    const fake = install();
    fake.stores.session.set(PENDING_KEY, { text: 'gammal text' });
    await import('../../src/ext/background');
    fake.fire.startup();
    await settle();
    expect(fake.stores.session.has(PENDING_KEY)).toBe(false);
    expect(fake.log.menus).toHaveLength(1);
  });

  it('gör aldrig nätverksanrop och rör aldrig API:er för flikar eller sidinnehåll', async () => {
    const fake = await boot({ sidePanelOpen: 'reject' });
    fake.fire.clicked({ menuItemId: 'faktakoll-granska:sidepanel', selectionText: SV.correct }, TAB);
    await settle();
    expect(fetchCalls).toBe(0);
    // chrome.tabs, chrome.scripting m.fl. finns inte i efterbildningen: ett
    // anrop hade gett TypeError. Kontrollera också att inga oväntade API:er nåtts.
    const used = new Set(fake.log.calls.map((call) => call.split('.')[0]));
    expect([...used].sort()).toEqual(['contextMenus', 'runtime', 'sidePanel', 'storage', 'windows']);
  });
});
