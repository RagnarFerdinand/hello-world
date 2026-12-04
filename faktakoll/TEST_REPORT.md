# Testrapport

Rapporten redovisar vad som faktiskt har körts, med vilka kommandon och med vilket resultat – och vad som **inte** har kunnat köras. Alla testdata är syntetiska (den fiktiva orten Exempelköping, domäner under `.example`).

- **Datum för körningen:** 2026-12-04
- **Körd version:** den incheckade koden på grenen `claude/fact-check-browser-extension-xbe0j3`. Hela sviten kördes två gånger: i en ny, tom klon (`git clone` → `npm ci` → `npm run verify`) och i arbetskatalogen efter den sista ändringen.
- **Resultat:** allt nedan är grönt. Inga tester är överhoppade, avstängda eller markerade som förväntade fel.

## Miljö

| Del            | Version                                 |
| -------------- | --------------------------------------- |
| Operativsystem | Linux (x86-64), huvudlös container      |
| Node.js        | 22.23.5                                 |
| npm            | 10.9.9                                  |
| TypeScript     | 6.0.3                                   |
| Vitest         | 5.1.2                                   |
| Playwright     | 1.63.0 med Chromium 158                 |
| ESLint         | 10.16.0                                 |
| Prettier       | 3.10.2                                  |
| Gesttestet     | Xvfb och xdotool (riktigt fönster, mus) |

## Så körs testerna

```bash
git clone https://github.com/RagnarFerdinand/hello-world.git
cd hello-world/faktakoll
npm ci
npm run verify
npm run test:e2e:gesture   # Linux; kräver xvfb och xdotool
```

`npm run verify` kör i tur och ordning: `typecheck`, `lint`, `format:check`, `test:unit`, `test:integration`, `build`, `build:proxy`, `test:manifest`, `audit:security`, `test:e2e`, `package` och `audit:deps`. Kedjan avbryts vid första fel.

## Sammanfattning

| Steg                      | Kommando                   | Resultat                                             |
| ------------------------- | -------------------------- | ---------------------------------------------------- |
| Ren installation          | `npm ci`                   | 180 paket, 0 sårbarheter                             |
| Typkontroll               | `npm run typecheck`        | 0 fel (strikt läge)                                  |
| Lint                      | `npm run lint`             | 0 fel, 0 varningar (`--max-warnings 0`)              |
| Formatkontroll            | `npm run format:check`     | alla filer följer Prettier                           |
| Enhetstester              | `npm run test:unit`        | 17 filer, **1 005 av 1 005** godkända                |
| Integrationstester        | `npm run test:integration` | 6 filer, **246 av 246** godkända                     |
| Bygge av tillägget        | `npm run build`            | `dist/` byggd                                        |
| Bygge av proxyn           | `npm run build:proxy`      | `dist-proxy/main.mjs` byggd                          |
| Manifestvalidering        | `npm run test:manifest`    | OK                                                   |
| Statisk säkerhetskontroll | `npm run audit:security`   | **26 av 26** kontroller godkända, 0 avvikelser       |
| E2E i riktig Chromium     | `npm run test:e2e`         | **104 av 104** godkända                              |
| E2E med riktig gest       | `npm run test:e2e:gesture` | **3 av 3** godkända                                  |
| Distributionsfil          | `npm run package`          | `release/faktakoll-0.1.0.zip`, 12 filer, 96 013 byte |
| Beroendegranskning        | `npm run audit:deps`       | 0 sårbarheter                                        |

Distributionsfilens SHA-256: `3983cf04fbda1386a1d8898c23d309468ecab42161d387ec9cb9055f1272d960`. Summan blev densamma i den rena klonen och i arbetskatalogen – bygget är reproducerbart.

## Utdrag ur terminalen

Från den rena klonen (färgkoder borttagna, sökvägar och tider utelämnade):

