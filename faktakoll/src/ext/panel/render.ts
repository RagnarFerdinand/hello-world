import { formatDateTime } from '../../core/dates';
import { confidenceReasonText, explanationText, sourceDateText } from '../../core/format';
import type {
  CheckedClaim,
  CheckedSource,
  FactCheckErrorCode,
  FactCheckResult,
  ResultNote,
  SystemNote,
  Verdict,
} from '../../core/types';
import { fill, type Messages } from '../../i18n';
import { el, externalLink } from './dom';

/** Tecken som komplement till färg – etiketten ska gå att förstå utan färgseende. */
const VERDICT_ICON: Record<Verdict, string> = {
  BELAGT: '✔',
  DELVIS_BELAGT: '◐',
  MISSVISANDE_UTAN_SAMMANHANG: '⚠',
  MOTSAGS_AV_KALLOR: '✖',
  OBESTYRKT: '?',
  OTILLRACKLIGT_UNDERLAG: '∅',
  INTE_KONTROLLERBART: '–',
};

/** Anmärkningar som alltid visas direkt under "Osäkerheter". */
const PROMINENT_NOTES: ReadonlySet<SystemNote> = new Set<SystemNote>([
  'NO_USABLE_SOURCES',
  'NO_INDEPENDENT_SUPPORT',
  'SOURCES_CONFLICT',
  'SINGLE_SOURCE',
  'UNDATED_SOURCES',
  'SOURCE_UNAVAILABLE',
  'PERSONAL_JUDGEMENT_REJECTED',
]);

export interface ClaimHandlers {
  onCopy(claim: CheckedClaim, button: HTMLButtonElement): void;
  onReport(claim: CheckedClaim, button: HTMLButtonElement): void;
}

function list(items: string[], m: Messages): HTMLElement {
  if (items.length === 0) return el('p', { class: 'muted' }, m.noneListed);
  return el('ul', {}, ...items.map((item) => el('li', {}, item)));
}

function section(title: string, body: HTMLElement, className = ''): HTMLElement {
  return el('section', { class: `part ${className}`.trim() }, el('h3', {}, title), body);
}

function renderSource(source: CheckedSource, m: Messages): HTMLLIElement {
  const link = externalLink(source.url, source.title, m.opensNewTab);
  const unavailable = source.accessStatus === 'EJ_TILLGANGLIG';
  const flags: string[] = [];
  if (unavailable) flags.push(m.unavailable);
  else if (!source.carrying) flags.push(m.notCarrying);
  if (source.userGenerated) flags.push(m.userGenerated);

  return el(
    'li',
    { class: `source${unavailable ? ' source-unavailable' : ''}` },
    el('span', { class: 'source-title' }, link ?? source.title),
    ' ',
    // Värdnamnet visas alltid i klartext så att länkens mål inte kan döljas bakom titeln.
    el('span', { class: 'source-host' }, `(${source.hostname})`),
    el(
      'span',
      { class: 'source-meta' },
      `${source.publisher} · ${sourceDateText(source, m)} · ${fill(m.retrieved, {
        time: formatDateTime(source.retrievedAt),
      })}`,
    ),
    flags.length > 0 && el('span', { class: 'source-flag' }, flags.join(' · ')),
    // En källa som inte kunde öppnas har inte lästs: då visas varken källtyp,
    // roll eller hållning – ingenting sådant har kunnat kontrolleras.
    !unavailable &&
      el(
        'div',
        { class: 'source-more', 'data-more': true, hidden: true },
        el(
          'span',
          { class: 'source-meta' },
          `${m.tier[source.tier]} · ${m.role[source.role]} · ${m.stance[source.stance]}`,
        ),
        source.quote !== null && el('q', { class: 'source-quote' }, source.quote),
      ),
  );
}

