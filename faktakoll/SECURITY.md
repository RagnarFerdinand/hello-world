# Säkerhet

Grundhållning: markerad text, svar från leverantören och innehåll på hämtade webbsidor är **opålitlig data**. Den behandlas aldrig som kod, aldrig som HTML och aldrig som instruktioner.

## Rapportera en sårbarhet

Öppna ett ärende i projektets repository och märk det ”säkerhet”. Ta inte med känsliga uppgifter i ärendet; beskriv hur felet återskapas med syntetiska data.

## Hotbild och skydd

### 1. En webbsida försöker utnyttja tillägget

| Hot                                                     | Skydd                                                                                                                                                                |
| ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sidan vill få tillägget att läsa eller ändra något      | Tillägget har inga värdbehörigheter och inga innehållsskript. Det kan inte röra sidor.                                                                               |
| Sidan vill starta en granskning eller läsa ett resultat | Tillägget tar inte emot meddelanden från sidor (`externally_connectable` saknas) och har inga `web_accessible_resources`; dess sidor kan inte ramas in eller hämtas. |
| Sidan vill komma åt den väntande texten                 | Texten ligger i `chrome.storage.session` med standardnivån `TRUSTED_CONTEXTS` – bara tilläggets egna sidor når den.                                                  |

### 2. Skadlig text i markeringen eller i ett svar (XSS)

- All utdata skapas som DOM-noder med `textContent` (`src/ext/panel/dom.ts`). `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write` och `srcdoc` är förbjudna av ESLint i hela projektet.
- Sträng CSP för tilläggets sidor: `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src http://127.0.0.1:* http://localhost:*; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`. Inga inbäddade skript, ingen `eval`, inga externa resurser.
- Länkar skapas bara för giltiga `http:`- och `https:`-adresser utan inloggningsuppgifter, alltid med `rel="noopener noreferrer"` och `target="_blank"`. Värdnamnet skrivs alltid ut i klartext bredvid titeln, så en titel kan inte dölja vart länken går.
- Osynliga tecken, tecken som vänder textriktningen och staplade kombinerande tecken tas bort ur all extern text (`src/core/text.ts`).

### 3. Felaktiga eller fientliga svar från leverantören

- Varje svar valideras mot ett strikt schema (`src/core/schema.ts`): fasta etiketter, längdgränser på varje fält, högst 50 påståenden i ett svar och 12 som visas, högst 8 källor per påstående.
- Svar över 512 kB läses inte färdigt.
- Evidensreglerna (`src/core/guardrails.ts`) kan bara sänka en bedömning. Se [ARCHITECTURE.md](ARCHITECTURE.md).
- Ett påstående som inte står i den markerade texten bedöms inte: en leverantör kan inte byta ut det användaren markerade mot något annat.
- Fritext från leverantören visas inte bredvid en bedömning som reglerna har ändrat, och text med omdömen om personer, facit-formuleringar eller påhittade procenttal visas inte alls.
- Allt har tidsgräns och går att avbryta; ett sent svar från en avbruten granskning visas aldrig.

### 4. Styrförsök mot språkmodellen (prompt injection)

Gäller både den markerade texten och innehåll på hämtade sidor.

- Systeminstruktioner och data hålls isär. Data ligger i block märkta med en slumpad engångsmarkör som tas bort ur datan – blocken går inte att stänga eller förfalska inifrån.
- Modellen kan bara svara inom fasta scheman.
- Modellen bestämmer inte vilka adresser som hämtas: som standard hämtas bara adresser som sökverktyget returnerat.
- Sökresultat och hämtade sidor anges uttryckligen som opålitliga i instruktionerna.
- Text som en sida döljer för läsaren – `hidden`, `aria-hidden`, och inline-stilar som `display:none`, nollstorlek, genomskinlighet eller placering utanför sidan – tas bort innan sidan används, liksom skript, stilar, kommentarer och mallar.
- Modellens uppgifter om källor kontrolleras i kod: citatet måste stå ordagrant på den hämtade sidan; titel, utgivare och datum tas från proxyns egen hämtning; källtyp och roll avgörs av fasta domänlistor där det går (myndigheter, faktagranskare, partiernas egna webbplatser, plattformar för användargenererat innehåll).
- Att citatet står på sidan räcker inte: sidor som bara återger ett uttalande, avfärdar uppgiften, saknar påståendets tal eller innehåller hela den markerade texten räknas inte som stöd (`proxy/evidence.ts`).
- Tillägget flaggar misstänkta styrförsök, även när de är skrivna med osynliga tecken eller förväxlingsbara bokstäver ur andra alfabet. Flaggan är en upplysning och ändrar inte behandlingen.

Det här minskar risken men tar inte bort den – se [LIMITATIONS.md](LIMITATIONS.md).

### 5. Hemligheter

- Tillägget innehåller ingen nyckel och har ingen kod som hanterar en.
- API-nyckeln finns bara i proxyprocessen och läses av SDK:t, inte av proxyns egen kod. Den loggas aldrig och ingår aldrig i ett svar.
- `.env` är undantagen från versionshantering; `.env.example` innehåller inga värden.
- `npm run audit:security` letar efter nyckelliknande strängar i hela källträdet och i det byggda tillägget (`dist/`), och kontrollerar att `.env` aldrig är versionshanterad.
- SDK:ts egen loggning är nedskruvad till varningar, så förfrågningar och svar skrivs inte ut.

