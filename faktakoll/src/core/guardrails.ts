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
import { findPersonalJudgements } from './neutrality';
import { SOURCE_TIERS } from './schema';
import { capLength, cleanInline, cleanText, truncateWords } from './text';
import type {
  CheckedClaim,
  CheckedSource,
  Confidence,
  ProviderClaim,
  ProviderSource,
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

  // Bärande källor först, därefter enligt källprioritet. Stabil sortering.
  const rank = (s: CheckedSource): number => (s.carrying ? 0 : 100) + SOURCE_TIERS.indexOf(s.tier);
  const sorted = valid
    .map((source, index) => ({ source, index }))
    .sort((a, b) => rank(a.source) - rank(b.source) || a.index - b.index)
    .map((entry) => entry.source);

  if (sorted.length <= LIMITS.maxSourcesPerClaim) return { sources: sorted, notes };

  notes.add('SOURCES_TRIMMED');
  const kept = sorted.slice(0, LIMITS.maxSourcesPerClaim);
  const rest = sorted.slice(LIMITS.maxSourcesPerClaim);
  // Kapningen får aldrig dölja en oenighet: varje hållning som har en bärande
  // källa ska finnas kvar bland de visade.
  const stances: Stance[] = ['STODER', 'MOTSAGER', 'NYANSERAR'];
  for (const stance of stances) {
    if (kept.some((s) => s.carrying && s.stance === stance)) continue;
    const candidate = rest.find((s) => s.carrying && s.stance === stance);
    if (!candidate) continue;
    // Byt ut den lägst rankade källan vars hållning fortfarande finns representerad.
    for (let i = kept.length - 1; i >= 0; i -= 1) {
      const current = kept[i];
      if (!current) continue;
      const duplicates = kept.filter((s) => s.carrying === current.carrying && s.stance === current.stance);
      if (!current.carrying || duplicates.length > 1) {
        kept[i] = candidate;
        break;
      }
    }
  }
  kept.sort((a, b) => rank(a) - rank(b));
  return { sources: kept, notes };
}

function independentCount(sources: CheckedSource[]): number {
  const domains = new Set(sources.map((s) => registrableDomain(s.hostname)));
  const publishers = new Set(sources.map((s) => s.publisher.toLowerCase().replace(/\s+/g, ' ')));
  return Math.min(domains.size, publishers.size);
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

export function applyEvidenceRules(raw: ProviderClaim, now: Date): Omit<CheckedClaim, 'id'> {
  const { sources, notes } = normalizeSources(raw.sources, now);
  const claimText = capLength(cleanText(raw.claim), 600);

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

  const downgrade = (to: Verdict, note: SystemNote): void => {
    verdict = to;
    notes.add(note);
  };

  // 1. Personomdömen: bedöm påståendet, inte personen.
  const judgements = findPersonalJudgements(
    [explanation, details, confidenceReason, ...supporting, ...contradicting, ...uncertainties],
    claimText,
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

  // 2. Åsikter, värderingar, förutsägelser och retorik kan inte faktagranskas.
  if (raw.kind !== 'SAKPASTAENDE') {
    if (verdict !== 'INTE_KONTROLLERBART') downgrade('INTE_KONTROLLERBART', 'KIND_NOT_CHECKABLE');
  } else if (rejected) {
    verdict = 'OTILLRACKLIGT_UNDERLAG';
  } else {
    // 3. Kategoriska etiketter kräver bärande, öppnade källor.
    switch (verdict) {
      case 'BELAGT':
      case 'DELVIS_BELAGT':
        if (support.length === 0) {
          const weakSupport = opened.some((s) => !s.carrying && s.stance === 'STODER');
          if (weakSupport || carrying.length > 0) downgrade('OBESTYRKT', 'NO_INDEPENDENT_SUPPORT');
          else downgrade('OTILLRACKLIGT_UNDERLAG', 'NO_USABLE_SOURCES');
        } else if (verdict === 'BELAGT' && contra.length > 0) {
          downgrade('OBESTYRKT', 'SOURCES_CONFLICT');
        }
        break;
      case 'MOTSAGS_AV_KALLOR':
        if (contra.length === 0) {
          const weakContra = opened.some((s) => !s.carrying && s.stance === 'MOTSAGER');
          downgrade('OTILLRACKLIGT_UNDERLAG', weakContra ? 'NO_INDEPENDENT_SUPPORT' : 'NO_USABLE_SOURCES');
        } else if (support.length > 0) {
          downgrade('OBESTYRKT', 'SOURCES_CONFLICT');
        }
        break;
      case 'MISSVISANDE_UTAN_SAMMANHANG':
        if (carrying.length === 0) {
          downgrade(
            'OTILLRACKLIGT_UNDERLAG',
            opened.length > 0 ? 'NO_INDEPENDENT_SUPPORT' : 'NO_USABLE_SOURCES',
          );
        }
        break;
      default:
        break;
    }
  }

  const verdictChanged = verdict !== raw.verdict;
  if (verdictChanged) notes.add('VERDICT_ADJUSTED');

  // 4. Säkerhetsgraden får inte vara högre än underlaget motiverar.
  const before = confidence;
  if (verdictChanged || rejected || verdict === 'OTILLRACKLIGT_UNDERLAG') {
    confidence = 'LAG';
  } else if (verdict === 'OBESTYRKT' || verdict === 'INTE_KONTROLLERBART') {
    // Varken "obestyrkt" eller klassningen av uttalandets typ vilar på källor
    // som bekräftar något – hög säkerhet vore missvisande.
    confidence = minConfidence(confidence, 'MEDEL');
  } else if (EVIDENCE_VERDICTS.has(verdict)) {
    const relevant = verdict === 'BELAGT' ? support : verdict === 'MOTSAGS_AV_KALLOR' ? contra : carrying;
    if (independentCount(relevant) < 2) {
      notes.add('SINGLE_SOURCE');
      confidence = minConfidence(confidence, 'MEDEL');
    }
    if (relevant.length > 0 && relevant.every((s) => s.publishedAt === null)) {
      notes.add('UNDATED_SOURCES');
      confidence = minConfidence(confidence, 'MEDEL');
    }
  }
  if (confidence !== before) notes.add('CONFIDENCE_LOWERED');

  // 5. Upplysningar om källäget.
  if (sources.some((s) => s.accessStatus === 'EJ_TILLGANGLIG')) notes.add('SOURCE_UNAVAILABLE');
  if (opened.some((s) => s.publishedAt === null)) notes.add('SOURCE_UNDATED');
  if (sources.some((s) => s.userGenerated)) notes.add('UGC_NOT_COUNTED');
  if (sources.some((s) => s.role === 'PARTSKALLA')) notes.add('PARTY_SOURCE_LIMITED');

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
