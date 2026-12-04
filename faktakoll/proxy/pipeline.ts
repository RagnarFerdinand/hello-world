/**
 * Proxyns granskningsflöde:
 *
 *   1. Språkmodellen hittar uttalanden och föreslår källadresser via webbsökning.
 *   2. Proxyn öppnar själv varje sida (aldrig modellen) och läser ut text,
 *      titel, utgivare och datum ur sidan.
 *   3. Språkmodellen bedömer påståendena enbart utifrån de öppnade sidorna.
 *   4. Proxyn kontrollerar bedömningen deterministiskt: varje hänvisning måste
 *      peka på en sida som proxyn öppnat, och utdraget måste stå ordagrant där.
 *      Adresser, titlar, utgivare och datum kommer alltid från proxyns egen
 *      hämtning – modellen kan inte hitta på dem.
 *
 * Tillägget validerar sedan svaret mot sitt schema och tillämpar evidensreglerna.
 */
import { SCHEMA_VERSION } from '../src/core/limits';
import { ProviderResponseSchema, validate } from '../src/core/schema';
import { capLength, cleanInline, cleanText } from '../src/core/text';
import type {
  FactCheckRequest,
  Language,
  ProviderClaim,
  ProviderResponse,
  ProviderSource,
  Stance,
  StatementKind,
} from '../src/core/types';
import { parseHttpUrl } from '../src/core/url';
import type { FailedPage, FetchedPage, OpenedPage, PageFetcher } from './fetcher';
import { quoteAppearsIn, selectRelevant } from './html';
import { BackendError, type AssessmentInput, type LlmBackend } from './llm/backend';
import { AssessmentSchema, DiscoverySchema, type Assessment } from './llm/schemas';
import { containsSelection, hasNumbersMissingFrom, isDismissedOnPage, isReportedSpeech } from './evidence';
import { confirmRole, confirmTier, isAuthorityDomain, isUgcPlatform } from './sources';
import { fillText, KIND_EXPLANATION, KIND_REASON, NO_EVIDENCE, NOTES } from './strings';

export interface PipelineConfig {
  maxClaims: number;
  maxPagesPerClaim: number;
  maxPagesTotal: number;
  /** Högsta antal tecken av en sida som ges till bedömningssteget. */
  excerptChars: number;
  authorityDomains: readonly string[];
  sourceUrlPolicy: 'search-results' | 'any-public';
}

export interface PipelineDeps {
  backend: LlmBackend;
  fetcher: PageFetcher;
  config: PipelineConfig;
  now: () => Date;
}

/** Sammanfattning för loggen. Innehåller aldrig text, bara antal. */
export interface PipelineStats {
  claims: number;
  factual: number;
  pagesOpened: number;
  pagesFailed: number;
  citationsDropped: number;
  urlsDropped: number;
}

const FETCH_CONCURRENCY = 4;

function normalizeUrl(raw: string): string | null {
  const parsed = parseHttpUrl(raw);
  if (!parsed) return null;
  const url = new URL(parsed.href);
  url.hash = '';
  return url.href;
}

function throwIfAborted(signal: AbortSignal): void {
  if (signal.aborted) throw new BackendError('ABORTED');
}

async function fetchAll(
  urls: string[],
  fetcher: PageFetcher,
  signal: AbortSignal,
): Promise<Map<string, FetchedPage>> {
  const results = new Map<string, FetchedPage>();
  let next = 0;
  const worker = async (): Promise<void> => {
    for (;;) {
      const index = next;
      next += 1;
      const url = urls[index];
      if (url === undefined) return;
      throwIfAborted(signal);
      results.set(url, await fetcher.fetch(url, { signal }));
    }
  };
  try {
    await Promise.all(Array.from({ length: Math.min(FETCH_CONCURRENCY, urls.length) }, worker));
  } catch (error) {
    if (signal.aborted) throw new BackendError('ABORTED');
    throw error instanceof BackendError ? error : new BackendError('UPSTREAM_ERROR');
  }
  return results;
}

