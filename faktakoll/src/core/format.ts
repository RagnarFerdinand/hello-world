import { formatDate, formatDateTime } from './dates';
import type { CheckedClaim, CheckedSource, FactCheckResult } from './types';
import { fill, messages, type Messages } from '../i18n';

export function explanationText(claim: CheckedClaim, m: Messages): string {
  return claim.explanation !== '' ? claim.explanation : m.rejectedExplanation;
}

export function confidenceReasonText(claim: CheckedClaim, m: Messages): string {
  return claim.confidenceReason !== '' ? claim.confidenceReason : m.noReason;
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
  lines.push('', `${m.labelAgainst}:`, ...bulletList(claim.contradicting, m));
  const uncertainties = [...claim.uncertainties, ...claim.systemNotes.map((note) => m.systemNote[note])];
  lines.push('', `${m.labelUncertain}:`, ...bulletList(uncertainties, m));
  lines.push('', `${m.labelSources}:`);
  if (claim.sources.length === 0) lines.push(`- ${m.noSources}`);
  claim.sources.forEach((source, index) => {
    const status = source.accessStatus === 'EJ_TILLGANGLIG' ? ` [${m.unavailable}]` : '';
    lines.push(
      `${index + 1}. ${source.title} – ${source.publisher} (${sourceDateText(source, m)}; ${fill(
        m.retrieved,
        {
          time: formatDateTime(source.retrievedAt),
        },
      )})${status}`,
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
    `Provider: ${result.provider.id}${result.provider.synthetic ? ' (syntetisk)' : ''}`,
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
