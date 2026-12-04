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
  vi.useRealTimers();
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

  it('en nyare markering raderas inte av den som hämtar en äldre', async () => {
    const fake = install();
    const { storePending, takePending, clearPendingIfId } = await import('../../src/ext/pending');
    const older = await storePending('äldre text', 'window', null, 1000);
    const newer = await storePending('nyare text', 'window', null, 1200);
    await clearPendingIfId(older.id);
    expect(pendingOf(fake)?.id).toBe(newer.id);

    // Kapplöpning: en ny markering hinner skrivas mellan läsning och radering.
    const get = fake.chrome.storage.session.get;
    let first = true;
    fake.chrome.storage.session.get = async (key: string) => {
      const value = await get(key);
      if (first) {
        first = false;
        await storePending('senaste text', 'window', null, 1300);
      }
      return value;
    };
    expect((await takePending('window', null, 1250))?.text).toBe('nyare text');
    expect(pendingOf(fake)?.text).toBe('senaste text');
    fake.chrome.storage.session.get = get;
    await clearPendingIfId(pendingOf(fake)?.id ?? '');
    expect(fake.stores.session.has(PENDING_KEY)).toBe(false);
  });

  it('gamla, framtidsdaterade och ogiltiga poster rensas – en färsk post ligger kvar', async () => {
    const fake = install();
    const { storePending, clearStalePending } = await import('../../src/ext/pending');
    await storePending(SV.correct, 'sidepanel', 11, 1000);
    await clearStalePending(1000 + LIMITS.pendingMaxAgeMs);
    expect(pendingOf(fake)?.text).toBe(SV.correct);
    await clearStalePending(1000 + LIMITS.pendingMaxAgeMs + 1);
    expect(fake.stores.session.has(PENDING_KEY)).toBe(false);

    await storePending(SV.correct, 'window', null, 60_000);
    await clearStalePending(1000);
    expect(fake.stores.session.has(PENDING_KEY)).toBe(false);

    fake.stores.session.set(PENDING_KEY, { text: 'trasig post' });
    await clearStalePending(1000);
    expect(fake.stores.session.has(PENDING_KEY)).toBe(false);
    // Utan post görs ingenting.
    fake.log.calls.length = 0;
    await clearStalePending(1000);
    expect(fake.log.calls).toEqual(['storage.session.get']);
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
    expect(() =>
      fake.fire.clicked({ menuItemId: 'faktakoll-granska:sidepanel', selectionText: SV.correct }, TAB),
    ).not.toThrow();
    await settle();
    // Ingenting skrevs, varken före eller efter felet, och inget fönster öppnades för en text som inte finns.
    expect(failing.log.sessionWrites).toEqual([]);
    expect(failing.stores.session.has(PENDING_KEY)).toBe(false);
    expect(fake.stores.session.has(PENDING_KEY)).toBe(false);
    expect(failing.log.windowsCreated).toEqual([]);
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

  it('en markering som ingen panel hämtar raderas av sig själv efter tidsgränsen', async () => {
    const fake = await boot();
    // Falska klockor först efter starten: hjälpfunktionen settle() behöver riktiga.
    vi.useFakeTimers();
    try {
      fake.fire.clicked({ menuItemId: 'faktakoll-granska:sidepanel', selectionText: 'första' }, TAB);
      await vi.advanceTimersByTimeAsync(10);
      const first = pendingOf(fake);
      expect(first?.text).toBe('första');

      // En minut senare markeras något nytt. Den äldre postens tidsgräns får inte radera den nya.
      await vi.advanceTimersByTimeAsync(60_000);
      fake.fire.clicked({ menuItemId: 'faktakoll-granska:sidepanel', selectionText: 'andra' }, TAB);
      await vi.advanceTimersByTimeAsync(10);
      expect(pendingOf(fake)?.text).toBe('andra');
      await vi.advanceTimersByTimeAsync(LIMITS.pendingMaxAgeMs - 60_000);
      expect(pendingOf(fake)?.text).toBe('andra');

      await vi.advanceTimersByTimeAsync(60_000);
      expect(fake.stores.session.has(PENDING_KEY)).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('när service workern startar om rensas en för gammal post, men en färsk ligger kvar till panelen', async () => {
    const stale = install();
    const { storePending } = await import('../../src/ext/pending');
    await storePending(SV.correct, 'sidepanel', 11, Date.now() - LIMITS.pendingMaxAgeMs - 1000);
    await import('../../src/ext/background');
    await settle();
    expect(stale.stores.session.has(PENDING_KEY)).toBe(false);

    vi.resetModules();
    const fresh = install();
    const again = await import('../../src/ext/pending');
    await again.storePending(SV.correct, 'sidepanel', 11);
    await import('../../src/ext/background');
    await settle();
    expect(pendingOf(fresh)?.text).toBe(SV.correct);
  });

  it('en markering inne i sidopanelen (utan fönster) lämnas över en enda gång, till ett eget fönster', async () => {
    const fake = await boot();
    fake.log.sessionWrites.length = 0;
    fake.fire.clicked(
      { menuItemId: 'faktakoll-granska:sidepanel', selectionText: SV.correct },
      {
        id: -1,
        windowId: -1,
      },
    );
    await settle();
    expect(fake.log.sidePanelOpen).toEqual([]);
    // Ingen post skrivs för sidopanelen – annars skulle en öppen panel och det nya fönstret båda ta emot texten.
    expect(fake.log.sessionWrites).toHaveLength(1);
    expect(pendingOf(fake)).toMatchObject({ target: 'window', windowId: null, text: SV.correct });
    expect(fake.log.windowsCreated).toHaveLength(1);
  });

  it('menyn byggs om i tur och ordning även när inställningarna ändras tätt', async () => {
    const fake = await boot();
    fake.log.calls.length = 0;
    // Utan att vänta emellan: ombyggnaderna får inte flätas in i varandra.
    for (const uiLanguage of ['en', 'sv', 'en', 'sv', 'en']) {
      void fake.chrome.storage.local.set({ [SETTINGS_KEY]: { uiLanguage } });
    }
    await settle(20);
    // Aldrig två menyalternativ samtidigt, och det sista språket gäller.
    expect(fake.log.menus).toEqual([
      { id: 'faktakoll-granska:sidepanel', title: 'Fact-check selected text', contexts: ['selection'] },
    ]);
    const menuCalls = fake.log.calls.filter((call) => call.startsWith('contextMenus.'));
    expect(menuCalls.length).toBeGreaterThan(0);
    menuCalls.forEach((call, index) =>
      expect(call).toBe(index % 2 === 0 ? 'contextMenus.removeAll' : 'contextMenus.create'),
    );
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
