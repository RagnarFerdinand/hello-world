// Statisk säkerhetsgranskning av källkod, byggt tillägg och repository.
// Kontrollerar det som går att kontrollera maskinellt; se SECURITY.md för resten.
import { execFileSync } from 'node:child_process';
import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const findings = [];
const passed = [];
const report = (ok, title, details = []) => {
  if (ok) passed.push(title);
  else findings.push({ title, details });
};

const SKIP_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'dist-proxy',
  'release',
  'test-results',
  'playwright-report',
  'coverage',
]);
async function walk(dir, skip = SKIP_DIRS) {
  const out = [];
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!skip.has(entry.name)) out.push(...(await walk(full, skip)));
    } else if (entry.isFile()) out.push(full);
  }
  return out;
}
const rel = (file) => path.relative(root, file).split(path.sep).join('/');
const read = (file) => readFile(file, 'utf8');
const isText = (file) =>
  /\.(ts|js|mjs|json|html|css|md|txt|svg|example|yml|yaml)$|(^|\/)(LICENSE|\.gitignore|\.prettierignore)$/.test(
    rel(file),
  );

/** Söker efter ett mönster och returnerar "fil:rad" för varje träff. */
async function grep(files, pattern, allow = () => false) {
  const hits = [];
  for (const file of files) {
    const lines = (await read(file)).split('\n');
    lines.forEach((line, index) => {
      if (pattern.test(line) && !allow(rel(file), line)) hits.push(`${rel(file)}:${index + 1}`);
    });
  }
  return hits;
}

const srcFiles = (await walk(path.join(root, 'src'))).filter((file) => /\.(ts|html|css)$/.test(file));
const srcTs = srcFiles.filter((file) => file.endsWith('.ts'));
const proxyTs = (await walk(path.join(root, 'proxy'))).filter((file) => file.endsWith('.ts'));
const distFiles = await walk(path.join(root, 'dist'), new Set());
const distJs = distFiles.filter((file) => file.endsWith('.js'));
const distHtml = distFiles.filter((file) => file.endsWith('.html'));

if (distJs.length === 0) {
  console.error('FEL: dist/ saknas. Kör "npm run build" först.');
  process.exit(1);
}

