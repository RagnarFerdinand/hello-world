// Bygger tillägget till dist/. Ingen kod hämtas eller laddas vid körning –
// allt som tillägget exekverar finns i de tre filer som skapas här.
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = fileURLToPath(new URL('..', import.meta.url));
const dist = `${root}dist`;
const pkg = JSON.parse(await readFile(`${root}package.json`, 'utf8'));

await rm(dist, { recursive: true, force: true });
await mkdir(`${dist}/icons`, { recursive: true });

await build({
  absWorkingDir: root,
  entryPoints: {
    background: 'src/ext/background.ts',
    panel: 'src/ext/panel/panel.ts',
    options: 'src/ext/options/options.ts',
  },
  outdir: 'dist',
  bundle: true,
  format: 'iife',
  target: 'chrome116',
  platform: 'browser',
  // Avsiktligt ominifierat: koden ska gå att granska.
  minify: false,
  sourcemap: false,
  legalComments: 'none',
  charset: 'utf8',
  logLevel: 'warning',
});

const manifest = JSON.parse(await readFile(`${root}static/manifest.json`, 'utf8'));
manifest.version = pkg.version;
await writeFile(`${dist}/manifest.json`, `${JSON.stringify(manifest, null, 2)}\n`);

for (const [from, to] of [
  ['src/ext/panel/panel.html', 'panel.html'],
  ['src/ext/panel/panel.css', 'panel.css'],
  ['src/ext/options/options.html', 'options.html'],
  ['src/ext/options/options.css', 'options.css'],
]) {
  await cp(`${root}${from}`, `${dist}/${to}`);
}
for (const size of [16, 32, 48, 128]) {
  await cp(`${root}static/icons/icon-${size}.png`, `${dist}/icons/icon-${size}.png`);
}
console.log(`Byggt: dist/ (version ${pkg.version})`);
