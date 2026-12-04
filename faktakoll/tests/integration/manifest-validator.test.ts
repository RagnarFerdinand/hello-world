/**
 * Manifestvalideraren ska själv vara pålitlig: den får inte godkänna ett
 * manifest med fler behörigheter eller en uppluckrad CSP. Testet kör skriptet
 * mot en tillfällig katalog och är därför oberoende av om dist/ är byggd.
 */
import { execFile } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const ROOT = path.resolve(__dirname, '../..');
const SCRIPT = path.join(ROOT, 'scripts/validate-manifest.mjs');
const FILES = [
  'background.js',
  'panel.html',
  'panel.js',
  'panel.css',
  'options.html',
  'options.js',
  'options.css',
  ...['16', '32', '48', '128'].map((size) => `icons/icon-${size}.png`),
];

let dir = '';
let original: Record<string, unknown> = {};

beforeAll(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), 'faktakoll-manifest-'));
  await mkdir(path.join(dir, 'icons'));
  for (const file of FILES) await writeFile(path.join(dir, file), 'x');
  original = JSON.parse(await readFile(path.join(ROOT, 'static/manifest.json'), 'utf8')) as Record<
    string,
    unknown
  >;
  // Bygget sätter versionen från package.json; gör detsamma här.
  const pkg = JSON.parse(await readFile(path.join(ROOT, 'package.json'), 'utf8')) as { version: string };
  original['version'] = pkg.version;
});
afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

async function validate(manifest: unknown): Promise<{ code: number; output: string }> {
  await writeFile(path.join(dir, 'manifest.json'), JSON.stringify(manifest));
  return new Promise((resolve) => {
    execFile(process.execPath, [SCRIPT, dir], (error, stdout, stderr) => {
      resolve({ code: error ? Number(error.code ?? 1) : 0, output: `${stdout}${stderr}` });
    });
  });
}

const csp = (): string =>
  (original['content_security_policy'] as { extension_pages: string }).extension_pages;
const withCsp = (value: string): Record<string, unknown> => ({
  ...original,
  content_security_policy: { extension_pages: value },
});

describe('manifestvalideraren', () => {
  it('godkänner projektets eget manifest', async () => {
    const result = await validate(original);
    expect(result.output).toMatch(/Manifestvalidering: OK/);
    expect(result.code).toBe(0);
  });

  it.each([
    [
      'ett direktiv två gånger (det första gäller i webbläsaren)',
      () => `script-src 'self' https://evil.example; ${csp()}`,
    ],
    ['samma direktiv med versaler', () => `SCRIPT-SRC *; ${csp()}`],
    ['ett extra direktiv', () => `${csp()}; script-src-elem https://evil.example`],
    ['ett direktiv saknas', () => csp().replace(/object-src 'none';?\s*/, '')],
    ['unsafe-inline', () => csp().replace("script-src 'self'", "script-src 'self' 'unsafe-inline'")],
    ['unsafe-eval', () => csp().replace("script-src 'self'", "script-src 'self' 'unsafe-eval'")],
    ['anslutning vart som helst', () => csp().replace('http://localhost:*', 'http://localhost:* https://*')],
    ['fjärrskript', () => csp().replace("script-src 'self'", "script-src 'self' https://cdn.example")],
    ['tom CSP', () => ''],
  ])('underkänner en uppluckrad CSP: %s', async (_name, build) => {
    const result = await validate(withCsp(build()));
    expect(result.code).toBe(1);
    expect(result.output).toMatch(/CSP/);
  });

  it.each([
    ['en extra behörighet', { permissions: ['contextMenus', 'sidePanel', 'storage', 'tabs'] }],
    ['activeTab', { permissions: ['contextMenus', 'sidePanel', 'storage', 'activeTab'] }],
    ['värdbehörigheter', { host_permissions: ['<all_urls>'] }],
    ['valfria behörigheter', { optional_permissions: ['scripting'] }],
    ['innehållsskript', { content_scripts: [{ matches: ['<all_urls>'], js: ['x.js'] }] }],
    [
      'resurser åtkomliga för webbsidor',
      { web_accessible_resources: [{ resources: ['panel.html'], matches: ['<all_urls>'] }] },
    ],
    ['meddelanden från webbsidor', { externally_connectable: { matches: ['https://*.example/*'] } }],
    ['Manifest V2', { manifest_version: 2 }],
    ['en annan service worker', { background: { service_worker: 'annan.js' } }],
  ])('underkänner %s', async (_name, change) => {
    const result = await validate({ ...original, ...change });
    expect(result.code).toBe(1);
    expect(result.output).toMatch(/Manifestvalidering: \d+ fel/);
  });

  it('underkänner ett manifest som pekar på filer som saknas', async () => {
    const empty = await mkdtemp(path.join(os.tmpdir(), 'faktakoll-tom-'));
    try {
      await writeFile(path.join(empty, 'manifest.json'), JSON.stringify(original));
      const result = await new Promise<number>((resolve) => {
        execFile(process.execPath, [SCRIPT, empty], (error) => resolve(error ? 1 : 0));
      });
      expect(result).toBe(1);
    } finally {
      await rm(empty, { recursive: true, force: true });
    }
  });
});