function nonFactual(
  claim: string,
  kind: Exclude<StatementKind, 'SAKPASTAENDE'>,
  language: Language,
): ProviderClaim {
  return {
    claim,
    kind,
    verdict: 'INTE_KONTROLLERBART',
    explanation: KIND_EXPLANATION[kind][language],
    supporting: [],
    contradicting: [],
    uncertainties: [],
    sources: [],
    confidence: 'MEDEL',
    confidenceReason: KIND_REASON[language],
    details: null,
  };
}

function unavailableSource(page: FailedPage): ProviderSource {
  return {
    // Sidan har inte lästs, så ingen titel anges – bara var den finns.
    title: page.hostname,
    publisher: page.hostname,
    publishedAt: null,
    updatedAt: null,
    url: page.url,
    retrievedAt: page.retrievedAt,
    tier: 'OVRIGT',
    role: 'OBEROENDE_VERIFIERING',
    accessStatus: 'EJ_TILLGANGLIG',
    stance: 'NYANSERAR',
    userGenerated: isUgcPlatform(page.hostname),
    quote: null,
  };
}

function insufficient(
  claim: string,
  language: Language,
  uncertainty: string,
  failed: FailedPage[],
  details: string | null,
): ProviderClaim {
  return {
    claim,
    kind: 'SAKPASTAENDE',
    verdict: 'OTILLRACKLIGT_UNDERLAG',
    explanation: NO_EVIDENCE.explanation[language],
    supporting: [],
    contradicting: [],
    uncertainties: [uncertainty],
    sources: failed.map(unavailableSource),
    confidence: 'LAG',
    confidenceReason: NO_EVIDENCE.reason[language],
    details,
  };
}

interface Prepared {
  id: string;
  claim: string;
  kind: StatementKind;
  opened: Array<{ ref: string; page: OpenedPage }>;
  failed: FailedPage[];
  hadCandidates: boolean;
}

