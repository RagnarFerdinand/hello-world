// Validerar det byggda manifestet (dist/manifest.json) mot projektets regler:
// Manifest V3, minsta möjliga behörigheter, strikt CSP och att alla filer finns.
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const errors = [];
const check = (ok, message) => {
  if (!ok) errors.push(message);
};
const exists = async (file) =>
  stat(path.join(dist, file)).then(
    (s) => s.isFile() && s.size > 0,
    () => false,
  );

let manifest;
try {
  manifest = JSON.parse(await readFile(path.join(dist, 'manifest.json'), 'utf8'));
} catch {
  console.error('FEL: dist/manifest.json saknas eller är ogiltig JSON. Kör "npm run build" först.');
  process.exit(1);
}
const pkg = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));

const ALLOWED_KEYS = new Set([
  'manifest_version',
  'name',
  'short_name',
  'version',
  'description',
  'minimum_chrome_version',
  'default_locale',
  'permissions',
  'background',
  'action',
  'side_panel',
  'options_ui',
  'icons',
  'content_security_policy',
  'incognito',
]);
const ALLOWED_PERMISSIONS = ['contextMenus', 'sidePanel', 'storage'];

check(manifest.manifest_version === 3, 'manifest_version ska vara 3');
check(
  typeof manifest.name === 'string' && manifest.name.length > 0 && manifest.name.length <= 75,
  'name saknas eller är för långt (max 75)',
);
check(
  typeof manifest.description === 'string' && manifest.description.length <= 132,
  'description saknas eller är för lång (max 132)',
);
check(/^\d+(\.\d+){0,3}$/.test(manifest.version ?? ''), 'version har fel format');
check(
  manifest.version === pkg.version,
  `version (${manifest.version}) ska vara samma som i package.json (${pkg.version})`,
);
check(
  Number(manifest.minimum_chrome_version) >= 116,
  'minimum_chrome_version ska vara minst 116 (sidopanel, storage.session, getContexts)',
);

for (const key of Object.keys(manifest)) check(ALLOWED_KEYS.has(key), `otillåten manifestnyckel: ${key}`);

const permissions = manifest.permissions ?? [];
check(Array.isArray(permissions), 'permissions ska vara en lista');
check(
  JSON.stringify([...permissions].sort()) === JSON.stringify(ALLOWED_PERMISSIONS),
  `permissions ska vara exakt ${ALLOWED_PERMISSIONS.join(', ')} (är: ${permissions.join(', ')})`,
);
for (const forbidden of [
  'host_permissions',
  'optional_permissions',
  'optional_host_permissions',
  'content_scripts',
  'web_accessible_resources',
  'externally_connectable',
  'declarative_net_request',
  'chrome_url_overrides',
  'devtools_page',
  'sandbox',
  'key',
  'update_url',
  'oauth2',
]) {
  check(!(forbidden in manifest), `manifestet får inte innehålla ${forbidden}`);
}

check(
  manifest.background?.service_worker === 'background.js',
  'background.service_worker ska vara background.js',
);
check(manifest.side_panel?.default_path === 'panel.html', 'side_panel.default_path ska vara panel.html');
check(manifest.options_ui?.page === 'options.html', 'options_ui.page ska vara options.html');

const csp = manifest.content_security_policy?.extension_pages ?? '';
const directives = Object.fromEntries(
  csp
    .split(';')
    .map((part) => part.trim().split(/\s+/))
    .filter((parts) => parts[0])
    .map(([name, ...values]) => [name, values]),
);
const same = (name, expected) =>
  check(
    JSON.stringify(directives[name] ?? null) === JSON.stringify(expected),
    `CSP: ${name} ska vara "${expected.join(' ')}" (är: ${(directives[name] ?? []).join(' ') || 'saknas'})`,
  );
same('default-src', ["'none'"]);
same('script-src', ["'self'"]);
same('style-src', ["'self'"]);
same('img-src', ["'self'"]);
same('connect-src', ['http://127.0.0.1:*', 'http://localhost:*']);
same('object-src', ["'none'"]);
same('base-uri', ["'none'"]);
same('form-action', ["'none'"]);
same('frame-ancestors', ["'none'"]);
const unsafeValues = Object.values(directives)
  .flat()
  .filter(
    (value) =>
      /^(\*|https?:|wss?:|data:|blob:|filesystem:|'unsafe-[a-z-]+'|'wasm-unsafe-eval'|'strict-dynamic')$/.test(
        value,
      ) || /^https:\/\//.test(value),
  );
check(unsafeValues.length === 0, `CSP innehåller osäkra källor: ${unsafeValues.join(' ')}`);
check(!('sandbox' in (manifest.content_security_policy ?? {})), 'CSP för sandbox ska inte finnas');

const files = [
  'background.js',
  'panel.html',
  'panel.js',
  'panel.css',
  'options.html',
  'options.js',
  'options.css',
];
for (const size of ['16', '32', '48', '128']) {
  check(manifest.icons?.[size] === `icons/icon-${size}.png`, `icons.${size} saknas`);
  files.push(`icons/icon-${size}.png`);
}
for (const file of files) check(await exists(file), `filen dist/${file} saknas eller är tom`);

if (errors.length > 0) {
  console.error(`Manifestvalidering: ${errors.length} fel`);
  for (const message of errors) console.error(`  - ${message}`);
  process.exit(1);
}
console.log(
  `Manifestvalidering: OK (MV3, behörigheter: ${permissions.join(', ')}, ${files.length} filer finns)`,
);