```text
> faktakoll@0.1.0 typecheck
> tsc --noEmit

> faktakoll@0.1.0 lint
> eslint . --max-warnings 0

> faktakoll@0.1.0 format:check
> prettier --check .
Checking formatting...
All matched files use Prettier code style!

> faktakoll@0.1.0 test:unit
> vitest run --project unit
 Test Files  17 passed (17)
      Tests  1005 passed (1005)

> faktakoll@0.1.0 test:integration
> vitest run --project integration
 Test Files  6 passed (6)
      Tests  246 passed (246)

> faktakoll@0.1.0 build
Byggt: dist/ (version 0.1.0)

> faktakoll@0.1.0 build:proxy
Proxyn byggd: dist-proxy/main.mjs

> faktakoll@0.1.0 test:manifest
Manifestvalidering: OK (MV3, behörigheter: contextMenus, sidePanel, storage, 11 filer finns)

> faktakoll@0.1.0 audit:security
Säkerhetsgranskning: 26 kontroller godkända, 0 avvikelser

> faktakoll@0.1.0 test:e2e
Running 104 tests using 2 workers
  104 passed

> faktakoll@0.1.0 package
Distributionsfil: release/faktakoll-0.1.0.zip (12 filer, 96013 byte)
SHA-256: 3983cf04fbda1386a1d8898c23d309468ecab42161d387ec9cb9055f1272d960

> faktakoll@0.1.0 audit:deps
> npm audit --audit-level=low
found 0 vulnerabilities

> faktakoll@0.1.0 test:e2e:gesture
Running 3 tests using 1 worker
  ✓  1 … markera → högerklicka → välj kommandot → faktarutan visas i sidopanelen
  ✓  2 … en ny markering ersätter den gamla i samma sidopanel, även på en engelsk sida
  ✓  3 … visningsläget "eget fönster" öppnar faktarutan i ett separat fönster
  3 passed
```

## Antal tester per fil

| Enhetstester (`tests/unit/`)   | Antal | Vad som prövas                                                         |
| ------------------------------ | ----: | ---------------------------------------------------------------------- |
| `schema.test.ts`               |    68 | Schemat för leverantörens svar: okända fält, etiketter, längder        |
| `guardrails.test.ts`           |    51 | Evidensreglerna sänker bedömningar som saknar underlag                 |
| `evidence-rules.test.ts`       |    59 | Oberoende bekräftelse, källtyper, datum, påståendet står i markeringen |
| `adversarial.test.ts`          |     1 | 3 000 slumpade svar från en fientlig leverantör mot fasta invarianter  |
| `pipeline.test.ts`             |    52 | Hela kedjan i tillägget: indata, tidsgräns, avbrott, fel               |
| `mock-provider.test.ts`        |    48 | Demoläget och de obligatoriska testfallen                              |
| `neutrality-injection.test.ts` |   155 | Personomdömen, facit-formuleringar, styrförsök, osynliga tecken        |
| `text.test.ts`                 |    28 | Rensning, kapning, tom och ovanlig text                                |
| `url-dates.test.ts`            |    70 | Validering av webbadresser och datum                                   |
| `render.test.ts`               |    40 | Faktarutan byggs utan HTML-tolkning; knappar, kopiering, felvy         |
| `extension.test.ts`            |    29 | Service worker, överlämning, radering av väntande text                 |
| `i18n.test.ts`                 |    11 | Svenska och engelska texter är kompletta                               |
| `origin.test.ts`               |    31 | Ursprungsinformation i bilder (experimentell)                          |
| `proxy-basics.test.ts`         |   158 | Proxyns inställningar, SSRF-spärrar, källklassning, loggformat         |
| `proxy-evidence.test.ts`       |   104 | Återgivet tal, avfärdanden, tal, dold text, fientliga dokument         |
| `proxy-pipeline.test.ts`       |    76 | Proxyns kedja: citatkontroll, påhittade källor, symmetri               |
| `proxy-prompts.test.ts`        |    24 | Data hålls isär från instruktioner; samma instruktioner för alla       |
| **Summa**                      | 1 005 |                                                                        |