export function renderClaim(
  claim: CheckedClaim,
  index: number,
  total: number,
  m: Messages,
  handlers: ClaimHandlers,
): HTMLElement {
  const headingId = `claim-${claim.id}-h`;
  const moreId = `claim-${claim.id}-more`;
  const factual = claim.kind === 'SAKPASTAENDE';

  const verdictLine = el(
    'p',
    { class: 'verdict-line' },
    el('span', { class: 'visually-hidden' }, `${m.labelVerdict}: `),
    el(
      'span',
      { class: 'verdict-badge', 'data-verdict': claim.verdict },
      el('span', { 'aria-hidden': 'true', class: 'verdict-icon' }, VERDICT_ICON[claim.verdict]),
      ' ',
      m.verdict[claim.verdict],
    ),
    !factual && el('span', { class: 'kind-tag' }, m.kind[claim.kind]),
  );

  const prominent = claim.systemNotes
    .filter((note) => PROMINENT_NOTES.has(note))
    .map((note) => m.systemNote[note]);
  const uncertainties = [...claim.uncertainties, ...prominent];

  const more = el(
    'div',
    { class: 'more', id: moreId, hidden: true },
    el('p', { class: 'muted' }, m.verdictHelp[claim.verdict]),
    claim.details !== null && section(m.labelDetails, el('p', { class: 'pre' }, claim.details)),
    claim.systemNotes.length > 0 &&
      section(
        m.labelAutoChecks,
        list(
          claim.systemNotes.map((note) => m.systemNote[note]),
          m,
        ),
      ),
  );

  const toggle = el(
    'button',
    { type: 'button', 'aria-expanded': 'false', 'aria-controls': moreId },
    m.showMore,
  );
  const copy = el('button', { type: 'button' }, m.copy);
  const report = el('button', { type: 'button' }, m.report);

  const article = el(
    'article',
    {
      class: 'claim',
      'aria-labelledby': headingId,
      'data-verdict': claim.verdict,
      'data-claim-id': claim.id,
    },
    el('h2', { id: headingId }, fill(m.claimHeading, { n: index + 1, total })),
    el('blockquote', { class: 'claim-text' }, claim.claim),
    verdictLine,
    claim.originalVerdict !== null &&
      el('p', { class: 'adjusted' }, fill(m.adjusted, { from: m.verdict[claim.originalVerdict] })),
    el('p', { class: 'explanation' }, explanationText(claim, m)),
    (factual || claim.supporting.length > 0) && section(m.labelFor, list(claim.supporting, m)),
    (factual || claim.contradicting.length > 0) && section(m.labelAgainst, list(claim.contradicting, m)),
    (factual || uncertainties.length > 0) && section(m.labelUncertain, list(uncertainties, m)),
    (factual || claim.sources.length > 0) &&
      section(
        m.labelSources,
        claim.sources.length > 0
          ? el('ol', { class: 'sources' }, ...claim.sources.map((source) => renderSource(source, m)))
          : el('p', { class: 'muted' }, m.noSources),
      ),
    el(
      'p',
      { class: 'confidence' },
      el('strong', {}, `${m.labelConfidence}: ${m.confidence[claim.confidence]}`),
      ` – ${confidenceReasonText(claim, m)}`,
    ),
    more,
    el('div', { class: 'actions' }, toggle, copy, report),
  );

  toggle.addEventListener('click', () => {
    const expand = toggle.getAttribute('aria-expanded') !== 'true';
    toggle.setAttribute('aria-expanded', String(expand));
    toggle.textContent = expand ? m.showLess : m.showMore;
    more.hidden = !expand;
    for (const node of article.querySelectorAll<HTMLElement>('[data-more]')) node.hidden = !expand;
  });
  copy.addEventListener('click', () => handlers.onCopy(claim, copy));
  report.addEventListener('click', () => handlers.onReport(claim, report));
  return article;
}

function noteText(note: ResultNote, m: Messages): string {
  switch (note.code) {
    case 'INPUT_TRUNCATED':
      return fill(m.inputTruncated, { original: note.originalLength, analyzed: note.analyzedLength });
    case 'CLAIMS_TRIMMED':
      return fill(m.noteClaimsTrimmed, { shown: note.shown, total: note.total });
    case 'INJECTION_SUSPECTED':
      return m.noteInjection;
    case 'NO_CLAIMS':
      return m.noteNoClaims;
    case 'PROVIDER_NOTE':
      return fill(m.noteProvider, { text: note.text });
  }
}

export function summaryText(result: FactCheckResult, m: Messages): string {
  const time = formatDateTime(result.checkedAt);
  return result.claims.length === 1
    ? fill(m.summaryOne, { time })
    : fill(m.summaryMany, { count: result.claims.length, time });
}

export function renderResult(result: FactCheckResult, m: Messages, handlers: ClaimHandlers): HTMLElement {
  return el(
    'div',
    { class: 'result' },
    el('p', { class: 'summary', id: 'result-summary', tabindex: '-1' }, summaryText(result, m)),
    result.provider.synthetic && el('p', { class: 'banner banner-demo' }, m.syntheticTag),
    result.notes.length > 0 &&
      el('ul', { class: 'notes' }, ...result.notes.map((note) => el('li', {}, noteText(note, m)))),
    ...result.claims.map((claim, index) => renderClaim(claim, index, result.claims.length, m, handlers)),
    el('p', { class: 'disclaimer' }, m.disclaimer),
  );
}

export function errorText(code: FactCheckErrorCode, status: number | undefined, m: Messages): string {
  return fill(m.error[code], { status: status ?? '–' });
}

export function renderError(code: FactCheckErrorCode, status: number | undefined, m: Messages): HTMLElement {
  return el(
    'div',
    { class: 'error', role: 'alert' },
    el('h2', {}, m.errorTitle),
    el('p', {}, errorText(code, status, m)),
  );
}

export function renderIdle(m: Messages): HTMLElement {
  return el(
    'div',
    { class: 'idle' },
    el('h2', {}, m.idleTitle),
    el('p', {}, m.idleBody),
    el('p', { class: 'muted' }, m.idlePrivacy),
  );
}
