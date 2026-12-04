import fs from 'node:fs';
import path from 'node:path';
import { DIST, expect, openExtensionPage, sv, test } from './fixtures';

test.describe('installation som uppackat tillägg', () => {
  test('tillägget läses in och service workern startar', async ({ sw, extensionId }) => {
    expect(extensionId).toMatch(/^[a-p]{32}$/);
    expect(sw.url()).toBe(`chrome-extension://${extensionId}/background.js`);
    const manifest = await sw.evaluate(() => chrome.runtime.getManifest());
    const onDisk = JSON.parse(fs.readFileSync(path.join(DIST, 'manifest.json'), 'utf8')) as {
      version: string;
    };
    expect(manifest).toMatchObject({
      manifest_version: 3,
      version: onDisk.version,
      permissions: ['contextMenus', 'sidePanel', 'storage'],
      background: { service_worker: 'background.js' },
    });
    expect(manifest.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(manifest.version).not.toBe('0.0.0');
  });

  test('minsta möjliga behörigheter: ingen åtkomst till webbsidor', async ({ sw, site }) => {
    const granted = await sw.evaluate(() => chrome.permissions.getAll());
    expect([...(granted.permissions ?? [])].sort()).toEqual(['contextMenus', 'sidePanel', 'storage']);
    expect(granted.origins ?? []).toEqual([]);

    const manifest = await sw.evaluate(() => chrome.runtime.getManifest());
    for (const key of [
      'host_permissions',
      'optional_host_permissions',
      'optional_permissions',
      'content_scripts',
      'web_accessible_resources',
      'externally_connectable',
      'chrome_url_overrides',
      'declarative_net_request',
    ]) {
      expect(manifest, key).not.toHaveProperty(key);
    }

    // API:er som kunde läsa, ändra eller övervaka sidor finns inte ens tillgängliga.
    const apis = await sw.evaluate(() => {
      const api = chrome as unknown as Record<string, unknown>;
      return [
        'scripting',
        'cookies',
        'webRequest',
        'declarativeNetRequest',
        'debugger',
        'history',
        'downloads',
        'webNavigation',
        'pageCapture',
        'tabCapture',
        'identity',
        'clipboard',
        'bookmarks',
      ].filter((name) => api[name] !== undefined);
    });
    expect(apis).toEqual([]);

    const hasSiteAccess = await sw.evaluate(
      (origin) => chrome.permissions.contains({ origins: [`${origin}/*`] }),
      site.origin,
    );
    expect(hasSiteAccess).toBe(false);
  });

  test('högerklickskommandot finns och har en lyssnare', async ({ sw }) => {
    // Menyn registreras vid installationen; update lyckas bara om alternativet finns.
    await expect
      .poll(() =>
        sw.evaluate(
          () =>
            new Promise<string>((resolve) => {
              chrome.contextMenus.update('faktakoll-granska:sidepanel', {}, () =>
                resolve(chrome.runtime.lastError?.message ?? 'finns'),
              );
            }),
        ),
      )
      .toBe('finns');
    const missing = await sw.evaluate(
      () =>
        new Promise<string>((resolve) => {
          chrome.contextMenus.update('finns-inte', {}, () =>
            resolve(chrome.runtime.lastError?.message ?? 'finns'),
          );
        }),
    );
    expect(missing).not.toBe('finns');
    expect(await sw.evaluate(() => chrome.contextMenus.onClicked.hasListeners())).toBe(true);
  });

  test('panelen och inställningssidan öppnas utan fel', async ({ context, extensionId }) => {
    const panel = await openExtensionPage(context, extensionId, 'panel.html');
    await expect(panel.locator('h1')).toHaveText('Faktakoll');
    await expect(panel.locator('#view h2')).toHaveText(sv.idleTitle);
    await expect(panel.locator('#mode')).toHaveText(sv.modeDemo);
    await expect(panel.locator('html')).toHaveAttribute('lang', 'sv');

    const options = await openExtensionPage(context, extensionId, 'options.html');
    await expect(options.locator('h1')).toHaveText(sv.optTitle);
    await expect(options.locator('#extension-origin')).toHaveText(`chrome-extension://${extensionId}`);
    await expect(options.locator('#mode-mock')).toBeChecked();
  });

  test('det byggda tillägget innehåller bara lokala filer – ingen fjärrkod', async () => {
    const files: string[] = [];
    const walk = (dir: string): void => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.isDirectory()) walk(path.join(dir, entry.name));
        else files.push(path.relative(DIST, path.join(dir, entry.name)));
      }
    };
    walk(DIST);
    expect(files.sort()).toEqual(
      [
        'background.js',
        'icons/icon-128.png',
        'icons/icon-16.png',
        'icons/icon-32.png',
        'icons/icon-48.png',
        'manifest.json',
        'options.css',
        'options.html',
        'options.js',
        'panel.css',
        'panel.html',
        'panel.js',
      ].sort(),
    );
    for (const file of files.filter((name) => name.endsWith('.html'))) {
      const html = fs.readFileSync(path.join(DIST, file), 'utf8');
      expect(html, file).not.toMatch(/<script[^>]+src=["'](?:https?:)?\/\//i);
      expect(html, file).not.toMatch(/<link[^>]+href=["'](?:https?:)?\/\//i);
      expect(html, file).not.toMatch(/<script(?![^>]*\ssrc=)[^>]*>/i);
      expect(html, file).not.toMatch(/\son[a-z]+\s*=/i);
    }
    for (const file of files.filter((name) => name.endsWith('.js'))) {
      const code = fs.readFileSync(path.join(DIST, file), 'utf8');
      expect(code, file).not.toMatch(/\beval\s*\(|new Function\s*\(|importScripts\s*\(/);
      expect(code, file).not.toMatch(/sk-ant-|api[_-]?key\s*[:=]\s*["'][A-Za-z0-9]/i);
    }
  });
});