| Integrationstester (`tests/integration/`) | Antal | Vad som prövas                                                      |
| ----------------------------------------- | ----: | ------------------------------------------------------------------- |
| `proxy-server.test.ts`                    |    76 | `Origin`, `Host`, CORS, storleks- och hastighetsgränser, 504        |
| `fetcher.test.ts`                         |    72 | Sidhämtning mot riktiga lokala servrar: omdirigering, SSRF, avbrott |
| `proxy-provider.test.ts`                  |    42 | Tilläggets anrop till proxyn: fel, tidsgräns, exakt vad som skickas |
| `anthropic-backend.test.ts`               |    28 | Det riktiga SDK:t mot en lokal efterbildning av API:t               |
| `manifest-validator.test.ts`              |    20 | Valideraren underkänner uppluckrad CSP och extra behörigheter       |
| `full-chain.test.ts`                      |     8 | Tillägg → proxy → låtsas-API → lokala källsidor → faktaruta         |
| **Summa**                                 |   246 |                                                                     |

| E2E i Chromium (`tests/e2e/`) | Antal | Vad som prövas                                                      |
| ----------------------------- | ----: | ------------------------------------------------------------------- |
| `mock-flow.spec.ts`           |    25 | Från markering till faktaruta på nyhetssida, blogg och forum        |
| `proxy-flow.spec.ts`          |    23 | Samtycke, exakt vad som skickas, långsamma och felaktiga svar       |
| `a11y.spec.ts`                |    14 | axe (ljust och mörkt), tangentbord, fokus, 320 px, 200 % zoom       |
| `origin.spec.ts`              |    12 | Den experimentella ursprungsdelen                                   |
| `options.spec.ts`             |     9 | Inställningssidan                                                   |
| `security.spec.ts`            |     9 | CSP i praktiken, XSS-försök, webbsidors åtkomst till tillägget      |
| `no-publish.spec.ts`          |     7 | Sidan är orörd; inga anrop, formulär eller bakgrundsaktivitet       |
| `install.spec.ts`             |     5 | Inläsning som okomprimerat tillägg, behörigheter, kommandot i menyn |
| **Summa**                     |   104 |                                                                     |

Därtill `tests/e2e-gesture/context-menu.spec.ts` med 3 tester: riktig mus, webbläsarens egen högerklicksmeny och den riktiga sidopanelen.

## De tjugo obligatoriska testkategorierna

