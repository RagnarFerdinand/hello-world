/**
 * Minimal efterbildning av de chrome-API:er tillägget använder.
 * API:er som tillägget INTE får använda (tabs, scripting, cookies …) finns
 * avsiktligt inte här: ett anrop till dem ger TypeError och fäller testet.
 */
type Listener<T extends unknown[]> = (...args: T) => void;
type Changes = Record<string, { oldValue?: unknown; newValue?: unknown }>;

export interface ChromeFakeOptions {
  sidePanelOpen?: 'resolve' | 'reject' | 'missing';
  windowsCreate?: 'resolve' | 'reject';
  existingPanelWindowId?: number | null;
  storageFails?: boolean;
}

export function createChromeFake(options: ChromeFakeOptions = {}) {
  const stores = { local: new Map<string, unknown>(), session: new Map<string, unknown>() };
  const listeners = {
    clicked: [] as Array<Listener<[Record<string, unknown>, Record<string, unknown> | undefined]>>,
    installed: [] as Array<Listener<[]>>,
    startup: [] as Array<Listener<[]>>,
    changed: [] as Array<Listener<[Changes, string]>>,
  };
  const log = {
    /** Alla API-anrop i den ordning de gjordes. */
    calls: [] as string[],
    menus: [] as Array<Record<string, unknown>>,
    sidePanelOpen: [] as unknown[],
    windowsCreated: [] as Array<Record<string, unknown>>,
    windowsFocused: [] as number[],
    sessionWrites: [] as unknown[],
  };

  const area = (name: 'local' | 'session') => ({
    get: (key: string) => {
      log.calls.push(`storage.${name}.get`);
      if (options.storageFails) return Promise.reject(new Error('storage'));
      return Promise.resolve(stores[name].has(key) ? { [key]: structuredClone(stores[name].get(key)) } : {});
    },
    set: (items: Record<string, unknown>) => {
      log.calls.push(`storage.${name}.set`);
      if (options.storageFails) return Promise.reject(new Error('storage'));
      const changes: Changes = {};
      for (const [key, value] of Object.entries(items)) {
        changes[key] = { oldValue: stores[name].get(key), newValue: structuredClone(value) };
        stores[name].set(key, structuredClone(value));
        if (name === 'session') log.sessionWrites.push(structuredClone(value));
      }
      for (const listener of listeners.changed) listener(changes, name);
      return Promise.resolve();
    },
    remove: (key: string) => {
      log.calls.push(`storage.${name}.remove`);
      if (stores[name].has(key)) {
        const changes: Changes = { [key]: { oldValue: stores[name].get(key) } };
        stores[name].delete(key);
        for (const listener of listeners.changed) listener(changes, name);
      }
      return Promise.resolve();
    },
  });

  const chrome = {
    storage: {
      local: area('local'),
      session: area('session'),
      onChanged: { addListener: (listener: Listener<[Changes, string]>) => listeners.changed.push(listener) },
    },
    contextMenus: {
      create: (properties: Record<string, unknown>, callback?: () => void) => {
        log.calls.push('contextMenus.create');
        log.menus.push(properties);
        callback?.();
      },
      removeAll: () => {
        log.calls.push('contextMenus.removeAll');
        log.menus.length = 0;
        return Promise.resolve();
      },
      onClicked: {
        addListener: (listener: (typeof listeners.clicked)[number]) => listeners.clicked.push(listener),
      },
    },
    runtime: {
      lastError: undefined,
      onInstalled: { addListener: (listener: Listener<[]>) => listeners.installed.push(listener) },
      onStartup: { addListener: (listener: Listener<[]>) => listeners.startup.push(listener) },
      getURL: (path: string) => `chrome-extension://fakefakefakefakefakefakefakefake/${path}`,
      getManifest: () => ({ version: '0.0.0-test' }),
      getContexts: () => {
        log.calls.push('runtime.getContexts');
        const id = options.existingPanelWindowId;
        return Promise.resolve(id === null || id === undefined ? [] : [{ windowId: id }]);
      },
      openOptionsPage: () => Promise.resolve(),
    },
    ...(options.sidePanelOpen === 'missing'
      ? {}
      : {
          sidePanel: {
            open: (target: unknown) => {
              log.calls.push('sidePanel.open');
              log.sidePanelOpen.push(target);
              return options.sidePanelOpen === 'reject'
                ? Promise.reject(new Error('no user gesture'))
                : Promise.resolve();
            },
            setPanelBehavior: () => Promise.resolve(),
          },
        }),
    windows: {
      create: (properties: Record<string, unknown>) => {
        log.calls.push('windows.create');
        if (options.windowsCreate === 'reject') return Promise.reject(new Error('blocked'));
        log.windowsCreated.push(properties);
        return Promise.resolve({ id: 99 });
      },
      update: (id: number) => {
        log.calls.push('windows.update');
        log.windowsFocused.push(id);
        return Promise.resolve({ id });
      },
      getCurrent: () => Promise.resolve({ id: 7 }),
    },
  };

  return {
    chrome,
    log,
    stores,
    fire: {
      installed: () => listeners.installed.forEach((listener) => listener()),
      startup: () => listeners.startup.forEach((listener) => listener()),
      clicked: (info: Record<string, unknown>, tab?: Record<string, unknown>) =>
        listeners.clicked.forEach((listener) => listener(info, tab)),
    },
    listenerCounts: () => ({
      clicked: listeners.clicked.length,
      installed: listeners.installed.length,
      startup: listeners.startup.length,
      changed: listeners.changed.length,
    }),
  };
}

/** Låter väntande mikro- och makrouppgifter köra klart. */
export async function settle(rounds = 5): Promise<void> {
  for (let i = 0; i < rounds; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
}