export async function runProxyFactCheck(
  request: FactCheckRequest,
  deps: PipelineDeps,
  signal: AbortSignal,
): Promise<{ response: ProviderResponse; stats: PipelineStats }> {
  const { backend, fetcher, config, now } = deps;
  const language = request.language;
  const notes: string[] = [];

  // --- Steg 1: uttalanden och kandidatkällor ---------------------------------
  throwIfAborted(signal);
  const discovery = await backend.discover({ text: request.text, language }, { signal });
  const parsed = validate(DiscoverySchema, discovery.candidates);
  if (!parsed) throw new BackendError('UPSTREAM_INVALID');

  const allClaims = parsed.claims
    .map((item) => ({ ...item, claim: capLength(cleanInline(item.claim), 600) }))
    .filter((item) => item.claim !== '');
  const claims = allClaims.slice(0, config.maxClaims);
  if (allClaims.length > claims.length) {
    notes.push(fillText(NOTES.claimsTrimmed[language], { n: claims.length }));
  }

  const fromSearch = new Set<string>();
  for (const raw of discovery.searchResultUrls) {
    const url = normalizeUrl(raw);
    if (url) fromSearch.add(url);
  }

  let urlsDropped = 0;
  let budget = config.maxPagesTotal;
  const wanted: string[][] = claims.map((item) => {
    if (item.kind !== 'SAKPASTAENDE') return [];
    const urls: string[] = [];
    for (const raw of item.urls) {
      const url = normalizeUrl(raw);
      // Bara adresser som sökningen själv returnerade får hämtas. Det hindrar
      // att text i markeringen kan styra vilka adresser proxyn besöker.
      if (!url || (config.sourceUrlPolicy === 'search-results' && !fromSearch.has(url))) {
        urlsDropped += 1;
        continue;
      }
      if (urls.includes(url)) continue;
      if (urls.length >= config.maxPagesPerClaim || budget <= 0) break;
      urls.push(url);
      budget -= 1;
    }
    return urls;
  });

  // --- Steg 2: proxyn öppnar sidorna själv -----------------------------------
  const unique = [...new Set(wanted.flat())];
  const fetched = await fetchAll(unique, fetcher, signal);

  const prepared: Prepared[] = claims.map((item, index) => {
    const id = `c${index + 1}`;
    const opened: Prepared['opened'] = [];
    const failed: FailedPage[] = [];
    const seenFinal = new Set<string>();
    for (const url of wanted[index] ?? []) {
      const page = fetched.get(url);
      if (!page) continue;
      if (!page.ok) {
        // Adresser som stoppats av säkerhetsskäl visas inte som länkar.
        if (page.reason !== 'BLOCKED') failed.push(page);
        continue;
      }
      if (seenFinal.has(page.url)) continue;
      seenFinal.add(page.url);
      opened.push({ ref: `${id}-s${opened.length + 1}`, page });
    }
    return {
      id,
      claim: item.claim,
      kind: item.kind,
      opened,
      failed,
      hadCandidates: (wanted[index] ?? []).length > 0,
    };
  });

  // --- Steg 3: bedömning utifrån de öppnade sidorna --------------------------
  const assessable = prepared.filter((item) => item.kind === 'SAKPASTAENDE' && item.opened.length > 0);
  let assessments: Assessment['assessments'] = [];
  if (assessable.length > 0) {
    throwIfAborted(signal);
    const input: AssessmentInput = {
      language,
      today: now().toISOString().slice(0, 10),
      claims: assessable.map((item) => ({
        id: item.id,
        claim: item.claim,
        pages: item.opened.map(({ ref, page }) => ({
          ref,
          url: page.url,
          hostname: page.hostname,
          title: page.title,
          siteName: page.siteName,
          publishedAt: page.publishedAt,
          excerpt: selectRelevant(page.text, item.claim, config.excerptChars),
        })),
      })),
    };
    const raw = await backend.assess(input, { signal });
    const validated = validate(AssessmentSchema, raw);
    if (!validated) throw new BackendError('UPSTREAM_INVALID');
    assessments = validated.assessments;
  }

  // --- Steg 4: deterministisk kontroll och sammanställning -------------------
  let citationsDropped = 0;
  const pagesOpened = [...fetched.values()].filter((page) => page.ok).length;
  const pagesFailed = fetched.size - pagesOpened;

  const result: ProviderClaim[] = prepared.map((item) => {
    if (item.kind !== 'SAKPASTAENDE') return nonFactual(item.claim, item.kind, language);

    const method = fillText(NOTES.method[language], {
      opened: item.opened.length,
      failed: item.failed.length,
    });
    if (item.opened.length === 0) {
      const why = item.hadCandidates ? NO_EVIDENCE.noneOpened[language] : NO_EVIDENCE.noCandidates[language];
      return insufficient(item.claim, language, why, item.failed, item.hadCandidates ? method : null);
    }
    const assessment = assessments.find((entry) => entry.id === item.id);
    if (!assessment)
      return insufficient(item.claim, language, NO_EVIDENCE.noAssessment[language], item.failed, method);

    const byRef = new Map(item.opened.map((entry) => [entry.ref, entry.page]));
    const used = new Set<string>();
    const sources: ProviderSource[] = [];
    const caveats = new Set<keyof typeof NOTES>();
    let dropped = 0;
    for (const cited of assessment.sources) {
      const page = byRef.get(cited.ref);
      // Hänvisningen måste gälla en sida som proxyn öppnat för just det här
      // påståendet, och utdraget måste stå ordagrant på sidan.
      if (!page || used.has(cited.ref) || !quoteAppearsIn(cited.quote, page.text)) {
        if (!page || !used.has(cited.ref)) dropped += 1;
        continue;
      }
      used.add(cited.ref);

      // Att utdraget står på sidan betyder inte att sidan stöder påståendet.
      // De här kontrollerna kan bara göra en källa svagare, aldrig starkare.
      let stance: Stance = cited.stance;
      let role = confirmRole(cited.role, page.hostname);
      if (stance !== 'NYANSERAR' && isReportedSpeech(cited.quote, page.text, item.claim)) {
        stance = 'NYANSERAR';
        caveats.add('reportedSpeech');
      }
      if (stance === 'STODER' && isDismissedOnPage(cited.quote, page.text, item.claim)) {
        stance = 'NYANSERAR';
        caveats.add('dismissed');
      }
      if (stance === 'STODER' && hasNumbersMissingFrom(item.claim, page.text)) {
        stance = 'NYANSERAR';
        caveats.add('numbersMissing');
      }
      if (
        !isAuthorityDomain(page.hostname, config.authorityDomains) &&
        containsSelection(request.text, page.text)
      ) {
        role = 'PARTSKALLA';
        caveats.add('sameText');
      }

      sources.push({
        title: page.title,
        publisher: page.siteName,
        publishedAt: page.publishedAt,
        updatedAt: page.updatedAt,
        url: page.url,
        retrievedAt: page.retrievedAt,
        tier: confirmTier(cited.tier, page.hostname, config.authorityDomains),
        role,
        accessStatus: 'OPPNAD',
        stance,
        userGenerated: cited.userGenerated || isUgcPlatform(page.hostname),
        quote: capLength(cleanInline(cited.quote), 400),
      });
    }
    citationsDropped += dropped;

    if (sources.length === 0) {
      // Utan en enda kontrollerad hänvisning visas inte modellens resonemang.
      const why = dropped > 0 ? NO_EVIDENCE.noneVerified[language] : NO_EVIDENCE.noCandidates[language];
      return insufficient(item.claim, language, why, item.failed, method);
    }

    const tidy = (entries: string[]): string[] =>
      entries.map((entry) => capLength(cleanInline(entry), 300)).filter((entry) => entry !== '');
    const uncertainties = tidy(assessment.uncertainties);
    for (const caveat of caveats) uncertainties.unshift(NOTES[caveat][language]);
    if (dropped > 0) uncertainties.unshift(fillText(NOTES.citationsDropped[language], { n: dropped }));

    return {
      claim: item.claim,
      kind: 'SAKPASTAENDE',
      verdict: assessment.verdict,
      // En förklaring som blir tom efter rensning får inte fälla hela svaret.
      explanation: capLength(cleanText(assessment.explanation), 2000) || NOTES.noExplanation[language],
      supporting: tidy(assessment.supporting),
      contradicting: tidy(assessment.contradicting),
      uncertainties: uncertainties.slice(0, 12),
      sources: [...sources, ...item.failed.map(unavailableSource)],
      confidence: assessment.confidence,
      confidenceReason:
        capLength(cleanInline(assessment.confidenceReason), 600) || NO_EVIDENCE.reason[language],
      details: method,
    };
  });

  if (citationsDropped > 0) notes.push(fillText(NOTES.citationsDropped[language], { n: citationsDropped }));
  if (urlsDropped > 0) notes.push(fillText(NOTES.urlsDropped[language], { n: urlsDropped }));

  const response: ProviderResponse = {
    schemaVersion: SCHEMA_VERSION,
    provider: { id: `proxy-${backend.id}`, name: 'Lokal proxy', synthetic: false },
    claims: result,
    notes,
  };
  // Samma schema som tillägget använder: ett svar som tillägget ändå skulle
  // underkänna stoppas här och redovisas som ett fel i tjänsten.
  if (!validate(ProviderResponseSchema, response)) throw new BackendError('UPSTREAM_INVALID');

  return {
    response,
    stats: {
      claims: result.length,
      factual: prepared.filter((item) => item.kind === 'SAKPASTAENDE').length,
      pagesOpened,
      pagesFailed,
      citationsDropped,
      urlsDropped,
    },
  };
}
