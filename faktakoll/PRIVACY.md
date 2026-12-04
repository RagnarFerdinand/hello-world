# Integritet

Kort version: tillägget får bara den text du själv markerar, och först när du väljer kommandot i högerklicksmenyn. I demoläge lämnar ingenting datorn. I proxyläge skickas den markerade texten vidare – först efter att du bekräftat det.

## Vad tillägget kan komma åt

Tillägget har tre behörigheter: `contextMenus`, `sidePanel` och `storage`. Det har **inga** värdbehörigheter och inga innehållsskript. Det betyder att det inte kan:

- läsa sidors innehåll, adress, titel, kakor eller formulär
- ändra något på en sida, klicka, skriva, publicera, kommentera eller gilla
- se vilka sidor du besöker eller bevaka ett flöde

Det enda tillägget får från en sida är den markerade texten, som webbläsaren lämnar över i det ögonblick du väljer **Faktagranska markerad text**.

## Vad som lagras

| Uppgift            | Var                                    | Hur länge                                                                                                 |
| ------------------ | -------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Dina inställningar | `chrome.storage.local`, på din dator   | Tills du ändrar eller återställer dem                                                                     |
| Markerad text      | `chrome.storage.session` (bara minnet) | Raderas när panelen hämtar den. Hämtas den inte raderas den efter 2 minuter, eller när webbläsaren stängs |
| Resultat           | Panelens minne                         | Tills du rensar, gör en ny granskning eller stänger panelen                                               |

Markerad text och resultat skrivs aldrig till disk. Inställningarna innehåller: läge (demo eller proxy), proxyns adress, om bekräftelse ska visas, tidsgräns, visningssätt och språk. Ingen nyckel, ingen text.

Tillägget loggar ingenting – varken till konsolen eller någon annanstans. Det finns ingen statistikinsamling och inga anrop ”hem”.

## Vad som lämnar datorn

### Demoläge (standard)

Ingenting. Demoläget gör inga nätverksanrop.

### Proxyläge

Först visas en bekräftelse med vart texten skickas och hela den text som skickas, i en ruta som går att rulla. När du godkänner sker följande:

**1. Tillägget → din lokala proxy** (`http://127.0.0.1:<port>/v1/fact-check`, stannar på datorn)

```json
{
  "schemaVersion": 1,
  "requestId": "<slumpat id>",
  "text": "<den markerade texten, högst 5 000 tecken>",
  "language": "sv"
}
```

Inget annat: inte sidans adress, inte sidans titel, inte resten av sidan, inga kakor, ingen referrer. Fälten `schemaVersion` och `requestId` är tekniska; `requestId` slumpas för varje granskning och säger ingenting om dig.

**2. Proxyn → Anthropics API** (`api.anthropic.com`, lämnar datorn)

- Steg 1 (sökning): den markerade texten och svarsspråket, tillsammans med fasta instruktioner. Modellen gör webbsökningar; sökfrågorna formuleras av modellen utifrån texten och går via Anthropics sökverktyg.
- Steg 2 (bedömning): de påståenden som hittades i texten och utdrag ur de källsidor som proxyn hämtat.
- Din API-nyckel eller inloggning, som autentisering. Den skickas bara hit.

Hur Anthropic behandlar uppgifterna styrs av ditt avtal med dem.

**3. Proxyn → källsidorna** (lämnar datorn)

Proxyn hämtar de sidor som sökningen pekat ut, med vanliga `GET`-anrop. Webbplatsen ser då din IP-adress och en tydlig `User-Agent` som säger att det är Faktakoll. Vilka sidor som hämtas kan i sig antyda vad den granskade texten handlar om. Inga kakor, ingen inloggning, ingen referrer, och **ingenting av den markerade texten** skickas till källsidorna. Sidor som kräver inloggning hämtas inte.

### Proxyns loggar

Proxyn skriver en rad per anrop till terminalen. Raden innehåller bara tekniska uppgifter: tidpunkt, väg, statuskod, tidsåtgång, **textens längd** och rena antal (påståenden, öppnade och misslyckade sidor, strukna källhänvisningar). Aldrig själva texten, påståendena, källadresserna eller sidinnehållet.

## Funktionen för bilders ursprung

Den experimentella delen ”Ursprung och AI-indikationer” läser metadata ur en bildfil som du själv väljer. Filen läses lokalt i webbläsaren, visas inte, sparas inte och skickas ingenstans.

## Kopiera och rapportera fel

”Kopiera faktaruta” och ”Rapportera fel” lägger text i urklipp först när du klickar. Felrapporten visas i sin helhet innan du kopierar den, och ingenting skickas automatiskt – du väljer själv om och var du klistrar in den.

## Rensa

- **Rensa** i panelen tar bort resultatet.
- **Återställ** på inställningssidan återställer inställningarna.
- Avinstallerar du tillägget tar webbläsaren bort allt det lagrat.
