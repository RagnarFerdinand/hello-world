import type { OriginVerdict } from '../origin/types';
import type {
  Confidence,
  FactCheckErrorCode,
  SourceRole,
  SourceTier,
  Stance,
  StatementKind,
  SystemNote,
  Verdict,
} from '../core/types';

export interface Messages {
  appName: string;
  menuTitle: string;
  modeDemo: string;
  modeDemoExplain: string;
  modeProxy: string;
  machineNotice: string;
  machineBadge: string;
  idleTitle: string;
  idleBody: string;
  idlePrivacy: string;
  running: string;
  cancel: string;
  cancelled: string;
  clear: string;
  cleared: string;
  settings: string;
  consentTitle: string;
  consentBody: string;
  consentWhat: string;
  consentLang: string;
  consentNot: string;
  consentPreview: string;
  consentSend: string;
  inputTruncated: string;
  summaryOne: string;
  summaryMany: string;
  claimHeading: string;
  labelClaim: string;
  labelVerdict: string;
  labelKind: string;
  labelExplanation: string;
  labelFor: string;
  labelAgainst: string;
  labelUncertain: string;
  labelSources: string;
  labelConfidence: string;
  labelDetails: string;
  labelAutoChecks: string;
  noneListed: string;
  noSources: string;
  showMore: string;
  showLess: string;
  copy: string;
  copied: string;
  copyFailed: string;
  report: string;
  disclaimer: string;
  checkedAt: string;
  published: string;
  updated: string;
  noDate: string;
  retrieved: string;
  unavailable: string;
  opensNewTab: string;
  notCarrying: string;
  quote: string;
  userGenerated: string;
  adjusted: string;
  rejectedExplanation: string;
  adjustedExplanation: string;
  seeSources: string;
  stanceCaveat: string;
  publisherFromPage: string;
  retry: string;
  noReason: string;
  syntheticTag: string;
  clipboardHeader: string;
  producedBy: string;
  noteInjection: string;
  noteClaimsTrimmed: string;
  noteNoClaims: string;
  noteProvider: string;
  errorTitle: string;
  reportTitle: string;
  reportIntro: string;
  reportCommentLabel: string;
  reportPreviewLabel: string;
  reportCopy: string;
  reportCopied: string;
  reportHeader: string;
  reportComment: string;
  reportNoComment: string;
  close: string;
  originTitle: string;
  originExperimental: string;
  originIntro: string;
  originPick: string;
  originPickHelp: string;
  originFile: string;
  originResult: string;
  originSignals: string;
  originNoSignals: string;
  originCaveatsTitle: string;
  originCaveats: string[];
  originTextNote: string;
  originUnsupported: string;
  originTooLarge: string;
  originSeparate: string;
  originSignal: Record<string, string>;
  originVerdict: Record<OriginVerdict, string>;
  originVerdictHelp: Record<OriginVerdict, string>;
  verdict: Record<Verdict, string>;
  verdictHelp: Record<Verdict, string>;
  kind: Record<StatementKind, string>;
  confidence: Record<Confidence, string>;
  tier: Record<SourceTier, string>;
  role: Record<SourceRole, string>;
  stance: Record<Stance, string>;
  systemNote: Record<SystemNote, string>;
  error: Record<FactCheckErrorCode, string>;
  optTitle: string;
  optMode: string;
  optModeMock: string;
  optModeMockHelp: string;
  optModeProxy: string;
  optModeProxyHelp: string;
  optProxyUrl: string;
  optProxyUrlHelp: string;
  optProxyUrlInvalid: string;
  optConfirm: string;
  optConfirmHelp: string;
  optTimeout: string;
  optTimeoutInvalid: string;
  optDisplay: string;
  optDisplayPanel: string;
  optDisplayWindow: string;
  optLanguage: string;
  optSave: string;
  optSaved: string;
  optReset: string;
  optResetDone: string;
  optTest: string;
  optTestOk: string;
  optTestFail: string;
  optTestForbidden: string;
  optSaveFailed: string;
  optExtensionId: string;
  optExtensionIdHelp: string;
  optPrivacyTitle: string;
  optPrivacy: string[];
}