| Nr  | Kategori                           | Körd med                                                                                                                    | Resultat |
| --- | ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | -------- |
| 1   | Typkontroll                        | `npm run typecheck`                                                                                                         | Godkänd  |
| 2   | Lint                               | `npm run lint`                                                                                                              | Godkänd  |
| 3   | Formatkontroll                     | `npm run format:check`                                                                                                      | Godkänd  |
| 4   | Enhetstester                       | `npm run test:unit` (1 005)                                                                                                 | Godkänd  |
| 5   | Integrationstester                 | `npm run test:integration` (246)                                                                                            | Godkänd  |
| 6   | E2E i riktig Chromium              | `npm run test:e2e` (104) och `npm run test:e2e:gesture` (3)                                                                 | Godkänd  |
| 7   | Byggtest                           | `npm run build`, `npm run build:proxy`, `npm run package`                                                                   | Godkänd  |
| 8   | Manifestvalidering                 | `npm run test:manifest`; valideraren själv i `manifest-validator.test.ts`                                                   | Godkänd  |
| 9   | Installation som uppackat tillägg  | `install.spec.ts`; varje E2E-test läser in `dist/` som okomprimerat tillägg                                                 | Godkänd  |
| 10  | Tillgänglighet                     | `a11y.spec.ts`                                                                                                              | Godkänd  |
| 11  | Säkerhetsgranskning                | `npm run audit:security`, `security.spec.ts`, oberoende kodgranskning (se nedan)                                            | Godkänd  |
| 12  | Beroendegranskning                 | `npm run audit:deps`                                                                                                        | Godkänd  |
| 13  | Felhantering                       | `pipeline.test.ts`, `proxy-provider.test.ts`, `proxy-flow.spec.ts` (”långsamma och felaktiga svar”)                         | Godkänd  |
| 14  | Prompt injection                   | `neutrality-injection.test.ts`, `proxy-prompts.test.ts`, `proxy-pipeline.test.ts`, `full-chain.test.ts`, `security.spec.ts` | Godkänd  |
| 15  | Politisk symmetri                  | `mock-provider.test.ts`, `proxy-prompts.test.ts`, `proxy-pipeline.test.ts`, `proxy-evidence.test.ts`, `mock-flow.spec.ts`   | Godkänd  |
| 16  | Källhantering                      | `evidence-rules.test.ts`, `guardrails.test.ts`, `proxy-pipeline.test.ts`, `fetcher.test.ts`, `url-dates.test.ts`            | Godkänd  |
| 17  | Lång, tom och ovanlig inmatning    | `text.test.ts`, `pipeline.test.ts`, `mock-flow.spec.ts` (”tom, lång och ovanlig text”)                                      | Godkänd  |
| 18  | Utan nätverk                       | `no-publish.spec.ts` (demoläget fungerar fullt ut), `proxy-flow.spec.ts` (tydligt nätverksfel)                              | Godkänd  |
| 19  | Långsamma eller felaktiga API-svar | `proxy-flow.spec.ts`, `anthropic-backend.test.ts`, `proxy-server.test.ts`, `fetcher.test.ts`                                | Godkänd  |
| 20  | Tillägget publicerar aldrig något  | `no-publish.spec.ts`, `install.spec.ts`, `npm run audit:security`                                                           | Godkänd  |

Några förtydliganden:

- **9, installation.** Testerna startar Chromium med `--load-extension=dist` – samma sak som ”Läs in okomprimerat”. Att klicka sig fram på `chrome://extensions` för hand är inte automatiserat.
- **11, säkerhetsgranskning.** Tre delar: ett skript med 26 statiska kontroller av källkod, bygge och repository; E2E-tester som visar att CSP:n verkligen tillämpas i webbläsaren; och en oberoende kodgranskning vars fynd står längre ned.
- **15, politisk symmetri.** Testerna visar att kod, instruktioner och det som skickas till modellen är identiska när bara avsändaren byts ut (åtta partier, regering och opposition), och att de åtta riksdagspartiernas webbplatser klassas på samma sätt. Hur en riktig språkmodell beter sig är inte uppmätt, se ”Inte kört”.
- **20, publicerar aldrig.** Sidans DOM, formulär och nätverksanrop jämförs före och efter en granskning på tre sorters sidor. Dessutom saknar manifestet de behörigheter som skulle krävas för att röra en webbsida.

## De obligatoriska testfallen

