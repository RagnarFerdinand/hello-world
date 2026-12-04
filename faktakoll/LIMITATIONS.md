# Begränsningar och kvarstående risker

Det här är version 0.1 – en första fungerande version. Listan nedan är avsedd att vara fullständig och ärlig, inte smickrande.

## Vad en faktaruta är – och inte är

- **Resultatet är maskinellt framtaget och kan vara fel.** Det är ett underlag att kontrollera, inte ett avgörande. Därför visas alltid källorna, osäkerheterna och säkerhetsgraden.
- **Citatkontrollen visar att texten står på sidan – inte att sidan har rätt.** Proxyn kontrollerar att varje citat finns ordagrant på den hämtade sidan. Den kan inte avgöra om källan är tillförlitlig i sak.
- **Källans hållning sätts av språkmodellen.** Om en källa stöder, motsäger eller nyanserar ett påstående är modellens läsning av utdraget, och det står utskrivet vid varje källa. Proxyn gör fyra grova, mekaniska kontroller som fångar de vanligaste felen (sidan återger bara ett uttalande, sidan avfärdar uppgiften, påståendets tal finns inte på sidan, sidan är samma text som granskas). De bygger på ordlistor på svenska och engelska och missar andra språk och ovanliga formuleringar. De kan också slå till i onödan – till exempel räknas ett årtal som ett tal som måste stå på sidan – men ett sådant fel gör bara bedömningen försiktigare. Citatet visas under ”Visa mer” så att det går att kontrollera.
- **Ett påstående på ett annat språk än källan kontrolleras sämre.** Jämförelsen mellan påstående och sida görs på tal, inte på ord, så en svensk text som granskas mot engelska källor får mindre mekanisk kontroll.
- **Oberoende mellan källor bedöms grovt.** Två källor räknas som oberoende om de har olika huvuddomän, olika utgivarnamn och olika utdrag. Koncernägande, eller en artikel som återger en annan med egna ord, upptäcks inte. Utgivarnamnet kommer från sidan själv och kan vara fel; det används därför bara för att slå ihop källor, aldrig för att räkna dem som fler.
- **Kravet på oberoende bekräftelse gör verktyget försiktigt.** En ensam tidningsartikel räcker inte för ”belagt”. Många korrekta påståenden får därför ”obestyrkt” – det är avsett.
- **Tidsmässig relevans kontrolleras bara delvis.** Publiceringsdatum läses ur sidans metadata när det finns, och saknade datum redovisas. Koden sänker säkerheten när ett påstående med ord som ”i dag” eller ”förra året” bara har källor äldre än cirka 18 månader, eller när påståendet gäller ett år efter den nyaste källan. Andra tidsfel – en gammal uppgift som presenteras utan tidsord – avgörs av modellen. Datum i sidans metadata kan dessutom vara fel.
- **Indelningen i sakpåståenden, åsikter, värderingar, förutsägelser och retorik** görs av modellen (proxyläge) eller av enkla språkregler (demoläge). Gränsfall – satir, ironi, blandade meningar – kan hamna fel.
- **Bara den markerade texten finns att tillgå.** Tillägget ser inte resten av sidan. Påståenden som bygger på sammanhang (”han sa det i går”, ”den siffran”) kan missförstås eller bli omöjliga att granska.

## Källor

- **Listan över myndigheter är inte fullständig.** De två högsta källtyperna – lag, myndighet, domstol och officiell statistik – ges bara till domäner på en fast lista i `proxy/sources.ts` (svenska myndigheter och ett antal internationella). En myndighet som saknas i listan visas som ”Övrig källa”. Lägg till egna med `AUTHORITY_DOMAINS`.
- **Övriga källtyper föreslås av modellen.** Vetenskap, primärdokument och journalistik kan inte avgöras av domännamnet och är modellens klassning. De ger därför aldrig ensamma hög säkerhet. Listan över fristående faktagranskare är kort och fast; en faktagranskare som saknas räknas som journalistik.
- **Bara riksdagspartiernas egna webbplatser känns igen som partskällor av koden.** Ungdomsförbund, kampanjsidor, andra länders partier, företag och organisationer som själva är part i saken klassas av modellen.
- **Huvuddomän bestäms med en förenklad regel**, inte hela Public Suffix List. Ovanliga landsdomäner kan grupperas fel.
- **Bara HTML och ren text läses.** PDF-filer, bilder och sidor som kräver JavaScript för att visa innehållet kan inte läsas och redovisas som ej tillgängliga. Många myndighetsdokument är PDF-filer.
- **Betalväggar, inloggning och robotspärrar respekteras.** Sådana sidor läses inte och proxyn försöker inte ta sig förbi dem. Källor på plattformar som kräver inloggning hämtas aldrig.
- **Antalet källor är begränsat:** högst 3 sidor per påstående och 10 per granskning som standard, och högst 8 webbsökningar.

## Omfång

- Högst **5 000 tecken** av markeringen granskas; resten kapas, och det redovisas.
- Högst **8 påståenden** per granskning i proxyläge (12 i demoläge).
- Gränssnittet finns på **svenska och engelska**. Text på andra språk kan skickas men är inte testad.
- Faktarutan visas i **sidopanelen** (eller ett eget fönster), inte ovanpå webbsidan. Det är ett medvetet val: att rita på sidan kräver behörighet att läsa och ändra den.

## Styrförsök (prompt injection)