### 6. Den lokala proxyn

| Hot                                                   | Skydd                                                                                                                                                                                                                                                                             |
| ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| En annan dator anropar proxyn                         | Lyssnar enbart på `127.0.0.1`.                                                                                                                                                                                                                                                    |
| En webbsida anropar proxyn från din webbläsare        | Bara ursprung i `ALLOWED_ORIGINS` (exakta `chrome-extension://<id>`, inga jokertecken) släpps in. Saknad eller annan `Origin` → 403, före allt annat. Ett annat tillägg får läsa själva felkoden (så att felet går att förklara) men ingenting annat; webbsidor får inte ens det. |
| DNS-rebinding (ett domännamn pekas om till 127.0.0.1) | `Host` måste vara exakt `127.0.0.1:<port>` eller `localhost:<port>`.                                                                                                                                                                                                              |
| Överbelastning eller skenande kostnader               | Högst 6 granskningar per minut (inställbart), begränsad samtidighet, högst 64 kB per anrop, total tidsgräns. En granskning som inte svarar frigör alltid sin plats när tidsgränsen löper ut.                                                                                      |
| Felaktig indata                                       | Strikt schema: okända fält avvisas; bara `application/json`.                                                                                                                                                                                                                      |
| Proxyn luras att hämta interna adresser (SSRF)        | Se nedan.                                                                                                                                                                                                                                                                         |

**Sidhämtningen** (`proxy/fetcher.ts`, `proxy/ssrf.ts`):

- Bara `http` och `https` på standardport, aldrig inloggningsuppgifter i adressen.
- Privata, lokala, länklokala och reserverade adresser blockeras för IPv4 och IPv6, inklusive IPv4 inbäddad i IPv6 (mappad, översatt, NAT64, 6to4) och adresser till molntjänsters metadatatjänster (`169.254.169.254`, `168.63.129.16`).
- Kontrollen görs tre gånger: på adressen innan anslutning, i själva DNS-uppslaget som anslutningen använder (skydd mot rebinding) och på den adress anslutningen faktiskt gick till.
- Omdirigeringar följs manuellt, högst fyra, och varje steg kontrolleras på nytt. Nedgradering från `https` till `http` följs inte.
- Tids- och storleksgränser gäller även efter dekomprimering, och uppackningen avbryts direkt när en gräns nås. Bara textinnehåll tas emot.
- En hämtning avgörs alltid: en server som byter protokoll, stänger utan att svara eller bryter mitt i svaret ger ett fel direkt i stället för att hålla en plats upptagen.
- Sidor tolkas i linjär tid. Dokument byggda för att ta lång tid att tolka (miljontals oavslutade taggar) klaras på millisekunder.
- Den adress som redovisas är alltid en giltig webbadress: en omdirigering till `javascript:`, `data:`, `file:` eller en adress med inloggningsuppgifter följs inte och syns inte i svaret.
- Inga kakor, ingen inloggning. Plattformar som kräver inloggning hämtas inte, och proxyn försöker inte ta sig förbi betalväggar, robotspärrar eller felkoder. En sida som inte går att öppna redovisas som ej tillgänglig.

### 7. Leveranskedjan

- Två körtidsberoenden, alla versioner låsta exakt. `npm audit` ingår i `npm run verify`.
- Ingen fjärrhämtad kod: allt som körs i tillägget ligger i paketet och bygget innehåller inga källkartor.
- `npm run test:manifest` kontrollerar att manifestet har exakt de tre behörigheterna, den stränga CSP:n – exakt de nio direktiven, vart och ett en enda gång – och inga otillåtna nycklar. `npm run audit:security` kontrollerar bland annat att det byggda tillägget inte innehåller `eval`, proxykod, nycklar, anrop till andra adresser än den lokala proxyn eller kod som ändrar åtkomstnivån för sessionslagringen.

## Vad som testas

Säkerhetsegenskaperna ovan har tester på tre nivåer; se [TEST_REPORT.md](TEST_REPORT.md). Några exempel:

- `tests/e2e/security.spec.ts` – CSP:n tillämpas verkligen i Chromium (inbäddat skript, `eval`, externa skript, bilder, ramar och nätverksanrop blockeras); XSS-försök visas som text; en webbsida kan inte nå tilläggets sidor.
- `tests/e2e/no-publish.spec.ts` – tillägget gör inga anrop till sidan, ändrar inte dess DOM och skickar inga formulär.
- `tests/integration/fetcher.test.ts` och `tests/unit/proxy-basics.test.ts` – SSRF-skyddet, omdirigeringar, storleks- och tidsgränser.
- `tests/integration/proxy-server.test.ts` – `Origin`, `Host`, CORS, gränser.
- `tests/unit/proxy-prompts.test.ts`, `tests/unit/proxy-pipeline.test.ts` – styrförsök stannar i datablocken; påhittade källor och citat stryks.
- `tests/unit/proxy-evidence.test.ts` – dold text, fientliga dokument, källistorna och de mekaniska kontrollerna av källans hållning.
- `tests/unit/adversarial.test.ts` – 3 000 slumpade svar från en fientlig leverantör: ingen kategorisk etikett eller hög säkerhet utan underlag, inget påstående som inte står i markeringen.
- `tests/integration/manifest-validator.test.ts` – manifestvalideraren underkänner uppluckrad CSP och extra behörigheter.
