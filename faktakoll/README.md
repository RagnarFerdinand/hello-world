# Faktakoll

Ett lokalt, användarstyrt webbläsartillägg (Chrome/Chromium, Manifest V3) som faktagranskar **text du själv markerar** och visar en kort, källbelagd faktaruta i sidopanelen.

- Du markerar text → högerklickar → **”Faktagranska markerad text”**.
- Tillägget skiljer sakpåståenden från åsikter, värderingar, förutsägelser och retorik.
- Varje påstående får en egen faktaruta: bedömning, förklaring, vad som talar för och emot, osäkerheter, källor med länk och hämtningstid, säkerhetsgrad.
- Tillägget **kan inte** läsa eller ändra webbsidor, publicera, kommentera, gilla eller logga in någonstans. Det har inga sådana behörigheter.
- Resultatet är maskinellt framtaget och ska kunna kontrolleras – det presenteras aldrig som ”sanningen”. När underlaget inte räcker står det ”Otillräckligt underlag för bedömning”.

Gränssnittet är på svenska (engelska kan väljas).

## Innehåll

- [Snabbstart (demoläge, ingen API-nyckel)](#snabbstart-demoläge-ingen-api-nyckel)
- [Proxyläge (riktiga källor)](#proxyläge-riktiga-källor)
- [Bygga distributionsfil](#bygga-distributionsfil)
- [Tester](#tester)
- [Projektstruktur](#projektstruktur)
- [Dokumentation](#dokumentation)

## Snabbstart (demoläge, ingen API-nyckel)

Krav: [Node.js](https://nodejs.org/) 22.12 eller senare, och Chrome eller Chromium 116 eller senare.

```bash
git clone https://github.com/RagnarFerdinand/hello-world.git
cd hello-world/faktakoll
npm ci
npm run build
```

Ladda tillägget (”Load unpacked”):

1. Öppna `chrome://extensions`.
2. Slå på **Utvecklarläge** (uppe till höger).
3. Klicka **Läs in okomprimerat** och välj mappen `faktakoll/dist`.

Använd det:

1. Markera text på valfri webbsida.
2. Högerklicka och välj **Faktagranska markerad text**.
3. Faktarutan visas i sidopanelen.

Tillägget startar i **demoläge**. Där är allt påhittat och tydligt märkt som syntetiska testdata om den fiktiva orten Exempelköping – ingenting lämnar datorn och inga riktiga källor kontrolleras. Prova till exempel att markera någon av de här meningarna:

```text
Exempelköpings kommun hade 52 300 invånare vid utgången av 2023.
Exempelköpings kommun hade 75 000 invånare vid utgången av 2023.
Cykelstölderna i Exempelköping ökade med 50 procent förra året.
Jag tycker att Exempelköping är Sveriges vackraste stad.
```

## Proxyläge (riktiga källor)

I proxyläge skickar tillägget den markerade texten till en **lokal proxy** på din egen dator. Proxyn håller API-nyckeln, söker efter källor med en språkmodell, hämtar och läser källsidorna själv och kontrollerar varje citat mot sidans faktiska text innan något visas. Tillägget innehåller aldrig någon nyckel.

Proxyn använder Anthropics API. Det är en betaltjänst och det enda externa konto som behövs.

**1. Skapa inställningsfilen**

```bash
cp .env.example .env
```

**2. Tala om vilket tillägg som får anropa proxyn**

Öppna tilläggets inställningar (knappen **Inställningar** i panelen), kopiera värdet under **Tilläggets ursprung** och lägg det i `.env`:

```bash
ALLOWED_ORIGINS=chrome-extension://abcdefghijklmnopabcdefghijklmnop
```

**3. Logga in mot API:t** – välj ett av alternativen:

```bash
ant auth login          # rekommenderas: inloggning i webbläsaren, ingen nyckel i någon fil
```

eller lägg en API-nyckel i `.env` (filen är undantagen från versionshantering):

```bash
ANTHROPIC_API_KEY=...
```

> Använder du Claude Code på samma dator? Om Claude Code varnar för att dess egen `/login` håller på att gå ut, kör `/login` där först. Annars kan Claude Code börja använda inloggningen från `ant auth login`, vilket debiteras det kontot.

**4. Starta proxyn**

```bash
npm run proxy
```

Proxyn lyssnar bara på `http://127.0.0.1:8787`.

**5. Välj proxyläge i tillägget**

Inställningar → **Lokal proxy** → adress `http://127.0.0.1:8787` → **Testa anslutning** → **Spara**.

Innan något skickas visar tillägget exakt vad som skickas och ber om bekräftelse. Det går att stänga av frågan i inställningarna.

### Inställningar för proxyn (`.env`)

| Variabel                  | Standard          | Betydelse                                                                 |
| ------------------------- | ----------------- | ------------------------------------------------------------------------- |
| `ALLOWED_ORIGINS`         | (tom)             | Obligatorisk. Exakta tilläggsursprung, kommaseparerade. Inga jokertecken. |
| `ANTHROPIC_API_KEY`       | –                 | Behövs inte om du kört `ant auth login`.                                  |
| `PORT`                    | `8787`            | Port på 127.0.0.1.                                                        |
| `ANTHROPIC_MODEL`         | `claude-opus-5-5` | Modell.                                                                   |
| `ANTHROPIC_EFFORT`        | `high`            | `low`, `medium`, `high`, `xhigh` eller `max`.                             |
| `ANTHROPIC_FALLBACKS`     | `on`              | Reservmodell, se nedan.                                                   |
| `MAX_SEARCHES`            | `8`               | Högsta antal webbsökningar per granskning.                                |
| `REQUESTS_PER_MINUTE`     | `6`               | Högsta antal granskningar per minut.                                      |
| `REQUEST_TIMEOUT_SECONDS` | `170`             | Total tidsgräns för en granskning. Håll den under tilläggets (180 s).     |
| `FETCH_TIMEOUT_SECONDS`   | `10`              | Tidsgräns för att hämta en källsida.                                      |
| `MAX_PAGES_PER_CLAIM`     | `3`               | Högsta antal källsidor som hämtas per påstående.                          |
| `MAX_PAGES_TOTAL`         | `10`              | Högsta antal källsidor per granskning.                                    |
| `AUTHORITY_DOMAINS`       | (tom)             | Extra domäner som ska räknas som myndighet eller officiell statistik.     |
| `SOURCE_URL_POLICY`       | `search-results`  | `search-results`: bara adresser som sökningen själv returnerade hämtas.   |

**Ändra inte `SOURCE_URL_POLICY` i onödan.** Värdet `any-public` låter språkmodellen själv välja vilka publika adresser som hämtas. Då försvinner ett skydd mot styrförsök: en text kan få modellen att peka ut en sida som angriparen kontrollerar. Använd bara standardvärdet om du inte har ett särskilt skäl.

**Reservmodell.** Med `ANTHROPIC_FALLBACKS=on` (standard) får API:t köra om en förfrågan på en annan modell om den första avböjer. Sätt `off` om du vill att bara den valda modellen används.

**Byta leverantör.** Tillägget talar med proxyn genom ett litet, dokumenterat gränssnitt (`src/providers/provider.ts`), och proxyn talar med språkmodellen genom ett annat (`proxy/llm/backend.ts`). En annan leverantör läggs till som en ny klass som uppfyller `LlmBackend`; resten av kedjan – hämtning, citatkontroll, evidensregler – är densamma. Se [ARCHITECTURE.md](ARCHITECTURE.md).

## Bygga distributionsfil

```bash
npm run package
```

Resultatet hamnar i `release/faktakoll-<version>.zip` tillsammans med en utskriven SHA-256-summa. Samma källkod ger alltid exakt samma fil. Zip-filen innehåller bara tillägget (`dist/`) – ingen proxy, inga nycklar, inga tester.

## Tester

```bash
npm run verify            # allt nedan i ett svep (utom gesttestet)
```

| Kommando                   | Vad som körs                                                                    |
| -------------------------- | ------------------------------------------------------------------------------- |
| `npm run typecheck`        | TypeScript, strikt läge                                                         |
| `npm run lint`             | ESLint (bl.a. förbud mot `innerHTML`, `eval`, nätverksanrop utanför proxykoden) |
| `npm run format:check`     | Prettier                                                                        |
| `npm run test:unit`        | Enhetstester (Vitest)                                                           |
| `npm run test:integration` | Integrationstester: proxyn, sidhämtning, SDK mot ett låtsas-API, hela kedjan    |
| `npm run build`            | Bygger tillägget till `dist/`                                                   |
| `npm run build:proxy`      | Bygger proxyn till `dist-proxy/`                                                |
| `npm run test:manifest`    | Validerar manifestet: behörigheter, CSP, filer                                  |
| `npm run audit:security`   | Statisk säkerhetsgranskning av källkod, bygge och repository                    |
| `npm run test:e2e`         | E2E i riktig Chromium med tillägget inläst (Playwright)                         |
| `npm run test:e2e:gesture` | E2E med riktig mus och webbläsarens egen högerklicksmeny (Linux: Xvfb, xdotool) |
| `npm run package`          | Bygger distributionsfilen                                                       |
| `npm run audit:deps`       | `npm audit`                                                                     |

E2E-testerna behöver en Chromium som Playwright hittar. Finns ingen: `npx playwright install chromium`. Gesttestet behöver dessutom `apt-get install -y xvfb xdotool`.

Alla testdata är syntetiska. Resultat från den senaste körningen finns i [TEST_REPORT.md](TEST_REPORT.md).

## Projektstruktur

```text
faktakoll/
├── static/manifest.json     Manifest V3: behörigheter, CSP
├── src/
│   ├── core/                Granskningskedjan: indata, schema, evidensregler, text, URL, datum
│   ├── providers/           Leverantörsgränssnitt, demoläge (mock), anrop till lokal proxy
│   ├── ext/                 Service worker, sidopanel, inställningssida
│   ├── origin/              Experimentellt: ursprungsinformation i bildfiler
│   └── i18n/                Svenska och engelska texter
├── proxy/                   Lokal proxy (Node): server, sidhämtning, SSRF-skydd, språkmodell
├── scripts/                 Bygge, paketering, manifestvalidering, säkerhetsgranskning
└── tests/                   unit/, integration/, e2e/, e2e-gesture/, helpers/, fixtures/
```

## Dokumentation

- [ARCHITECTURE.md](ARCHITECTURE.md) – hur delarna hänger ihop och varför
- [SECURITY.md](SECURITY.md) – hotbild och skydd
- [PRIVACY.md](PRIVACY.md) – exakt vilka uppgifter som lämnar datorn
- [LIMITATIONS.md](LIMITATIONS.md) – kända begränsningar och risker
- [TEST_REPORT.md](TEST_REPORT.md) – vilka tester som körts och resultaten

## Licens

[MIT](LICENSE)
