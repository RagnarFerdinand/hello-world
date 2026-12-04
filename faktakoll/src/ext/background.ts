/**
 * Service worker. Gör medvetet väldigt lite:
 *  1. registrerar högerklickskommandot för markerad text
 *  2. tar emot den markerade texten från webbläsaren när användaren väljer det
 *  3. öppnar panelen och lämnar över texten
 *
 * Service workern gör inga nätverksanrop, injicerar ingenting i webbsidor
 * och har ingen behörighet att läsa eller ändra sidinnehåll.
 */
import { LIMITS, SETTINGS_KEY } from '../core/limits';
import { messages } from '../i18n';
import {
  clearPending,
  clearPendingIfId,
  clearStalePending,
  storePending,
  type PendingTarget,
} from './pending';
import { loadSettings } from './settings';

const MENU_PREFIX = 'faktakoll-granska:';

/** Visningsläget kodas i menyalternativets id så att klickhanteraren kan läsa det synkront. */
function menuTarget(menuItemId: string | number): PendingTarget | null {
  if (menuItemId === `${MENU_PREFIX}sidepanel`) return 'sidepanel';
  if (menuItemId === `${MENU_PREFIX}window`) return 'window';
  return null;
}

let menuQueue: Promise<void> = Promise.resolve();

/** Registrerar menyalternativet. Anropen körs i tur och ordning så att det aldrig blir två. */
function registerMenu(): Promise<void> {
  menuQueue = menuQueue
    .then(async () => {
      const settings = await loadSettings();
      await chrome.contextMenus.removeAll();
      chrome.contextMenus.create(
        {
          id: `${MENU_PREFIX}${settings.display}`,
          title: messages(settings.uiLanguage).menuTitle,
          contexts: ['selection'],
        },
        () => void chrome.runtime.lastError,
      );
    })
    .catch(() => undefined);
  return menuQueue;
}

/**
 * Den markerade texten får inte bli liggande om ingen panel hämtar den.
 * Tidtagningen gäller så länge service workern lever; stängs den av dessförinnan
 * rensas posten nästa gång den startar (clearStalePending nedan).
 */
function expireLater(id: string): void {
  setTimeout(() => void clearPendingIfId(id).catch(() => undefined), LIMITS.pendingMaxAgeMs);
}

function openSidePanel(tab: chrome.tabs.Tab | undefined): Promise<boolean> {
  // Måste anropas synkront i klickhanteraren – annars räknas det inte som en användarhandling.
  try {
    const windowId = tab?.windowId;
    if (typeof chrome.sidePanel?.open !== 'function' || windowId === undefined || windowId < 0) {
      return Promise.resolve(false);
    }
    return chrome.sidePanel.open({ windowId }).then(
      () => true,
      () => false,
    );
  } catch {
    return Promise.resolve(false);
  }
}

async function openWindow(): Promise<boolean> {
  const url = chrome.runtime.getURL('panel.html?view=window');
  try {
    const contexts = await chrome.runtime.getContexts({ contextTypes: ['TAB'], documentUrls: [url] });
    const existing = contexts.find((context) => context.windowId >= 0);
    if (existing) {
      await chrome.windows.update(existing.windowId, { focused: true });
      return true;
    }
  } catch {
    // getContexts saknas i äldre webbläsare – öppna ett nytt fönster.
  }
  try {
    await chrome.windows.create({ url, type: 'popup', width: 460, height: 760 });
    return true;
  } catch {
    return false;
  }
}

async function handOver(
  selection: string,
  target: PendingTarget,
  tab: chrome.tabs.Tab | undefined,
  panelOpened: Promise<boolean>,
): Promise<void> {
  const windowId = tab?.windowId !== undefined && tab.windowId >= 0 ? tab.windowId : null;
  try {
    // Utan ett riktigt fönster (till exempel en markering inne i sidopanelen)
    // kan sidopanelen inte öppnas. Då skrivs ingen post för den – annars
    // skulle en redan öppen panel och det nya fönstret båda ta emot texten.
    if (target === 'sidepanel' && windowId !== null) {
      const pending = await storePending(selection, 'sidepanel', windowId);
      expireLater(pending.id);
      if (await panelOpened) return;
    }
    // Sidopanelen saknas eller gick inte att öppna: använd ett eget fönster.
    const pending = await storePending(selection, 'window', null);
    expireLater(pending.id);
    if (!(await openWindow())) await clearPending();
  } catch {
    await clearPending().catch(() => undefined);
  }
}

chrome.contextMenus.onClicked.addListener((info, tab) => {
  const target = menuTarget(info.menuItemId);
  if (!target) return;
  const panelOpened = target === 'sidepanel' ? openSidePanel(tab) : Promise.resolve(false);
  void handOver(typeof info.selectionText === 'string' ? info.selectionText : '', target, tab, panelOpened);
});

// Varje gång service workern startar: släng en post som blivit för gammal.
void clearStalePending().catch(() => undefined);

chrome.runtime.onInstalled.addListener(() => {
  void clearPending().catch(() => undefined);
  void registerMenu();
  // Klick på verktygsfältets ikon öppnar panelen med instruktioner.
  void chrome.sidePanel?.setPanelBehavior?.({ openPanelOnActionClick: true }).catch(() => undefined);
});

chrome.runtime.onStartup.addListener(() => {
  void clearPending().catch(() => undefined);
  void registerMenu();
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes[SETTINGS_KEY]) void registerMenu();
});
