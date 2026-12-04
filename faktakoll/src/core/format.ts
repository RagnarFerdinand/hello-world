import { formatDate, formatDateTime } from './dates';
import type { CheckedClaim, CheckedSource, FactCheckResult, SystemNote } from './types';
import { fill, messages, type Messages } from '../i18n';

export function explanationText(claim: CheckedClaim, m: Messages): string {
  if (claim.explanation !== '') return claim.explanation;
  return claim.systemNotes.includes('PERSONAL_JUDGEMENT_REJECTED')
    ? m.rejectedExplanation
    : m.adjustedExplanation;
}

/** Kontroller som förklarar varför säkerhetsgraden blev som den blev, viktigast först. */
const CONFIDENCE_REASONS: SystemNote[] = [
  'CLAIM_NOT_IN_SELECTION',
  'PERSONAL_JUDGEMENT_REJECTED',
  'KIND_NOT_CHECKABLE',
  'NO_USABLE_SOURCES',
  'NO_CONTEXT_SOURCE',
  'NO_INDEPENDENT_SUPPORT',
  'NOT_CORROBORATED',
  'SOURCES_CONFLICT',
  'SINGLE_SOURCE',
  'UNDATED_SOURCES',
  'STALE_SOURCES',
  'NO_CONFIRMED_TIER',
  'CLAIM_REPHRASED',
];

/**
 * Motiveringen till säkerhetsgraden. Har en automatisk kontroll ändrat
 * bedömningen eller säkerhetsgraden visas kontrollens text i stället för
 * leverantörens motivering, som då gällde något annat.
 */
export function confidenceReasonText(claim: CheckedClaim, m: Messages): string {
  if (claim.confidenceReason !== '') return claim.confidenceReason;
  const reasons = CONFIDENCE_REASONS.filter((note) => claim.systemNotes.includes(note)).slice(0, 2);
  return reasons.length > 0 ? reasons.map((note) => m.systemNote[note]).join(' ') : m.noReason;
}

/** Kort beskrivning av en källas roll i bedömningen, för visning och urklipp. */
export function sourceKindText(source: CheckedSource, m: Messages): string {
  if (source.accessStatus === 'EJ_TILLGANGLIG') return m.unavailable;
  const parts = [m.tier[source.tier], `${m.stance[source.stance]} (${m.stanceCaveat})`];
  if (!source.carrying) parts.push(m.notCarrying);
  if (source.userGenerated) parts.push(m.userGenerated);
  return parts.join(' · ');
}

export function sourceDateText(source: CheckedSource, m: Messages): string {
  if (!source.publishedAt) return m.noDate;
  const published = fill(m.published, { date: formatDate(source.publishedAt) });
  return source.updatedAt
    ? `${published}, ${fill(m.updated, { date: formatDate(source.updatedAt) })}`
    : published;
}

function bulletList(items: string[], m: Messages): string[] {
  return items.length > 0 ? items.map((item) => `- ${item}`) : [`- ${m.noneListed}`];
}

/** Ren text för "Kopiera faktaruta". Innehåller alltid förbehållet och kontrolltiden. */
export function buildClipboardText(claim: CheckedClaim, result: FactCheckResult, version: string): string {
  const m = messages(result.language);
  const lines: string[] = [m.clipboardHeader, ''];
  if (result.provider.synthetic) lines.push(m.syntheticTag, '');
  lines.push(`${m.labelClaim}: ”${claim.claim}”`);
  lines.push(`${m.labelVerdict}: ${m.verdict[claim.verdict]}`);
  if (claim.kind !== 'SAKPASTAENDE') lines.push(`${m.labelKind}: ${m.kind[claim.kind]}`);
  lines.push(`${m.labelConfidence}: ${m.confidence[claim.confidence]} – ${confidenceReasonText(claim, m)}`);
  lines.push('', `${m.labelExplanation}: ${explanationText(claim, m)}`);
  lines.push('', `${m.labelFor}:`, ...bulletList(claim.supporting, m));
  // En tom lista får inte ge intrycket att ingenting talar emot när en källa gör det.
  const opposing = claim.sources.some((s) => s.accessStatus === 'OPPNAD' && s.stance !== 'STODER');
  lines.push(
    '',
    `${m.labelAgainst}:`,
    ...(claim.contradicting.length === 0 && opposing
      ? [`- ${m.seeSources}`]
      : bulletList(claim.contradicting, m)),
  );
  const uncertainties = [...claim.uncertainties, ...claim.systemNotes.map((note) => m.systemNote[note])];
  lines.push('', `${m.labelUncertain}:`, ...bulletList(uncertainties, m));
  lines.push('', `${m.labelSources}:`);
  if (claim.sources.length === 0) lines.push(`- ${m.noSources}`);
  claim.sources.forEach((source, index) => {
    lines.push(
      `${index + 1}. ${source.title} – ${source.publisher}, ${source.hostname} (${sourceDateText(
        source,
        m,
      )}; ${fill(m.retrieved, { time: formatDateTime(source.retrievedAt) })})`,
      `   [${sourceKindText(source, m)}]`,
      `   ${source.url}`,
    );
  });
  lines.push('', fill(m.checkedAt, { time: formatDateTime(result.checkedAt) }));
  lines.push(m.disclaimer);
  lines.push(fill(m.producedBy, { version }));
  return lines.join('\n');
}

/** Felrapport som användaren själv kopierar – ingenting skickas automatiskt. */
export function buildErrorReport(
  claim: CheckedClaim,
  result: FactCheckResult,
  version: string,
  comment: string,
): string {
  const m = messages(result.language);
  const lines = [
    fill(m.reportHeader, { version }),
    fill(m.checkedAt, { time: formatDateTime(result.checkedAt) }),
    `Provider: ${result.provider.id}`,
    ...(result.provider.synthetic ? [m.syntheticTag] : []),
    '',
    `${m.labelClaim}: ”${claim.claim}”`,
    `${m.labelVerdict}: ${m.verdict[claim.verdict]}`,
    `${m.labelConfidence}: ${m.confidence[claim.confidence]}`,
    `${m.labelSources}:`,
    ...(claim.sources.length > 0 ? claim.sources.map((s) => `- ${s.url}`) : [`- ${m.noSources}`]),
    '',
    `${m.reportComment}:`,
    comment.trim() === '' ? m.reportNoComment : comment.trim(),
  ];
  return lines.join('\n');
}