// 1. Ingen osäker HTML-rendering.
{
  const pattern =
    /\.(innerHTML|outerHTML|srcdoc)\b|insertAdjacentHTML|document\.write(ln)?\(|createContextualFragment|DOMParser/;
  const hits = await grep([...srcTs, ...distJs], pattern);
  report(
    hits.length === 0,
    'Ingen osanitiserad HTML-rendering (innerHTML, outerHTML, insertAdjacentHTML, document.write, DOMParser)',
    hits,
  );
}

// 2. Ingen dynamisk kodkörning.
{
  const pattern =
    /\beval\s*\(|new\s+Function\s*\(|\bFunction\s*\(\s*['"`]|set(Timeout|Interval)\s*\(\s*['"`]|importScripts\s*\(/;
  const hits = await grep([...srcTs, ...proxyTs, ...distJs], pattern);
  report(
    hits.length === 0,
    'Ingen dynamisk kodkörning (eval, new Function, strängbaserade timers, importScripts)',
    hits,
  );
}

// 3. Nätverksanrop i tillägget bara mot den lokala proxyn, från två kända filer.
{
  const pattern = /\bfetch\s*\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon|navigator\.connection/;
  const allowed = new Set(['src/providers/proxy-provider.ts', 'src/ext/options/options.ts']);
  const hits = await grep(srcTs, pattern, (file) => allowed.has(file));
  report(hits.length === 0, 'Nätverksanrop i tillägget finns bara i proxy-provider.ts och options.ts', hits);
  const background = await read(path.join(root, 'dist', 'background.js'));
  report(
    !/\bfetch\s*\(|XMLHttpRequest|WebSocket/.test(background),
    'Service workern (dist/background.js) gör inga nätverksanrop',
  );
}

// 4. Bara tillåtna chrome-API:er.
{
  const allowedApis = new Set(['contextMenus', 'sidePanel', 'storage', 'runtime', 'windows', 'tabs']);
  const used = new Map();
  for (const file of [...srcTs, ...distJs]) {
    const text = await read(file);
    for (const match of text.matchAll(/\bchrome\??\.([a-zA-Z]+)(?:\??\.([a-zA-Z]+))?/g)) {
      const api = match[1];
      const member = match[2] ?? '';
      const key = `${api}.${member}`;
      if (!used.has(key)) used.set(key, rel(file));
    }
  }
  const bad = [];
  for (const [key, file] of used) {
    const [api, member] = key.split('.');
    if (!allowedApis.has(api)) bad.push(`${file}: chrome.${key}`);
    // "tabs" får bara förekomma som typ (chrome.tabs.Tab) – inga anrop.
    if (api === 'tabs' && member !== 'Tab') bad.push(`${file}: chrome.${key}`);
    if (api === 'windows' && !['create', 'update', 'getCurrent'].includes(member))
      bad.push(`${file}: chrome.${key}`);
  }
  report(
    bad.length === 0,
    `Bara tillåtna chrome-API:er används (${[...new Set([...used.keys()].map((k) => k.split('.')[0]))].sort().join(', ')})`,
    bad,
  );
}

// 5. Inget i tillägget kan publicera, klicka eller skriva i webbsidor.
{
  const manifest = JSON.parse(await read(path.join(root, 'dist', 'manifest.json')));
  const noPageAccess =
    !manifest.content_scripts &&
    !manifest.host_permissions &&
    !manifest.optional_host_permissions &&
    !(manifest.permissions ?? []).some((p) =>
      ['scripting', 'activeTab', 'tabs', 'debugger', 'cookies', 'webRequest', '<all_urls>'].includes(p),
    );
  report(
    noPageAccess,
    'Manifestet ger ingen åtkomst till webbsidors innehåll (inga content scripts, värdbehörigheter, scripting, activeTab)',
  );
  const pattern =
    /executeScript|insertCSS|chrome\.tabs\.(sendMessage|update|create|remove)|\.submit\s*\(|requestSubmit|dispatchEvent\s*\(\s*new\s+(Mouse|Keyboard|Pointer)Event|method\s*[:=]\s*['"](PUT|PATCH|DELETE)['"]/;
  const hits = await grep([...srcTs, ...distJs], pattern);
  report(hits.length === 0, 'Ingen kod för att skicka formulär, simulera klick eller styra flikar', hits);
  const posts = await grep(srcTs, /method\s*:\s*['"]POST['"]/);
  report(
    posts.length === 1 && posts[0].startsWith('src/providers/proxy-provider.ts:'),
    'Enda POST-anropet i tillägget går till den lokala proxyn (proxy-provider.ts)',
    posts,
  );
}

// 6. HTML-sidorna: inga inline-skript, inline-händelser, inline-stilar eller externa resurser.
{
  const bad = [];
  for (const file of distHtml) {
    const html = await read(file);
    if (/<script(?![^>]*\bsrc=)[^>]*>/i.test(html)) bad.push(`${rel(file)}: inline-skript`);
    if (/\son[a-z]+\s*=/i.test(html)) bad.push(`${rel(file)}: inline-händelsehanterare`);
    if (/\sstyle\s*=/i.test(html) || /<style\b/i.test(html)) bad.push(`${rel(file)}: inline-stil`);
    if (/(?:src|href|action)\s*=\s*["']?(?:https?:)?\/\//i.test(html))
      bad.push(`${rel(file)}: extern resurs`);
    if (/<(iframe|object|embed|base|frame|applet|meta\s+http-equiv)\b/i.test(html))
      bad.push(`${rel(file)}: otillåtet element`);
    // Formulär får finnas (inställningssidan) men aldrig med en mottagaradress.
    if (/<form\b[^>]*\b(action|method)\s*=/i.test(html) || /\bformaction\s*=/i.test(html))
      bad.push(`${rel(file)}: formulär med mottagare`);
    if (/javascript:/i.test(html)) bad.push(`${rel(file)}: javascript:-adress`);
  }
  report(
    bad.length === 0,
    'HTML-sidorna saknar inline-skript, inline-stilar, externa resurser, iframe och formulär som skickar data',
    bad,
  );
}

// 7. Ingen fjärrkod: alla adresser i den byggda koden är kända och ofarliga.
{
  // "example." är mallen https://example.${domän} i de syntetiska demodata (example.org/.com/.net).
  const allowedHosts =
    /^(127\.0\.0\.1|localhost|example\.|example\.(org|com|net)|ns\.adobe\.com|www\.w3\.org|purl\.org|cv\.iptc\.org)$/;
  const bad = [];
  for (const file of distJs) {
    const text = await read(file);
    for (const match of text.matchAll(/https?:\/\/([a-zA-Z0-9.-]+)/g)) {
      if (!allowedHosts.test(match[1])) bad.push(`${rel(file)}: ${match[0]}`);
    }
  }
  report(
    bad.length === 0,
    'Byggd kod innehåller inga adresser till fjärrservrar (endast loopback, exempeldomäner och namnrymder)',
    [...new Set(bad)],
  );
}

// 8. Inga hemligheter i repositoryt.
{
  const all = (await walk(root)).filter(isText);
  const secretPatterns = [
    /sk-ant-[A-Za-z0-9_-]{16,}/,
    /\bsk-[A-Za-z0-9]{32,}\b/,
    /\bAKIA[0-9A-Z]{16}\b/,
    /\bgh[pousr]_[A-Za-z0-9]{30,}\b/,
    /\bxox[baprs]-[A-Za-z0-9-]{10,}/,
    /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/,
    /\bAIza[0-9A-Za-z_-]{35}\b/,
    /(?:api[_-]?key|secret|token|password|passwd)\s*[:=]\s*['"][A-Za-z0-9_\-/+]{20,}['"]/i,
  ];
  const hits = [];
  for (const pattern of secretPatterns) {
    hits.push(
      ...(await grep(
        all,
        pattern,
        (file) => file === 'scripts/security-audit.mjs' || file.startsWith('tests/'),
      )),
    );
  }
  report(hits.length === 0, `Inga hemligheter hittades i ${all.length} textfiler`, hits);

  // Det byggda tillägget är det som distribueras: sök nyckelliknande strängar
  // och spår av proxykod även där.
  const builtHits = [];
  for (const pattern of secretPatterns) builtHits.push(...(await grep(distJs, pattern)));
  builtHits.push(
    ...(await grep(
      distJs,
      /\bnode:[a-z_/]+|\bcreateServer\b|\bprocess\.env\b|api\.anthropic\.com|@anthropic-ai/,
    )),
  );
  report(
    distJs.length > 0 && builtHits.length === 0,
    `Det byggda tillägget (${distJs.length} filer) innehåller varken nyckelliknande strängar eller proxykod`,
    builtHits,
  );

  // Den väntande markeringen ligger i chrome.storage.session. Standardnivån
  // gör den oåtkomlig för allt utom tilläggets egna sidor – så länge ingen kod
  // ändrar nivån.
  const accessHits = await grep(distJs, /setAccessLevel|UNTRUSTED_CONTEXTS/);
  report(
    accessHits.length === 0,
    'Åtkomstnivån för sessionslagringen ändras aldrig (ingen setAccessLevel i bygget)',
    accessHits,
  );

  // En egen .env är tillåten (README ber användaren skapa den) – men den får
  // aldrig vara versionshanterad.
  const envFiles = (await readdir(root)).filter(
    (name) => /^\.env(\..+)?$/.test(name) && name !== '.env.example',
  );
  const tracked = [];
  for (const name of envFiles) {
    try {
      execFileSync('git', ['ls-files', '--error-unmatch', name], { cwd: root, stdio: 'ignore' });
      tracked.push(name);
    } catch {
      // inte versionshanterad – som det ska vara
    }
  }
  report(tracked.length === 0, 'Ingen .env-fil är versionshanterad (bara .env.example)', tracked);
  const gitignore = await read(path.join(root, '.gitignore'));
  report(
    /^\.env$/m.test(gitignore) && /^!\.env\.example$/m.test(gitignore),
    '.gitignore utesluter .env men behåller .env.example',
  );
  const example = await read(path.join(root, '.env.example'));
  const filled = example
    .split('\n')
    .filter((line) => /^\s*[A-Z_]*(KEY|TOKEN|SECRET)[A-Z_]*\s*=\s*\S+/.test(line));
  report(filled.length === 0, '.env.example innehåller inga ifyllda nycklar', filled);
}

// 9. Inga API-nycklar eller nyckelhantering i tilläggets klientkod.
{
  const hits = await grep(
    [...srcTs, ...distJs],
    /ANTHROPIC_API_KEY|x-api-key|authorization\s*:|Bearer\s|apiKey\b/i,
  );
  report(hits.length === 0, 'Tilläggets kod innehåller ingen hantering av API-nycklar', hits);
}

// 10. Inga loggar som kan innehålla användarens text.
{
  const hits = await grep([...srcTs, ...proxyTs], /\bconsole\.(log|info|warn|error|debug|trace)\s*\(/);
  report(
    hits.length === 0,
    'Varken tillägget eller proxyn använder console.* (proxyn loggar bara strukturerade tekniska händelser)',
    hits,
  );
  const logTypes = await read(path.join(root, 'proxy', 'server.ts'));
  const logBlock = /export type LogEvent =([\s\S]*?);\n\n/.exec(logTypes)?.[1] ?? '';
  report(
    logBlock !== '' &&
      !/\b(text|claim|selection|quote|url|body|content)\s*[?:]/.test(logBlock.replace(/textLength/g, '')),
    'Proxyns loggformat (LogEvent) saknar fält för text, påståenden, citat och adresser',
  );
}

// 11. Markerad text sparas inte beständigt.
{
  const hits = await grep(srcTs, /storage\.(local|sync)\b/, (file) => file === 'src/ext/settings.ts');
  report(
    hits.length === 0,
    'chrome.storage.local används bara för inställningar (settings.ts); markerad text ligger endast i storage.session',
    hits,
  );
  const others = await grep(
    srcTs,
    /\b(localStorage|sessionStorage|indexedDB|document\.cookie|caches\.open)\b/,
  );
  report(
    others.length === 0,
    'Ingen annan lagring används (localStorage, IndexedDB, kakor, Cache API)',
    others,
  );
}

// 12. Proxyn lyssnar bara lokalt och har inget sätt att stänga av skydden.
{
  const main = await read(path.join(root, 'proxy', 'main.ts'));
  report(
    /const HOST = '127\.0\.0\.1';/.test(main) && /server\.listen\(config\.port, HOST/.test(main),
    'Proxyn binder enbart till 127.0.0.1',
  );
  const config = await read(path.join(root, 'proxy', 'config.ts'));
  report(
    !/process\.env\.(HOST|BIND|DISABLE|ALLOW_ALL|INSECURE)/.test(main + config) &&
      !/env\.(HOST|BIND|DISABLE_\w+|ALLOW_ALL\w*|INSECURE\w*)\b/.test(config),
    'Ingen miljövariabel kan ändra lyssningsadress eller stänga av ursprungs-/SSRF-skydd',
  );
  report(
    /\^chrome-extension:\\\/\\\/\[a-p\]\{32\}\$/.test(config),
    'ALLOWED_ORIGINS accepterar bara exakta tilläggsursprung (inga jokertecken)',
  );
}

// 13. Inga kvarglömda byggrester eller temporära filer i källträdet.
{
  const all = await walk(root);
  const junk = all
    .map(rel)
    .filter((file) =>
      /(\.tmp|\.log|\.orig|\.rej|\.swp|~)$|(^|\/)(\.DS_Store|Thumbs\.db|npm-debug\.log)$/.test(file),
    );
  report(junk.length === 0, 'Inga temporära filer i källträdet', junk);
  const big = [];
  for (const file of all)
    if ((await stat(file)).size > 400 * 1024 && !rel(file).endsWith('package-lock.json')) big.push(rel(file));
  report(big.length === 0, 'Inga oväntat stora filer i källträdet', big);
}

console.log(`Säkerhetsgranskning: ${passed.length} kontroller godkända, ${findings.length} avvikelser`);
for (const title of passed) console.log(`  OK   ${title}`);
for (const finding of findings) {
  console.log(`  FEL  ${finding.title}`);
  for (const detail of finding.details.slice(0, 20)) console.log(`         ${detail}`);
}
process.exit(findings.length === 0 ? 0 : 1);