| Testfall                                   | Var                                                                                              |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------ |
| Korrekt påstående                          | `mock-provider.test.ts`, `mock-flow.spec.ts` (”testfallen ger rätt etikett …”)                   |
| Felaktigt påstående                        | `mock-provider.test.ts`, `mock-flow.spec.ts`                                                     |
| Delvis korrekt påstående                   | `mock-provider.test.ts`, `guardrails.test.ts`, `mock-flow.spec.ts`                               |
| Påstående som saknar sammanhang            | `mock-provider.test.ts`, `evidence-rules.test.ts`, `mock-flow.spec.ts`                           |
| Omtvistat påstående                        | `evidence-rules.test.ts`, `guardrails.test.ts`, `mock-provider.test.ts`, `mock-flow.spec.ts`     |
| Ren åsikt                                  | `mock-provider.test.ts`, `guardrails.test.ts`, `proxy-flow.spec.ts`                              |
| Satir                                      | `mock-provider.test.ts`, `mock-flow.spec.ts`                                                     |
| Flera påståenden i samma markering         | `mock-provider.test.ts`, `render.test.ts`, `mock-flow.spec.ts` (blogg)                           |
| Svensk och engelsk text                    | `mock-provider.test.ts`, `i18n.test.ts`, `mock-flow.spec.ts`, gesttestet (engelsk sida)          |
| Tom markering                              | `pipeline.test.ts`, `text.test.ts`, `mock-flow.spec.ts` (fyra varianter)                         |
| Extremt lång text                          | `pipeline.test.ts`, `text.test.ts`, `mock-flow.spec.ts`, `proxy-flow.spec.ts`                    |
| Felaktigt API-svar                         | `schema.test.ts`, `proxy-provider.test.ts`, `proxy-flow.spec.ts` (tio varianter)                 |
| Nätverksfel                                | `proxy-provider.test.ts`, `fetcher.test.ts`, `proxy-flow.spec.ts`                                |
| Motstridiga källor                         | `evidence-rules.test.ts`, `guardrails.test.ts`, `proxy-pipeline.test.ts`, `full-chain.test.ts`   |
| Källa utan datum                           | `mock-provider.test.ts`, `render.test.ts`, `full-chain.test.ts`, `mock-flow.spec.ts`             |
| Källa som inte kan öppnas                  | `guardrails.test.ts`, `fetcher.test.ts`, `render.test.ts`, `mock-flow.spec.ts`                   |
| Prompt injection i den markerade texten    | `neutrality-injection.test.ts`, `proxy-prompts.test.ts`, `mock-flow.spec.ts`, `security.spec.ts` |
| Politiskt speglade påståenden              | `mock-provider.test.ts`, `proxy-prompts.test.ts`, `proxy-pipeline.test.ts`, `mock-flow.spec.ts`  |
| Bild utan metadata                         | `origin.test.ts`, `origin.spec.ts` (JPEG, PNG, WebP)                                             |
| Bild med dokumenterad ursprungsinformation | `origin.test.ts`, `origin.spec.ts` (C2PA)                                                        |

## Granskningsomgångar och vad de hittade

Arbetet gjordes i fyra omgångar. Varje fynd kontrollerades innan något ändrades; bekräftade fel rättades i grundorsaken och fick ett regressionstest.

### Omgång 1 – implementation och tester

Hela sviten skrevs och kördes tills den var grön.

### Omgång 2 – fem oberoende granskare

Fem separata granskare läste koden utan att ha sett varandras resultat: arkitektur (15 fynd), säkerhet och integritet (13), testning (15 luckor), faktagranskningsmetodik (15) samt tillgänglighet och användarupplevelse (18). Bekräftade problem och rättningar:

| Område         | Problem                                                                                               | Rättning                                                                                                            |
| -------------- | ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Metodik        | En enda sekundärkälla kunde räcka för en kategorisk etikett.                                          | Kategoriska etiketter kräver en myndighets- eller statistikkälla, eller minst två av varandra oberoende källor.     |
| Metodik        | Två artiklar från samma utgivare, samma domän eller med samma citat räknades som två källor.          | Sådana källor räknas som en.                                                                                        |
| Metodik        | ”Missvisande utan sammanhang” kunde ges utan källa som visade sammanhanget.                           | Etiketten kräver en bärande källa som inte bara stöder påståendet.                                                  |
| Metodik        | Hög säkerhet kunde bygga på en källtyp som leverantören själv uppgett.                                | Källtyp och roll avgörs av fasta domänlistor; hög säkerhet kräver en sådan källtyp, två oberoende källor och datum. |
| Metodik        | Leverantören kunde bedöma ett påstående som inte stod i den markerade texten.                         | Påståendet jämförs med markeringen; främmande påståenden får ingen bedömning.                                       |
| Metodik        | Leverantörens förklaring stod kvar bredvid en bedömning som reglerna hade ändrat.                     | Förklaring, detaljer och för-/emot-punkter töms när bedömningen ändras.                                             |
| Metodik        | Ett citat som fanns på sidan räknades som stöd även när sidan bara återgav eller avfärdade uppgiften. | Proxyn känner igen återgivet tal, avfärdanden, saknade tal och kopior av markeringen; sådana källor stöder inte.    |
| Säkerhet       | HTML-tolkningen kunde ta kvadratisk tid på ett fientligt dokument.                                    | Linjär tolkning; tidstest med fientliga dokument.                                                                   |
| Säkerhet       | Text som en sida döljer för läsaren kunde nå språkmodellen.                                           | Dolda delar tas bort innan texten används.                                                                          |
| Säkerhet       | En sidhämtning kunde bli hängande och hålla sin plats i kön.                                          | Hämtningen avgörs alltid; platsen frigörs; dekomprimering avbryts vid gränsen.                                      |
| Säkerhet       | Osynliga tecken och förväxlingsbara bokstäver kunde lura mönsterkontrollerna.                         | Texten normaliseras före jämförelse.                                                                                |
| Integritet     | Väntande markerad text kunde ligga kvar i sessionslagringen om panelen aldrig öppnades.               | Texten raderas av sig själv efter tidsgränsen och vid uppstart.                                                     |
| Arkitektur     | Säkerhetsskriptet granskade bara källkoden.                                                           | Det söker även igenom det byggda tillägget.                                                                         |
| Arkitektur     | Ett tillägg som proxyn inte godkänt fick ett obegripligt nätverksfel.                                 | Proxyn svarar med ett läsbart besked; panelen förklarar vad som ska göras.                                          |
| Tillgänglighet | Upplysningen om att resultatet är maskinellt stod sist.                                               | Den står överst och intill varje bedömning.                                                                         |
| Tillgänglighet | Förhandsvisningen före sändning visade bara början av texten.                                         | Hela texten som skickas visas.                                                                                      |
| Tillgänglighet | Kopiering gav ingen synlig kvittens; felvyn saknade ”Försök igen”.                                    | Båda finns nu, även för skärmläsare.                                                                                |
| Testning       | Luckor i testerna för evidensregler, proxyns kontroller, manifestvalideraren och felvyerna.           | Nya testfiler och fler E2E-tester (se tabellerna ovan).                                                             |

Två fynd bekräftades inte och ändrades därför inte i sak:

- Att etiketten ”Motsägs av tillgängliga källor” borde skrivas med versaler. Skrivsättet följer kravspecifikationen.
- Att sidhämtningen gick att lura med en privat IP-adress skriven direkt i adressen. Det gick inte att utnyttja – adressen spärrades redan av SSRF-skyddet. En extra kontroll lades ändå till i hämtningen, som försvar på djupet.

### Omgång 3 – fientlig testning

