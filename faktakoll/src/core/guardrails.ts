/**
 * Deterministiska evidensregler.
 *
 * En språkmodells bedömning får aldrig stå för sig själv. Dessa regler körs på
 * varje svar – oavsett provider – och kan bara göra en bedömning försiktigare,
 * aldrig mer kategorisk. De känner inte till parti, person eller avsändare:
 * samma underlag ger alltid samma utfall.
 */
import { parseIso } from './dates';
import { LIMITS } from './limits';
import { findCategoricalWording, findPersonalJudgements } from './neutrality';
import { SOURCE_TIERS } from './schema';
import { capLength, cleanInline, cleanText, foldForMatching, truncateWords } from './text';
import type {
  CheckedClaim,
  CheckedSource,
  Confidence,
  ProviderClaim,
  ProviderSource,
  SourceTier,
  Stance,
  SystemNote,
  Verdict,
} from './types';
import { parseHttpUrl, registrableDomain } from './url';

const CONFIDENCE_ORDER: Confidence[] = ['LAG', 'MEDEL', 'HOG'];
const FUTURE_TOLERANCE_MS = 10 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

function minConfidence(a: Confidence, b: Confidence): Confidence {
  return CONFIDENCE_ORDER.indexOf(a) <= CONFIDENCE_ORDER.indexOf(b) ? a : b;
}

function isCarrying(source: Pick<ProviderSource, 'accessStatus' | 'userGenerated' | 'role'>): boolean {
  return source.accessStatus === 'OPPNAD' && !source.userGenerated && source.role !== 'PARTSKALLA';
}

/** Validerar, rensar, sorterar och begränsar källistan. */
export function normalizeSources(
  raw: ProviderSource[],
  now: Date,
): { sources: CheckedSource[]; notes: Set<SystemNote> } {
  const notes = new Set<SystemNote>();
  const seen = new Set<string>();
  const valid: CheckedSource[] = [];

  for (const source of raw) {
    const url = parseHttpUrl(source.url);
    const retrieved = parseIso(source.retrievedAt);
    const title = capLength(cleanInline(source.title), 200);
    const publisher = capLength(cleanInline(source.publisher), 120);
    if (
      !url ||
      !retrieved ||
      retrieved.getTime() > now.getTime() + FUTURE_TOLERANCE_MS ||
      title === '' ||
      publisher === ''
    ) {
      notes.add('INVALID_SOURCE_REMOVED');
      continue;
    }
    if (seen.has(url.href)) continue;
    seen.add(url.href);

    // Ett publiceringsdatum i framtiden är inte trovärdigt – behandla som okänt.
    const published = source.publishedAt ? parseIso(source.publishedAt) : null;
    const publishedAt =
      published && published.getTime() <= now.getTime() + DAY_MS ? source.publishedAt : null;
    const updated = source.updatedAt ? parseIso(source.updatedAt) : null;
    const updatedAt =
      updated && updated.getTime() <= now.getTime() + DAY_MS ? (source.updatedAt ?? null) : null;
    const quote = source.quote ? capLength(cleanInline(source.quote), 400) : '';

    valid.push({
      title,
      publisher,
      publishedAt,
      updatedAt,
      url: url.href,
      hostname: url.hostname,
      retrievedAt: source.retrievedAt,
      tier: source.tier,
      role: source.role,
      accessStatus: source.accessStatus,
      stance: source.stance,
      userGenerated: source.userGenerated,
      quote: quote === '' ? null : quote,
      carrying: isCarrying(source),
    });
  }

  // Upplysningar om källäget beräknas på hela listan, innan något kapas.
  if (valid.some((s) => s.accessStatus === 'EJ_TILLGANGLIG')) notes.add('SOURCE_UNAVAILABLE');
  if (valid.some((s) => s.accessStatus === 'OPPNAD' && s.publishedAt === null)) notes.add('SOURCE_UNDATED');
  if (valid.some((s) => s.userGenerated)) notes.add('UGC_NOT_COUNTED');
  if (valid.some((s) => s.role === 'PARTSKALLA')) notes.add('PARTY_SOURCE_LIMITED');

  // Bärande källor först, därefter enligt källprioritet. Stabil sortering.
  const rank = (s: CheckedSource): number => (s.carrying ? 0 : 100) + SOURCE_TIERS.indexOf(s.tier);
  const sorted = valid
    .map((source, index) => ({ source, index }))
    .sort((a, b) => rank(a.source) - rank(b.source) || a.index - b.index)
    .map((entry) => entry.source);

  if (sorted.length <= LIMITS.maxSourcesPerClaim) return { sources: sorted, notes };

  // Bedömningen bygger bara på de källor som visas, så kapningen görs före
  // evidensreglerna – och den får aldrig dölja en oenighet eller en källa som
  // inte gick att öppna.
  notes.add('SOURCES_TRIMMED');
  const kept = sorted.slice(0, LIMITS.maxSourcesPerClaim);
  const rest = sorted.slice(LIMITS.maxSourcesPerClaim);
  const swapIn = (candidate: CheckedSource): void => {
    // Byt ut den lägst rankade källan vars roll i listan fortfarande finns representerad.
    for (let i = kept.length - 1; i >= 0; i -= 1) {
      const current = kept[i];
      if (!current) continue;
      const alike = kept.filter(
        (s) =>
          s.carrying === current.carrying &&
          s.stance === current.stance &&
          s.accessStatus === current.accessStatus,
      );
      if (alike.length > 1) {
        kept[i] = candidate;
        return;
      }
    }
  };
  const stances: Stance[] = ['STODER', 'MOTSAGER', 'NYANSERAR'];
  for (const stance of stances) {
    if (kept.some((s) => s.carrying && s.stance === stance)) continue;
    const candidate = rest.find((s) => s.carrying && s.stance === stance);
    if (candidate) swapIn(candidate);
  }
  if (!kept.some((s) => s.accessStatus === 'EJ_TILLGANGLIG')) {
    const candidate = rest.find((s) => s.accessStatus === 'EJ_TILLGANGLIG');
    if (candidate) swapIn(candidate);
  }
  kept.sort((a, b) => rank(a) - rank(b));
  return { sources: kept, notes };
}