export const sv: Messages = {
  appName: 'Faktakoll',
  menuTitle: 'Faktagranska markerad text',
  modeDemo: 'Demoläge – syntetiska testdata',
  modeDemoExplain:
    'Demoläget använder påhittade exempeldata om den fiktiva orten Exempelköping. Inga riktiga källor har kontrollerats och ingenting lämnar din dator.',
  modeProxy: 'AI-granskning via lokal proxy',
  machineNotice: 'Maskinellt framtagen bedömning – kan innehålla fel. Kontrollera källorna själv.',
  machineBadge: 'Maskinell bedömning – inte ett facit.',
  idleTitle: 'Markera text och högerklicka',
  idleBody:
    'Markera text på en webbsida, högerklicka och välj ”Faktagranska markerad text”. Resultatet visas här.',
  idlePrivacy:
    'Tillägget kan inte läsa eller ändra webbsidor. Det får bara den text du själv markerar, och först när du väljer kommandot.',
  running: 'Granskar markerad text …',
  cancel: 'Avbryt',
  cancelled: 'Granskningen avbröts.',
  clear: 'Rensa',
  cleared: 'Resultatet har rensats.',
  settings: 'Inställningar',
  consentTitle: 'Skicka markerad text för granskning?',
  consentBody:
    'Följande skickas till din lokala proxy på {url} och därifrån vidare till den externa AI-tjänst som proxyn är inställd på. Texten lämnar alltså din dator:',
  consentWhat: 'hela den markerade texten nedan ({count} tecken)',
  consentLang: 'vilket språk svaret ska ha',
  consentNot:
    'Inget om webbsidan skickas – inte adressen, inte resten av sidan, inga kakor. Utöver texten och språket skickas bara tekniska fält (formatversion och ett slumpat id).',
  consentPreview: 'Text som skickas (hela texten)',
  consentSend: 'Skicka och granska',
  inputTruncated: 'Markeringen är {original} tecken. Endast de första {analyzed} tecknen har granskats.',
  summaryOne: '1 uttalande · kontrollen genomfördes {time}',
  summaryMany: '{count} uttalanden · kontrollen genomfördes {time}',
  claimHeading: 'Uttalande {n} av {total}',
  labelClaim: 'Påstående',
  labelVerdict: 'Bedömning',
  labelKind: 'Typ av uttalande',
  labelExplanation: 'Vad källorna visar (maskinell sammanfattning)',
  labelFor: 'Vad som talar för',
  labelAgainst: 'Vad som talar emot eller nyanserar',
  labelUncertain: 'Osäkerheter',
  labelSources: 'Källor',
  labelConfidence: 'Säkerhet i bedömningen',
  labelDetails: 'Mer om bedömningen',
  labelAutoChecks: 'Automatiska kontroller',
  noneListed: 'Inget angivet.',
  noSources: 'Inga källor.',
  showMore: 'Visa mer',
  showLess: 'Visa mindre',
  copy: 'Kopiera faktaruta',
  copied: 'Faktarutan har kopierats.',
  copyFailed: 'Kunde inte kopiera. Markera texten och kopiera manuellt.',
  report: 'Rapportera fel',
  disclaimer:
    'Resultatet är maskinellt framtaget och kan innehålla fel. Det är inte ett facit. Kontrollera alltid källorna själv innan du drar slutsatser eller sprider uppgiften vidare.',
  checkedAt: 'Kontrollen genomfördes {time}',
  published: 'Publicerad {date}',
  updated: 'uppdaterad {date}',
  noDate: 'Publiceringsdatum saknas',
  retrieved: 'Hämtad {time}',
  unavailable: 'Kunde inte öppnas – ingår inte i bedömningen',
  opensNewTab: '(öppnas i ny flik)',
  notCarrying: 'Räknas inte som bärande underlag',
  quote: 'Utdrag',
  userGenerated: 'Användargenererat innehåll',
  adjusted: 'Bedömningen har justerats automatiskt från ”{from}” eftersom underlaget inte motiverade den.',
  rejectedExplanation:
    'Det maskinella svaret innehöll omdömen om en person eller personens motiv och har därför underkänts. Faktakoll bedömer påståenden, inte personer.',
  adjustedExplanation:
    'Det maskinella svarets förklaring visas inte, eftersom den inte stämde med de automatiska kontrollerna. Se kontrollerna och källorna nedan.',
  seeSources: 'Minst en öppnad källa motsäger eller nyanserar påståendet – se källistan.',
  stanceCaveat: 'maskinell tolkning av utdraget',
  publisherFromPage: 'Utgivarnamnet kommer från sidan själv',
  retry: 'Försök igen',
  noReason: 'Ingen motivering visas. Se de automatiska kontrollerna under ”Visa mer”.',
  syntheticTag: 'DEMOLÄGE: syntetiska testdata, inga riktiga källor har kontrollerats.',
  clipboardHeader: 'FAKTARUTA – maskinellt framtagen, kontrollera källorna själv',
  producedBy: 'Framtagen med Faktakoll {version}',
  noteInjection:
    'Texten innehåller formuleringar som liknar instruktioner till ett AI-system. De har behandlats som text och inte följts.',
  noteClaimsTrimmed: 'Texten innehöll {total} uttalanden. Endast de första {shown} visas.',
  noteNoClaims: 'Inga uttalanden att granska hittades i texten.',
  noteProvider: 'Meddelande från tjänsten: {text}',
  errorTitle: 'Granskningen kunde inte genomföras',
  reportTitle: 'Rapportera fel i bedömningen',
  reportIntro:
    'Ingenting skickas automatiskt. Beskriv felet, kopiera rapporten och lämna den där du vill – till exempel som ett ärende i projektets ärendehantering.',
  reportCommentLabel: 'Vad är fel?',
  reportPreviewLabel: 'Rapport som kopieras',
  reportCopy: 'Kopiera rapport',
  reportCopied: 'Rapporten har kopierats.',
  reportHeader: 'FELRAPPORT – Faktakoll {version}',
  reportComment: 'Användarens beskrivning',
  reportNoComment: '(ingen beskrivning)',
  close: 'Stäng',
  originTitle: 'Ursprung och AI-indikationer',
  originExperimental: 'Experimentell',
  originIntro:
    'Kontrollera vilken ursprungsinformation som finns inbäddad i en bildfil. Filen läses lokalt i webbläsaren och skickas inte någonstans.',
  originPick: 'Välj bildfil (JPEG, PNG eller WebP)',
  originPickHelp: 'Spara bilden från sidan och välj filen här.',
  originFile: 'Analyserad fil: {name}',
  originResult: 'Resultat',
  originSignals: 'Det här hittades i filen',
  originNoSignals: 'Ingen ursprungsinformation eller annan relevant metadata hittades i filen.',
  originCaveatsTitle: 'Viktigt att veta',
  originCaveats: [
    'Att metadata saknas bevisar inte att materialet är äkta.',
    'Metadata kan försvinna när en bild kopieras, skärmdumpas eller bearbetas.',
    'AI-detektorer kan ge både falska positiva och falska negativa resultat.',
    'AI-genererat innehåll kan vara sant.',
    'Mänskligt skapat innehåll kan vara falskt.',
  ],
  originTextNote:
    'För text finns ingen tillförlitlig metod i den här versionen. Resultatet för text är därför alltid:',
  originUnsupported: 'Filtypen stöds inte. Välj en JPEG-, PNG- eller WebP-fil.',
  originTooLarge: 'Filen är för stor (högst {max} MB).',
  originSeparate: 'Den här funktionen är fristående och påverkar aldrig faktabedömningen ovan.',
  originSignal: {
    C2PA_PRESENT:
      'Content Credentials (C2PA) finns inbäddade i filen. Signaturen har inte verifierats kryptografiskt i den här versionen – kontrollera filen med ett verifieringsverktyg för Content Credentials.',
    C2PA_VERIFIED: 'Content Credentials (C2PA) finns och signaturen har verifierats av {issuer}.',
    C2PA_INVALID: 'Content Credentials (C2PA) finns men verifieringen misslyckades.',
    DECLARED_AI_GENERATED:
      'Metadata anger att bilden är framställd med generativ AI ({where}). Uppgiften är inte verifierad.',
    DECLARED_AI_EDITED:
      'Metadata anger att bilden har bearbetats med generativ AI ({where}). Uppgiften är inte verifierad.',
    DECLARED_CAMERA:
      'Metadata anger att bilden är tagen med kamera ({where}). Uppgiften är inte verifierad och kan vara ändrad.',
    GENERATION_PARAMETERS:
      'Filen innehåller inbäddade genereringsparametrar av den typ som AI-bildverktyg skriver ({where}).',
    EXIF_PRESENT: 'EXIF-metadata finns ({where}). Den kan vara ändrad i efterhand.',
    XMP_PRESENT: 'XMP-metadata finns, utan uppgift om digital källtyp.',
    DETECTOR: 'En detektor ({where}) gav utslag. En enskild detektor räcker inte för en bedömning.',
    CREATOR_STATEMENT: 'Skaparen eller plattformen anger: {where}.',
  },
  originVerdict: {
    VERIFIERAD_URSPRUNGSINFORMATION: 'VERIFIERAD URSPRUNGSINFORMATION FINNS',
    INDIKATIONER_AI_BEARBETNING: 'INDIKATIONER PÅ AI-BEARBETNING',
    MOJLIGEN_AI_GENERERAT: 'MÖJLIGEN AI-GENERERAT',
    INGEN_TILLFORLITLIG_BEDOMNING: 'INGEN TILLFÖRLITLIG BEDÖMNING KAN GÖRAS',
  },
  originVerdictHelp: {
    VERIFIERAD_URSPRUNGSINFORMATION:
      'Filen har kryptografiskt verifierad ursprungsinformation. Den visar vem som signerat uppgifterna – inte att innehållet är sant.',
    INDIKATIONER_AI_BEARBETNING:
      'Det finns uppgifter som tyder på att materialet har bearbetats med AI. Det är en indikation, inte ett bevis.',
    MOJLIGEN_AI_GENERERAT:
      'Det finns uppgifter som tyder på att materialet kan vara framställt med AI. Det är en indikation, inte ett bevis.',
    INGEN_TILLFORLITLIG_BEDOMNING:
      'Underlaget räcker inte för att säga något tillförlitligt om hur materialet har skapats.',
  },
  verdict: {
    BELAGT: 'BELAGT',
    DELVIS_BELAGT: 'DELVIS BELAGT',
    MISSVISANDE_UTAN_SAMMANHANG: 'MISSVISANDE UTAN SAMMANHANG',
    MOTSAGS_AV_KALLOR: 'Motsägs av tillgängliga källor',
    OBESTYRKT: 'OBESTYRKT',
    OTILLRACKLIGT_UNDERLAG: 'OTILLRÄCKLIGT UNDERLAG',
    INTE_KONTROLLERBART: 'INTE ETT KONTROLLERBART SAKPÅSTÅENDE',
  },
  verdictHelp: {
    BELAGT:
      'Minst två av varandra oberoende källor, eller en myndighets- eller statistikkälla, stöder påståendet och ingen bärande källa motsäger det.',
    DELVIS_BELAGT: 'Delar av påståendet har stöd i källorna, andra delar saknar stöd eller motsägs.',
    MISSVISANDE_UTAN_SAMMANHANG:
      'Uppgiften kan vara korrekt i sak men ger en skev bild utan sammanhang som källorna tillför.',
    MOTSAGS_AV_KALLOR: 'De öppnade källorna anger något annat än det som påstås.',
    OBESTYRKT:
      'Påståendet har inte kunnat bekräftas av oberoende, bärande källor, eller så är källorna oense.',
    OTILLRACKLIGT_UNDERLAG: 'Otillräckligt underlag för bedömning. Faktakoll avstår hellre än gissar.',
    INTE_KONTROLLERBART:
      'Uttalandet är en åsikt, värdering, förutsägelse eller retorik och kan inte prövas mot källor.',
  },
  kind: {
    SAKPASTAENDE: 'Sakpåstående',
    ASIKT: 'Åsikt',
    VARDERING: 'Värdering',
    FORUTSAGELSE: 'Förutsägelse',
    RETORIK: 'Retorik',
  },
  confidence: { HOG: 'Hög', MEDEL: 'Medel', LAG: 'Låg' },
  tier: {
    LAG_MYNDIGHET_DOMSTOL: 'Lag, myndighet eller domstol',
    OFFICIELL_STATISTIK: 'Officiell statistik',
    VETENSKAP: 'Vetenskaplig studie eller översikt',
    PRIMARDOKUMENT: 'Primärdokument från berörd organisation',
    FAKTAGRANSKARE: 'Oberoende faktagranskare',
    JOURNALISTIK: 'Journalistik',
    OVRIGT: 'Övrig källa',
  },
  role: {
    PRIMARKALLA: 'Primärkälla',
    OBEROENDE_VERIFIERING: 'Oberoende verifiering',
    PARTSKALLA: 'Partskälla (egen uppgift)',
  },
  stance: {
    STODER: 'Stöder påståendet',
    MOTSAGER: 'Motsäger påståendet',
    NYANSERAR: 'Nyanserar',
  },
  systemNote: {
    KIND_NOT_CHECKABLE: 'Uttalandet är inte ett sakpåstående och har därför inte fått någon sakbedömning.',
    NO_USABLE_SOURCES: 'Ingen källa som kunde öppnas och läsas stöder bedömningen.',
    NO_INDEPENDENT_SUPPORT:
      'Stödet kommer bara från källor som inte får bära en slutsats ensamma (partskälla eller användargenererat innehåll).',
    SOURCES_CONFLICT: 'Trovärdiga källor är oense. Båda sidor redovisas bland källorna.',
    NOT_CORROBORATED:
      'Bedömningen saknar oberoende bekräftelse. Det krävs en myndighets- eller statistikkälla, eller minst två av varandra oberoende källor som säger samma sak.',
    NO_CONTEXT_SOURCE:
      'Ingen bärande källa visar det sammanhang som etiketten ”missvisande utan sammanhang” förutsätter.',
    SINGLE_SOURCE: 'Bedömningen vilar på färre än två av varandra oberoende källor.',
    STALE_SOURCES:
      'De bärande källorna är äldre än den tid påståendet gäller och kan därför vara inaktuella.',
    NO_CONFIRMED_TIER:
      'Ingen bärande källa är en myndighet, officiell statistik eller etablerad faktagranskare enligt den fasta listan. Säkerheten kan därför inte vara hög.',
    CLAIM_REPHRASED:
      'Påståendet står inte ordagrant i den markerade texten utan är omformulerat maskinellt. Jämför med originaltexten.',
    CLAIM_NOT_IN_SELECTION:
      'Påståendet kunde inte återfinnas i den markerade texten och har därför inte bedömts.',
    WORDING_REMOVED:
      'Delar av det maskinella svaret har tagits bort eftersom de uttryckte tvärsäkerhet eller en påhittad sifferuppgift om säkerheten.',
    UNDATED_SOURCES:
      'De bärande källorna saknar publiceringsdatum, så tidsmässig relevans kan inte kontrolleras.',
    SOURCE_UNDATED: 'Minst en källa saknar publiceringsdatum.',
    SOURCE_UNAVAILABLE: 'Minst en källa kunde inte öppnas och ingår därför inte i bedömningen.',
    UGC_NOT_COUNTED:
      'Bloggar, sociala medier och annat användargenererat innehåll räknas inte som bärande underlag.',
    PARTY_SOURCE_LIMITED:
      'En parts egen webbplats kan visa vad parten har sagt eller beslutat, men inte ensam bevisa att partens beskrivning stämmer.',
    INVALID_SOURCE_REMOVED: 'Minst en källa hade ogiltig länk eller tidsuppgift och har tagits bort.',
    SOURCES_TRIMMED:
      'Källistan har kortats. Bedömningen bygger bara på de källor som visas; källor av varje hållning har behållits.',
    EXPLANATION_TRIMMED: 'Förklaringen har kortats. Hela texten finns nedan.',
    PERSONAL_JUDGEMENT_REJECTED: 'Svaret innehöll omdömen om person eller motiv och har underkänts.',
    CONFIDENCE_LOWERED: 'Säkerhetsgraden har sänkts automatiskt eftersom underlaget är begränsat.',
    VERDICT_ADJUSTED: 'Bedömningen har justerats automatiskt till en försiktigare etikett.',
  },
  error: {
    EMPTY_INPUT:
      'Ingen text att granska. Markera text på sidan, högerklicka och välj ”Faktagranska markerad text”.',
    ABORTED: 'Granskningen avbröts.',
    TIMEOUT: 'Tjänsten svarade inte i tid. Försök igen eller höj tidsgränsen i inställningarna.',
    NETWORK:
      'Det gick inte att nå den lokala proxyn. Kontrollera att den är startad och att adressen i inställningarna stämmer.',
    RATE_LIMITED: 'För många förfrågningar på kort tid. Vänta en stund och försök igen.',
    HTTP_ERROR: 'Proxyn svarade med ett fel (HTTP {status}). Se proxyns logg och försök igen.',
    INVALID_RESPONSE:
      'Svaret från tjänsten hade fel format och har därför inte visats. Ingen bedömning har gjorts.',
    TOO_LARGE:
      'Svaret från tjänsten var för stort och har därför inte visats. Markera ett kortare stycke och försök igen.',
    CONFIG: 'Proxyn är inte korrekt inställd. Kontrollera inställningarna och proxyns konfiguration.',
    FORBIDDEN:
      'Proxyn godkände inte tillägget. Kontrollera att tilläggets ursprung (visas i Inställningar) står i ALLOWED_ORIGINS i proxyns .env-fil och starta om proxyn.',
    UPSTREAM: 'AI-tjänsten bakom proxyn svarade med ett fel. Försök igen senare.',
    REFUSED: 'AI-tjänsten avböjde att behandla texten. Ingen bedömning har gjorts.',
    INTERNAL: 'Ett oväntat fel inträffade. Ingen bedömning har gjorts. Försök igen.',
  },
  optTitle: 'Inställningar för Faktakoll',
  optMode: 'Granskningsläge',
  optModeMock: 'Demoläge (standard)',
  optModeMockHelp:
    'Helt lokalt, utan nätverk och utan API-nyckel. Använder syntetiska testdata – inga riktiga källor kontrolleras.',
  optModeProxy: 'Lokal proxy',
  optModeProxyHelp:
    'Den markerade texten skickas till en proxy som du själv kör på din dator och därifrån vidare till den externa AI-tjänst som proxyn är inställd på. Proxyn håller API-nyckeln och söker och läser källor på nätet.',
  optProxyUrl: 'Proxyns adress',
  optProxyUrlHelp:
    'Endast http://127.0.0.1 eller http://localhost med port, till exempel http://127.0.0.1:8787.',
  optProxyUrlInvalid: 'Ogiltig adress. Ange http://127.0.0.1:PORT eller http://localhost:PORT.',
  optConfirm: 'Fråga alltid innan markerad text skickas',
  optConfirmHelp: 'Visar hela texten som skickas och vart, och kräver ett klick för varje granskning.',
  optTimeout: 'Tidsgräns i sekunder',
  optTimeoutInvalid: 'Ange ett heltal mellan {min} och {max}.',
  optDisplay: 'Visa resultatet i',
  optDisplayPanel: 'Sidopanel',
  optDisplayWindow: 'Eget fönster',
  optLanguage: 'Språk',
  optSave: 'Spara',
  optSaved: 'Inställningarna har sparats.',
  optReset: 'Återställ standard',
  optResetDone: 'Standardinställningarna har återställts.',
  optTest: 'Testa anslutning',
  optTestOk: 'Proxyn svarar ({backend}).',
  optTestFail: 'Ingen kontakt med proxyn på den angivna adressen. Kontrollera att proxyn är startad.',
  optTestForbidden:
    'Proxyn svarar men godkänner inte tillägget. Lägg till tilläggets ursprung i ALLOWED_ORIGINS och starta om proxyn.',
  optSaveFailed: 'Inställningarna kunde inte sparas.',
  optExtensionId: 'Tilläggets ursprung',
  optExtensionIdHelp: 'Ange detta värde som ALLOWED_ORIGINS i proxyns .env-fil.',
  optPrivacyTitle: 'Integritet i korthet',
  optPrivacy: [
    'Tillägget har ingen behörighet att läsa eller ändra webbsidor och kan inte publicera, kommentera eller gilla något.',
    'Det får bara den text du själv markerar, och först när du väljer kommandot i högerklicksmenyn.',
    'Markerad text sparas inte. Den hålls i minnet medan granskningen pågår och försvinner när panelen stängs eller rensas.',
    'I demoläge lämnar ingenting din dator. I proxyläge skickas den markerade texten och önskat svarsspråk till din lokala proxy, som skickar dem vidare till en extern AI-tjänst och hämtar källsidor på nätet. Texten lämnar alltså din dator.',
    'Endast dina inställningar sparas, lokalt i webbläsaren.',
  ],
};
