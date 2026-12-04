# Arkitektur

## Översikt

```text
 Webbsida                 Tillägget (Chrome, Manifest V3)                    Din dator            Internet
┌──────────┐  markerad  ┌────────────────┐  storage.session  ┌───────────┐
│ valfri   │───text────▶│ service worker │──────────────────▶│ sidopanel │
│ sida     │ (högerklick)│ background.ts  │   (bara minnet)   │ panel.ts  │
└──────────┘            └────────────────┘                   └─────┬─────┘
   tillägget kan inte                                              │ runFactCheck()
   läsa eller ändra sidan                                          ▼
                                                     ┌──────────────────────────┐
                                                     │ core/pipeline.ts         │
                                                     │ 1 rensa och kapa indata  │
                                                     │ 2 leverantör (provider)  │──┐
                                                     │ 3 schemavalidering       │  │
                                                     │ 4 evidensregler          │  │
                                                     └──────────────────────────┘  │
                                         ┌─────────────────────────────────────────┘
                                         ▼
                         ┌───────────────┴────────────────┐
                         │                                │
                  MockProvider                      ProxyProvider ──HTTP──▶ lokal proxy (127.0.0.1)
                  (demoläge, inget nät)                                     │ 1 sök kandidater ───▶ språkmodell + webbsök
                                                                            │ 2 hämta sidorna ────▶ källsidor
                                                                            │ 3 bedöm mot utdrag ─▶ språkmodell
                                                                            │ 4 kontrollera citat (kod, inte modell)
```

Tre delar, med tydliga gränser:

1. **Tillägget** (`src/`, byggs till `dist/`) – gränssnitt, indatahantering, validering och evidensregler. Inga hemligheter, inga behörigheter till webbsidor.
2. **Leverantören** (`src/providers/`) – ett litet gränssnitt med två implementationer: demoläge och lokal proxy.
3. **Proxyn** (`proxy/`, byggs till `dist-proxy/`) – ett separat Node-program på användarens dator. Håller API-nyckeln, talar med språkmodellen och hämtar källsidor.

## Flödet steg för steg

1. Användaren markerar text och väljer **Faktagranska markerad text**. Webbläsaren lämnar `selectionText` till service workern (`contextMenus.onClicked`). Det är det enda tillägget någonsin får från sidan.
2. Service workern (`src/ext/background.ts`) öppnar sidopanelen – synkront i klickhanteraren, eftersom Chrome kräver en användarhandling – och lägger texten i `chrome.storage.session` (`src/ext/pending.ts`). Går sidopanelen inte att öppna används ett eget litet fönster i stället.
3. Panelen (`src/ext/panel/panel.ts`) hämtar texten och raderar direkt den post den läste. Hämtar ingen panel texten raderar service workern den själv efter två minuter, och en post som blivit för gammal rensas varje gång service workern startar.
4. I proxyläge visas först en bekräftelse med exakt vad som ska skickas.
5. `runFactCheck` (`src/core/pipeline.ts`) kör kedjan: rensa och kapa texten → anropa leverantören med tidsgräns och avbrottssignal → validera svaret mot ett schema → tillämpa evidensreglerna.
6. Resultatet ritas upp med DOM-noder (`src/ext/panel/render.ts`, `dom.ts`) – aldrig via HTML-strängar.

## Viktiga designval

### Inga behörigheter till webbsidor

Manifestet begär bara `contextMenus`, `sidePanel` och `storage`. Inga värdbehörigheter, inga innehållsskript, inga `web_accessible_resources`. Att tillägget aldrig publicerar eller ändrar något är därmed inte en fråga om disciplin i koden – webbläsaren tillåter det inte. Priset är att tillägget inte kan rita en ruta ovanpå sidan; faktarutan visas i sidopanelen (eller ett eget fönster).

### Modellens svar är ett förslag, inte ett resultat

En leverantör returnerar `unknown`. Ingenting litar på svaret förrän det har gått igenom två steg som inte går att kringgå:

- **Schemavalidering** (`src/core/schema.ts`, valibot): fel form, okända etiketter, för långa fält eller för många poster → hela svaret avvisas med ”ogiltigt svar”.
- **Evidensregler** (`src/core/guardrails.ts`): deterministisk kod som bara kan göra en bedömning _försiktigare_, aldrig mer kategorisk.

Evidensreglerna i korthet:

| Regel                                                                              | Följd                                                     |
| ---------------------------------------------------------------------------------- | --------------------------------------------------------- |
| Uttalandet är en åsikt, värdering, förutsägelse eller retorik                      | alltid INTE ETT KONTROLLERBART SAKPÅSTÅENDE               |
| Påståendet står inte i den markerade texten (andra siffror eller annat innehåll)   | OTILLRÄCKLIGT UNDERLAG – påståendet bedöms inte alls      |
| Påståendet är omformulerat jämfört med markeringen                                 | säkerhetsgrad högst Medel, med anmärkning                 |
| BELAGT / DELVIS BELAGT utan någon bärande, öppnad källa som stöder                 | OBESTYRKT eller OTILLRÄCKLIGT UNDERLAG                    |
| MOTSÄGS utan någon bärande källa som motsäger                                      | OTILLRÄCKLIGT UNDERLAG                                    |
| Den avgörande sidan saknar oberoende bekräftelse (se nedan)                        | OBESTYRKT                                                 |
| MISSVISANDE UTAN SAMMANHANG utan en bärande källa som visar sammanhanget           | OTILLRÄCKLIGT UNDERLAG eller OBESTYRKT                    |
| BELAGT eller MOTSÄGS när bärande källor pekar åt olika håll                        | OBESTYRKT, och oenigheten visas                           |
| OBESTYRKT utan att någon källa har kunnat öppnas                                   | OTILLRÄCKLIGT UNDERLAG                                    |
| Färre än två av varandra oberoende bärande källor                                  | säkerhetsgrad högst Medel, med anmärkning                 |
| Alla relevanta källor saknar datum                                                 | säkerhetsgrad högst Medel, med anmärkning                 |
| Källorna är för gamla för ett påstående om nuläget eller ett senare år             | säkerhetsgrad högst Medel, med anmärkning                 |
| Ingen relevant källa är myndighet, officiell statistik eller listad faktagranskare | säkerhetsgrad högst Medel, med anmärkning                 |
| Bedömningen ändrades av en regel                                                   | säkerhetsgrad Låg, och den ursprungliga etiketten visas   |
| Bedömningen eller säkerhetsgraden ändrades                                         | leverantörens förklaring respektive motivering visas inte |
| Fritexten fäller omdömen om en person (”ljuger”, ”lögnare” …)                      | all fritext kastas, OTILLRÄCKLIGT UNDERLAG                |
| Fritexten utger sig för att vara facit (”utan tvekan sant”, ”95 % säker”)          | den texten visas inte, med anmärkning                     |
| Källa med ogiltig adress, eller hämtad ”i framtiden”                               | källan tas bort, med anmärkning                           |

En källa är **bärande** bara om den har öppnats, inte är användargenererat innehåll och inte är partens egen källa. Källor som inte kunde öppnas visas alltid, märkta som ej tillgängliga, och utan uppgift om källtyp eller hållning – ingenting sådant har kunnat kontrolleras.

**Oberoende bekräftelse** betyder antingen en källa av typen lag/myndighet/domstol eller officiell statistik, eller minst två av varandra oberoende källor varav minst en inte är en ”övrig källa”. Två källor räknas som _en_ om de delar huvuddomän, har samma utgivarnamn (även ”X” och ”X Nyheter”) eller återger exakt samma utdrag – det sista fångar samma byråtext på flera webbplatser.

När listan över källor måste kortas (högst 8 visas) görs det före bedömningen, och en motsägande källa eller en källa som inte gick att öppna väljs aldrig bort.

Reglerna känner inte till parti, person eller avsändare. Samma underlag ger alltid samma utfall.

### Proxyn läser källorna själv