function compactKey(text: string): string {
  return foldForMatching(text)
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

function samePublisher(a: string, b: string): boolean {
  return a === b || a.startsWith(`${b} `) || b.startsWith(`${a} `);
}

/**
 * Antal av varandra oberoende källor. Två källor räknas som EN om de delar
 * huvuddomän, har samma utgivarnamn (även "SVT" och "SVT Nyheter") eller
 * återger exakt samma utdrag – det sista fångar samma byråtext eller samma
 * uttalande som återges på flera webbplatser. Utgivarnamnet kommer från sidan
 * själv och kan därför bara minska antalet, aldrig öka det.
 */
export function independentCount(sources: CheckedSource[]): number {
  const keys = sources.map((source) => ({
    domain: registrableDomain(source.hostname),
    publisher: compactKey(source.publisher),
    quote: source.quote ? compactKey(source.quote) : '',
  }));
  const group = keys.map((_, index) => index);
  const find = (index: number): number => {
    let root = index;
    while (group[root] !== root) root = group[root] ?? root;
    return root;
  };
  for (let i = 0; i < keys.length; i += 1) {
    for (let j = i + 1; j < keys.length; j += 1) {
      const a = keys[i];
      const b = keys[j];
      if (!a || !b) continue;
      const same =
        a.domain === b.domain ||
        samePublisher(a.publisher, b.publisher) ||
        (a.quote.length >= 20 && a.quote === b.quote);
      if (same) group[find(j)] = find(i);
    }
  }
  return new Set(keys.map((_, index) => find(index))).size;
}

function cleanList(items: string[]): string[] {
  return items
    .map((item) => capLength(cleanInline(item), 300))
    .filter((item) => item !== '')
    .slice(0, LIMITS.maxListItems);
}

const EVIDENCE_VERDICTS: ReadonlySet<Verdict> = new Set<Verdict>([
  'BELAGT',
  'DELVIS_BELAGT',
  'MISSVISANDE_UTAN_SAMMANHANG',
  'MOTSAGS_AV_KALLOR',
]);

/** Källtyper som ensamma kan bära en bedömning. */
const AUTHORITY_TIERS: ReadonlySet<SourceTier> = new Set<SourceTier>([
  'LAG_MYNDIGHET_DOMSTOL',
  'OFFICIELL_STATISTIK',
]);

/**
 * Källtyper som en leverantör kan fastställa utifrån en fast domänlista i
 * stället för att gissa. Hög säkerhet kräver minst en sådan källa.
 */
const CONFIRMABLE_TIERS: ReadonlySet<SourceTier> = new Set<SourceTier>([
  'LAG_MYNDIGHET_DOMSTOL',
  'OFFICIELL_STATISTIK',
  'FAKTAGRANSKARE',
]);

/**
 * Räcker underlaget för en kategorisk etikett? Antingen en myndighets- eller
 * statistikkälla, eller minst två av varandra oberoende källor varav minst en
 * inte är en "övrig källa". En ensam artikel, eller flera sidor som återger
 * samma text, är inte oberoende bekräftelse.
 */
function corroborated(side: CheckedSource[]): boolean {
  if (side.some((s) => AUTHORITY_TIERS.has(s.tier))) return true;
  return independentCount(side) >= 2 && side.some((s) => s.tier !== 'OVRIGT');
}

const DEICTIC_TIME =
  /\b(?:i dag|idag|just nu|nu för tiden|numera|för närvarande|i nuläget|i år|förra året|i fjol|senaste|nuvarande|today|currently|right now|at present|nowadays|this year|last year|latest|most recent)\b/;
const STALE_AFTER_MS = 548 * DAY_MS;

/**
 * Sant om källorna är för gamla för det påståendet gäller: påståendet talar
 * om nuläget men den nyaste källan är äldre än cirka 18 månader, eller
 * påståendet nämner ett årtal som ligger efter den nyaste källan.
 */
function sourcesAreStale(claimText: string, relevant: CheckedSource[], now: Date): boolean {
  const times = relevant
    .map((s) => parseIso(s.updatedAt ?? s.publishedAt))
    .filter((date): date is Date => date !== null)
    .map((date) => date.getTime());
  if (times.length === 0) return false;
  const newest = Math.max(...times);
  const folded = foldForMatching(claimText);
  if (DEICTIC_TIME.test(folded) && now.getTime() - newest > STALE_AFTER_MS) return true;
  const years = (folded.match(/\b(?:19|20)\d{2}\b/g) ?? [])
    .map(Number)
    .filter((year) => year <= now.getUTCFullYear());
  if (years.length === 0) return false;
  return new Date(newest).getUTCFullYear() < Math.max(...years);
}

export type ClaimFidelity = 'VERBATIM' | 'REPHRASED' | 'FOREIGN';

/**
 * Jämför påståendet med den markerade texten. Påståendet ska vara hämtat ur
 * markeringen: står det inte ordagrant där är det omformulerat, och saknas
 * siffror eller större delen av orden kommer det inte från markeringen alls.
 */
export function claimFidelity(claim: string, selection: string): ClaimFidelity {
  const claimKey = compactKey(claim);
  const selectionKey = compactKey(selection);
  if (claimKey === '' || selectionKey.includes(claimKey)) return 'VERBATIM';
  const available = new Set(selectionKey.split(' '));
  const content = claimKey.split(' ').filter((word) => word.length >= 4 || /\d/.test(word));
  if (content.length === 0) return 'REPHRASED';
  const present = content.filter((word) => available.has(word)).length;
  const numbersPresent = content.filter((word) => /^\d/.test(word)).every((word) => available.has(word));
  return numbersPresent && present / content.length >= 0.5 ? 'REPHRASED' : 'FOREIGN';
}

const PERCENT_OR_SCORE =
  /(\d+(?:[.,]\d+)?)\s*(?:%|procent|percent|per cent)|\b(\d+(?:[.,]\d+)?)\s*(?:\/|av|of|out of)\s*(?:5|10|100)\b/gi;

/** Sant om texten anger en procentsats eller ett poängtal som inte kommer från påståendet. */
function hasInventedScore(text: string, claimText: string): boolean {
  for (const match of text.matchAll(PERCENT_OR_SCORE)) {
    const number = match[1] ?? match[2] ?? '';
    if (number === '' || !claimText.includes(number)) return true;
  }
  return false;
}

/**
 * Tillämpar evidensreglerna på ett påstående från en leverantör.
 * `selection` är den markerade text som påståendet ska vara hämtat ur.
 */
export function applyEvidenceRules(
  raw: ProviderClaim,
  now: Date,
  selection?: string,
): Omit<CheckedClaim, 'id'> {
  const { sources, notes } = normalizeSources(raw.sources, now);
  const fullClaim = cleanText(raw.claim);
  const claimText = capLength(fullClaim, 600);
  const context = selection === undefined ? [claimText] : [claimText, selection];

  let verdict: Verdict = raw.verdict;
  let confidence: Confidence = raw.confidence;
  let explanation = cleanText(raw.explanation);
  let details = raw.details ? cleanText(raw.details) : '';
  let supporting = cleanList(raw.supporting);
  let contradicting = cleanList(raw.contradicting);
  let uncertainties = cleanList(raw.uncertainties);
  let confidenceReason = capLength(cleanInline(raw.confidenceReason), 300);

  const carrying = sources.filter((s) => s.carrying);
  const opened = sources.filter((s) => s.accessStatus === 'OPPNAD');
  const support = carrying.filter((s) => s.stance === 'STODER');
  const contra = carrying.filter((s) => s.stance === 'MOTSAGER');
  const contextual = carrying.filter((s) => s.stance !== 'STODER');

  const downgrade = (to: Verdict, note: SystemNote): void => {
    verdict = to;
    notes.add(note);
  };

  // 1. Personomdömen: bedöm påståendet, inte personen.
  const judgements = findPersonalJudgements(
    [explanation, details, confidenceReason, ...supporting, ...contradicting, ...uncertainties],
    ...context,
  );
  const rejected = judgements.length > 0;
  if (rejected) {
    notes.add('PERSONAL_JUDGEMENT_REJECTED');
    explanation = '';
    details = '';
    confidenceReason = '';
    supporting = [];
    contradicting = [];
    uncertainties = [];
  }

  // 1b. Fritext som utger bedömningen för ett facit, eller som anger en
  // påhittad procentsats, visas inte.
  const categorical = (text: string): boolean => findCategoricalWording([text], ...context).length > 0;
  const authored = (): string =>
    [explanation, details, confidenceReason, ...supporting, ...contradicting, ...uncertainties].join('\n');
  const before1b = authored();
  if (categorical(explanation)) explanation = '';
  if (categorical(details)) details = '';
  supporting = supporting.filter((item) => !categorical(item));
  contradicting = contradicting.filter((item) => !categorical(item));
  uncertainties = uncertainties.filter((item) => !categorical(item));
  if (categorical(confidenceReason) || hasInventedScore(confidenceReason, fullClaim)) confidenceReason = '';
  if (authored() !== before1b) notes.add('WORDING_REMOVED');

  // 2. Påståendet ska komma ur den markerade texten.
  const fidelity = selection === undefined ? 'VERBATIM' : claimFidelity(fullClaim, selection);
  if (fidelity === 'FOREIGN') notes.add('CLAIM_NOT_IN_SELECTION');

  // 3. Åsikter, värderingar, förutsägelser och retorik kan inte faktagranskas.
  if (raw.kind !== 'SAKPASTAENDE') {
    if (verdict !== 'INTE_KONTROLLERBART') downgrade('INTE_KONTROLLERBART', 'KIND_NOT_CHECKABLE');
  } else if (rejected || fidelity === 'FOREIGN') {
    verdict = 'OTILLRACKLIGT_UNDERLAG';
  } else {
    // 4. Kategoriska etiketter kräver bärande, öppnade och oberoende källor.
    switch (verdict) {
      case 'BELAGT':
      case 'DELVIS_BELAGT':
        if (support.length === 0) {
          const weakSupport = opened.some((s) => !s.carrying && s.stance === 'STODER');
          if (weakSupport) downgrade('OBESTYRKT', 'NO_INDEPENDENT_SUPPORT');
          else if (carrying.length > 0) downgrade('OBESTYRKT', 'NOT_CORROBORATED');
          else downgrade('OTILLRACKLIGT_UNDERLAG', 'NO_USABLE_SOURCES');
        } else if (verdict === 'BELAGT' && contra.length > 0) {
          downgrade('OBESTYRKT', 'SOURCES_CONFLICT');
        } else if (!corroborated(support)) {
          downgrade('OBESTYRKT', 'NOT_CORROBORATED');
        }
        break;
      case 'MOTSAGS_AV_KALLOR':
        if (contra.length === 0) {
          const weakContra = opened.some((s) => !s.carrying && s.stance === 'MOTSAGER');
          downgrade('OTILLRACKLIGT_UNDERLAG', weakContra ? 'NO_INDEPENDENT_SUPPORT' : 'NO_USABLE_SOURCES');
        } else if (support.length > 0) {
          downgrade('OBESTYRKT', 'SOURCES_CONFLICT');
        } else if (!corroborated(contra)) {
          downgrade('OBESTYRKT', 'NOT_CORROBORATED');
        }
        break;
      case 'MISSVISANDE_UTAN_SAMMANHANG':
        // Etiketten påstår att sammanhang saknas – då måste en bärande källa
        // faktiskt visa det sammanhanget.
        if (contextual.length === 0) {
          downgrade('OTILLRACKLIGT_UNDERLAG', opened.length > 0 ? 'NO_CONTEXT_SOURCE' : 'NO_USABLE_SOURCES');
        } else if (!corroborated(contextual)) {
          downgrade('OBESTYRKT', 'NOT_CORROBORATED');
        }
        break;
      case 'OBESTYRKT':
        // "Obestyrkt" förutsätter att källor har lästs. Annars saknas underlag.
        if (opened.length === 0) downgrade('OTILLRACKLIGT_UNDERLAG', 'NO_USABLE_SOURCES');
        break;
      default:
        break;
    }
  }

  const verdictChanged = verdict !== raw.verdict;
  if (verdictChanged) {
    notes.add('VERDICT_ADJUSTED');
    // Leverantörens resonemang motiverade en annan etikett än den som visas.
    // Det får inte stå kvar bredvid den justerade bedömningen.
    explanation = '';
    details = '';
    supporting = [];
    contradicting = [];
    confidenceReason = '';
  }

  // 5. Säkerhetsgraden får inte vara högre än underlaget motiverar.
  const before = confidence;
  const cap = (limit: Confidence): void => {
    confidence = minConfidence(confidence, limit);
  };
  if (verdictChanged || rejected || verdict === 'OTILLRACKLIGT_UNDERLAG') {
    confidence = 'LAG';
  } else if (verdict === 'OBESTYRKT' || verdict === 'INTE_KONTROLLERBART') {
    // Varken "obestyrkt" eller klassningen av uttalandets typ vilar på källor
    // som bekräftar något – hög säkerhet vore missvisande.
    cap('MEDEL');
  } else if (EVIDENCE_VERDICTS.has(verdict)) {
    const relevant =
      verdict === 'MOTSAGS_AV_KALLOR'
        ? contra
        : verdict === 'MISSVISANDE_UTAN_SAMMANHANG'
          ? contextual
          : support;
    if (independentCount(relevant) < 2) {
      notes.add('SINGLE_SOURCE');
      cap('MEDEL');
    }
    if (relevant.length > 0 && relevant.every((s) => s.publishedAt === null)) {
      notes.add('UNDATED_SOURCES');
      cap('MEDEL');
    }
    if (sourcesAreStale(fullClaim, relevant, now)) {
      notes.add('STALE_SOURCES');
      cap('MEDEL');
    }
    if (confidence === 'HOG' && !relevant.some((s) => CONFIRMABLE_TIERS.has(s.tier))) {
      notes.add('NO_CONFIRMED_TIER');
      cap('MEDEL');
    }
  }
  if (raw.kind === 'SAKPASTAENDE' && fidelity === 'REPHRASED') {
    notes.add('CLAIM_REPHRASED');
    cap('MEDEL');
  }
  if (confidence !== before) {
    notes.add('CONFIDENCE_LOWERED');
    // Leverantörens motivering gällde en annan säkerhetsgrad.
    confidenceReason = '';
  }

  // 6. Håll förklaringen kort; resten hamnar under "Visa mer".
  const short = truncateWords(explanation, LIMITS.maxExplanationWords);
  if (short.truncated) {
    notes.add('EXPLANATION_TRIMMED');
    details = details === '' ? explanation : `${explanation}\n\n${details}`;
    explanation = short.text;
  }

  return {
    claim: claimText,
    kind: raw.kind,
    verdict,
    originalVerdict: verdictChanged ? raw.verdict : null,
    explanation,
    supporting,
    contradicting,
    uncertainties,
    sources,
    confidence,
    confidenceReason,
    details: details === '' ? null : capLength(details, 4000),
    systemNotes: [...notes],
  };
}