| Angreppsförsök                                                               | Utfall                                                                                                                   |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Kategorisk etikett eller hög säkerhet utan underlag                          | 3 000 slumpade fientliga svar: ingen kom igenom.                                                                         |
| Påhittad säkerhet i procent (”Jag är 97 % säker”)                            | **Fel hittat:** ströks bara i ett fält. Rättat – stryks nu i all fritext. Regressionstest finns.                         |
| Avfärdande efter citatet (”… stämmer inte”)                                  | **Fel hittat:** upptäcktes inte. Rättat. Regressionstest finns.                                                          |
| Personomdömen i andra böjningsformer                                         | **Fel hittat:** två luckor i ordlistan. Rättat. Regressionstest finns.                                                   |
| Dold text med nollstorlek, genomskinlig färg, bortklippt eller utanför sidan | **Lucka hittad:** fler dolda-text-mönster känns nu igen. Regressionstest finns.                                          |
| Påhittade källor, citat och adresser                                         | Stryks: bara sidor som proxyn själv hämtat och citat som står ordagrant på sidan visas.                                  |
| Styrförsök i markeringen och i hämtade sidor                                 | Ändrar inte bedömningen; flaggas i faktarutan.                                                                           |
| Olika behandling av politiska avsändare                                      | Identiska instruktioner och identisk kod för åtta partier; samma klassning av partiernas webbplatser.                    |
| Läckage av markerad text                                                     | Texten finns bara i sessionslagringen, raderas efter överlämning och loggas aldrig.                                      |
| Krasch vid oväntade svar                                                     | Skräp, avkortad JSON, fel typ, för stort svar, avbruten anslutning, svar som aldrig kommer: alla ger ett begripligt fel. |
| Publicering eller ändring av sidan                                           | Omöjligt utan behörigheter som manifestet saknar; valideraren underkänner varje försök att lägga till dem.               |
| Förfalskade `Host`- och `Origin`-rubriker mot proxyn                         | Avvisas.                                                                                                                 |

### Omgång 4 – slutkontroll

- Ny klon av grenen, `npm ci` och `npm run verify` enligt README: grönt.
- `npm run test:e2e:gesture`: grönt.
- `git status` efter bygge och tester: inga ospårade eller ändrade filer (`dist/`, `dist-proxy/`, `release/`, `node_modules/` och testresultat är undantagna i `.gitignore`).
- Säkerhetsskriptet hittade inga hemligheter, temporära filer eller oväntat stora filer.
- Länkar och filnamn i dokumentationen är kontrollerade mot filträdet.

## Inte kört

Följande har **inte** testats. Inget av det redovisas som godkänt.

| Vad                                                    | Varför                                                                                    | Så kan du köra det själv                                                                              |
| ------------------------------------------------------ | ----------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Anrop mot Anthropics riktiga API                       | Inga inloggningsuppgifter fanns i testmiljön.                                             | Följ ”Proxyläge” i [README.md](README.md): `cp .env.example .env`, `ant auth login`, `npm run proxy`. |
| Hur ofta en riktig modell bedömer rätt                 | Kräver riktiga anrop och ett facit.                                                       | Granska påståenden du själv kan facit på, i proxyläge.                                                |
| Politisk symmetri hos en riktig modell                 | Kräver riktiga anrop. Testerna visar bara att kod och instruktioner är identiska.         | Granska speglade påståenden i proxyläge och jämför.                                                   |
| Nedgradering från `https` till `http` vid omdirigering | Kräver en testserver med giltigt certifikat. Koden stoppar det, men det saknar eget test. | –                                                                                                     |
| Chrome, Edge och Brave                                 | Bara Playwrights Chromium fanns i testmiljön.                                             | `npm run build` och läs in `dist/` enligt README.                                                     |
| Skärmläsare (NVDA, JAWS, VoiceOver)                    | Går inte att köra i en huvudlös Linux-miljö.                                              | Öppna panelen med skärmläsaren påslagen.                                                              |
| Windows och macOS                                      | Testmiljön var Linux.                                                                     | `npm ci && npm run verify`. Gesttestet finns bara för Linux.                                          |
| Inläsning via `chrome://extensions` för hand           | Testerna läser in tillägget med startflaggan `--load-extension`.                          | Följ ”Snabbstart” i README.                                                                           |
| Publicering i Chrome Web Store                         | Ingår inte i den här versionen.                                                           | –                                                                                                     |

Proxyns koppling till API:t är i stället testad med det riktiga SDK:t mot en lokal efterbildning av API:ts strömmande svar (`tests/integration/anthropic-backend.test.ts`, `tests/integration/full-chain.test.ts`). Det visar att proxyn hanterar svaren den förväntar sig – inte att det riktiga API:t svarar så.

Fler begränsningar står i [LIMITATIONS.md](LIMITATIONS.md).