Språkmodellen får aldrig vara ensam om att säga vad en källa innehåller. Proxyn (`proxy/pipeline.ts`) arbetar i fyra steg:

1. **Sökning.** Modellen delar upp texten i uttalanden, klassar dem och söker på webben efter kandidatkällor för sakpåståendena. Svaret lämnas genom ett strikt verktygsschema.
2. **Hämtning.** Proxyn hämtar kandidatsidorna själv (`proxy/fetcher.ts`), som standard bara adresser som sökverktyget faktiskt returnerade – inte adresser som modellen kan ha hittat på.
3. **Bedömning.** Modellen får påståendena och utdrag ur de hämtade sidorna, utan verktyg, och svarar i ett fast JSON-schema. Varje källhänvisning måste peka på en hämtad sida och innehålla ett ordagrant citat.
4. **Kontroll i kod.** Varje hänvisning kontrolleras: sidan måste ha hämtats för just det påståendet, och citatet måste stå ordagrant i sidans text. Titel, utgivare, datum och hämtningstid tas från proxyns egen hämtning – aldrig från modellen. Källtyp och roll avgörs av fasta listor i `proxy/sources.ts` där det går: de två högsta källtyperna (myndighet, officiell statistik) och typen ”oberoende faktagranskare” ges bara till domäner på listorna, riksdagspartiernas egna webbplatser är alltid partskällor – alla åtta, behandlade lika – och kända plattformar för användargenererat innehåll märks alltid som sådant.
5. **Stöder sidan verkligen påståendet?** Att ett utdrag står på en sida betyder inte att sidan står för uppgiften. `proxy/evidence.ts` gör fyra mekaniska kontroller som bara kan göra en källa _svagare_: en sida som återger vad någon har sagt (citat, pratminus, ”sa att”), en sida som avfärdar uppgiften (”det är en myt att …”) och en sida där påståendets tal inte förekommer räknas som ”nyanserar” i stället för ”stöder”; en sida som innehåller hela den markerade texten räknas som partskälla, eftersom en text inte kan bekräfta sig själv.

Innan en sida används tas skript, stilar, kommentarer, mallar och text som sidan själv döljer för läsaren bort (`proxy/html.ts`). Tolkningen är linjär och klarar dokument som är byggda för att ta lång tid.

En hänvisning som inte klarar kontrollen stryks. Blir ett påstående då utan bärande källor sänker evidensreglerna i tillägget bedömningen.

### Opålitlig text är data, aldrig instruktioner

Markerad text och hämtade sidor kan innehålla försök att styra modellen. Skyddet har flera lager:

- Systeminstruktionerna är fasta och skrivs aldrig ihop med användardata.
- Data läggs i block med en slumpad engångsmarkör (`<selected-text-…>`, `<page-…>`). Markören tas bort ur datan, så blocken går inte att stänga inifrån.
- Modellens utdata begränsas av scheman: den kan bara välja bland fasta etiketter.
- Det som ändå skulle slinka igenom – en påhittad källa, en omotiverat säker etikett – fångas av citatkontrollen och evidensreglerna, som inte går att påverka med text.
- Tillägget flaggar misstänkta styrförsök för användaren. Flaggan ändrar aldrig hur texten behandlas.

### Hemligheter finns bara i proxyn

Tillägget har ingen nyckel och inget fält för en. API-nyckeln läses av Anthropics SDK i proxyprocessen (från `ant auth login` eller miljövariabeln) och rör aldrig proxyns egen kod, loggar eller svar. Proxyn lyssnar enbart på `127.0.0.1` och släpper bara in de tilläggsursprung som står i `ALLOWED_ORIGINS`.

### Utbytbar leverantör

Två gränssnitt gör leverantören utbytbar utan att resten ändras:

```ts
// src/providers/provider.ts – tillägget → leverantör
interface FactCheckProvider {
  readonly id: string;
  readonly local: boolean; // true = ingenting lämnar datorn
  check(request: FactCheckRequest, options: { signal: AbortSignal }): Promise<unknown>;
}

// proxy/llm/backend.ts – proxyn → språkmodell
interface LlmBackend {
  readonly id: string;
  discover(input: DiscoveryInput, options: { signal: AbortSignal }): Promise<DiscoveryOutput>;
  assess(input: AssessmentInput, options: { signal: AbortSignal }): Promise<unknown>;
}
```

Vilken leverantör som används väljs i inställningarna (`src/providers/index.ts`). En annan språkmodell läggs till som en ny `LlmBackend`; sökning efter källor, hämtning, citatkontroll och evidensregler är oförändrade.

### Demoläget

`MockProvider` (`src/providers/mock/`) gör inga nätverksanrop och svarar med påhittade data om den fiktiva orten Exempelköping. Alla ”källor” pekar på `example.org`, `example.com` eller `example.net` under `/syntetisk-testdata/`. Svaret går genom exakt samma validering och evidensregler som ett riktigt svar, och varje resultat märks tydligt som demoläge – i panelen, i kopierad text och i felrapporten.

### Fristående funktion för ursprung och AI-indikationer

`src/origin/` läser metadata ur en bildfil som användaren själv väljer: Content Credentials (C2PA), IPTC:s uppgift om digital källtyp i XMP, EXIF och inbäddade genereringsparametrar. Funktionen är experimentell, ligger i en egen hopfälld del av panelen och har ingen koppling till granskningskedjan – ingen kod i `src/core/` importerar något från `src/origin/`.

Resultatet är ett av fyra garderade besked. Ett enskilt detektorutslag räcker aldrig för en etikett, och ”verifierad ursprungsinformation” ges bara efter kryptografisk verifiering – vilket version 1 inte har (se [LIMITATIONS.md](LIMITATIONS.md)).

## Filöversikt

```text
static/manifest.json            behörigheter och CSP
src/core/
  pipeline.ts                   runFactCheck: hela kedjan, tidsgräns, avbrott
  schema.ts                     scheman för alla externa data (valibot)
  guardrails.ts                 evidensreglerna
  neutrality.ts                 upptäcker omdömen om personer och facit-formuleringar
  injection.ts                  flaggar misstänkta styrförsök
  text.ts, url.ts, dates.ts     rensning, URL-validering, datum
  format.ts                     text för urklipp och felrapport
  limits.ts, types.ts           gränser och typer
src/providers/
  provider.ts, index.ts         gränssnitt och val av leverantör
  proxy-provider.ts             anrop till den lokala proxyn
  mock/                         demoläget
src/ext/
  background.ts                 service worker: meny, överlämning
  pending.ts, settings.ts       väntande text, inställningar
  panel/                        sidopanelen
  options/                      inställningssidan
src/origin/                     ursprungsinformation i bilder (experimentell)
src/i18n/                       sv, en
proxy/
  main.ts, config.ts            start och inställningar
  server.ts                     HTTP-server: Host, Origin, CORS, gränser
  pipeline.ts                   sök → hämta → bedöm → kontrollera
  fetcher.ts, ssrf.ts, html.ts  säker sidhämtning och textutdrag
  sources.ts                    källklassning efter domän (myndigheter, faktagranskare, partier, plattformar)
  evidence.ts                   mekaniska kontroller: återgivet tal, avfärdande, tal, kopierad text
  llm/                          gränssnitt, Anthropic-koppling, instruktioner, scheman
scripts/                        build, package, validate-manifest, security-audit
```

## Beroenden

Körtid: `valibot` (schemavalidering, i tillägget och proxyn) och `@anthropic-ai/sdk` (bara i proxyn). Allt annat är utvecklingsverktyg: TypeScript, esbuild, Vitest, Playwright, axe, ESLint, Prettier. Versionerna är låsta exakt i `package.json` och `package-lock.json`.

Bygget (`scripts/build.mjs`) paketerar tillägget med esbuild till tre skriptfiler utan källkartor och utan dynamisk kod. Proxyns kod och beroenden hamnar aldrig i `dist/`.