Skydden beskrivs i [SECURITY.md](SECURITY.md). De minskar risken men tar inte bort den:

- En webbsida kan vara skriven för att vilseleda – med innehåll som faktiskt står på sidan. Citatkontrollen stoppar påhittade citat, inte vilseledande källor.
- Modellens fritext (förklaring, argument för och emot) kan påverkas av det den läser. Den är begränsad i längd och form och rensas från omdömen om personer, men innehållet granskas inte i sak av kod.
- Flaggan för misstänkta styrförsök bygger på kända formuleringar och missar nya varianter.
- **Dold text upptäcks bara när sidan döljer den i själva HTML-koden** (attribut eller inline-stil). Text som döljs med en extern stilmall, en CSS-klass eller skript ser ut som vanlig text för proxyn. Den hamnar då i datablocket – aldrig i instruktionerna – men modellen kan påverkas av den.
- Listorna över omdömen om personer och facit-formuleringar är språkliga och grova, på svenska och engelska. De kan missa nya uttryck och i sällsynta fall stryka en oskyldig mening.

## Den lokala proxyn

- **Kontrollen av `Origin` skyddar mot webbsidor, inte mot program på din dator.** Ett annat program som körs som du kan anropa proxyn och ange valfritt ursprung. Begränsningen av antal anrop per minut håller nere kostnaden men hindrar inte anropen.
- **Tillägget kontrollerar inte att det är just Faktakolls proxy som svarar.** Det talar med den adress på den egna datorn som du har angett. Ett annat program som lyssnar på samma port skulle få den markerade texten. Svaret går ändå genom samma schema och evidensregler.
- **`SOURCE_URL_POLICY=any-public` försvagar skyddet** mot styrförsök och bör inte användas; se README.
- Källor hämtas även över okrypterad `http` om sökningen pekar ut en sådan adress. Innehållet kan då ha ändrats på vägen.
- Trafiken mellan tillägget och proxyn är okrypterad HTTP, men lämnar aldrig datorn (`127.0.0.1`).
- **Varje granskning kostar pengar** hos API-leverantören: två eller fler modellanrop och upp till 8 webbsökningar.
- **Reservmodell är påslagen som standard** (`ANTHROPIC_FALLBACKS=on`): API:t får då köra om en avböjd förfrågan på en annan modell. Stäng av med `off`.
- Källsidornas webbplatser ser din IP-adress när proxyn hämtar dem.

## Ursprung och AI-indikationer (experimentell)

- **Content Credentials (C2PA) verifieras inte kryptografiskt i version 0.1.** Funktionen ser att informationen finns men kan inte bekräfta signaturen. Resultatet ”verifierad ursprungsinformation finns” ges därför aldrig i praktiken. Stödet finns förberett i koden (`ProvenanceVerifier`) och är testat med en låtsasverifierare.
- **Ingen AI-detektor ingår.** Bedömningen bygger enbart på uppgifter som finns inbäddade i filen.
- **För text finns ingen metod alls** – beskedet är alltid ”ingen tillförlitlig bedömning kan göras”.
- Bara JPEG, PNG och WebP, högst 25 MB. Bilden måste sparas och väljas som fil; tillägget kan inte läsa bilder direkt från en webbsida.
- Metadata kan saknas, tas bort eller förfalskas. Att metadata saknas säger ingenting om äkthet.

## Vad som inte är testat

- **Anthropics riktiga API har inte anropats** i den här miljön – det fanns inga inloggningsuppgifter. Proxyns koppling är testad mot en lokal efterbildning av API:ts strömmande svar, med det riktiga SDK:t. Att riktiga svar ser ut som förväntat, att webbsökningen fungerar och hur bra bedömningarna blir i praktiken är alltså **obekräftat**. Kontrollera själv: följ ”Proxyläge” i [README.md](README.md) och granska ett påstående du kan facit på.
- **Bedömningarnas kvalitet är inte utvärderad.** Testerna visar att reglerna tillämpas och att fel hanteras – inte hur ofta en riktig modell bedömer rätt.
- **Politisk symmetri hos en riktig modell är inte uppmätt.** Testerna visar att koden, instruktionerna och det som skickas till modellen är identiska oavsett avsändare. Om en riktig språkmodell ändå söker eller läser olika beroende på vem ett påstående gäller kan bara mätas med riktiga anrop.
- **Nedgradering från `https` till `http` vid omdirigering** stoppas av koden men har inget eget automatiskt test (det kräver en testserver med giltigt certifikat).
- **Bara Chromium** (Playwrights version, 158) är testad. Chrome, Edge och Brave bör fungera från version 116 men är inte körda. Firefox och Safari stöds inte.
- **Ingen skärmläsare har använts.** Tillgängligheten är testad med axe, tangentbord och automatiska kontroller av fokus, kontrast och omflöde – inte med NVDA, JAWS eller VoiceOver.
- **Högerklicksmenyn i huvudlöst läge.** De vanliga E2E-testerna kan inte klicka i webbläsarens egen meny eller öppna sidopanelen; där efterliknas menyvalet. Det riktiga flödet – mus, meny, sidopanel – testas separat i ett riktigt fönster, men bara på Linux (`npm run test:e2e:gesture`).
- **Publicering i Chrome Web Store** är inte gjord eller provad. Tillägget installeras okomprimerat.
- Windows och macOS: byggskripten är skrivna för att fungera där men är bara körda på Linux.
