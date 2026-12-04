import { formatDateTime } from '../../core/dates';
import { confidenceReasonText, explanationText, sourceDateText, sourceKindText } from '../../core/format';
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
  'NOT_CORROBORATED',
  'NO_CONTEXT_SOURCE',
  'SOURCES_CONFLICT',
  'SINGLE_SOURCE',
  'UNDATED_SOURCES',
  'STALE_SOURCES',
  'SOURCE_UNAVAILABLE',
  'CLAIM_REPHRASED',
  'CLAIM_NOT_IN_SELECTION',
  'PERSONAL_JUDGEMENT_REJECTED',
]);

export interface ClaimHandlers {
  /** Kopierar faktarutan. Löser till true om det gick. */
  onCopy(claim: CheckedClaim): Promise<boolean>;
  onReport(claim: CheckedClaim, button: HTMLButtonElement): void;
}

export interface ErrorActions {
  /** Saknas när det inte finns någon text att försöka igen med. */
  onRetry?: () => void;
  onSettings: () => void;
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
  const weak = unavailable || !source.carrying || source.userGenerated;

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
    // Källtyp och hållning visas alltid: utan dem går det inte att se om en
    // källa talar för eller emot. En källa som inte kunde öppnas har inte
    // lästs – då visas bara det, ingenting annat har kunnat kontrolleras.
    el('span', { class: weak ? 'source-flag' : 'source-kind' }, sourceKindText(source, m)),
    !unavailable &&
      el(
        'div',
        { class: 'source-more', 'data-more': true, hidden: true },
        el('span', { class: 'source-meta' }, `${m.role[source.role]} · ${m.publisherFromPage}`),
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
    !factual &&
      el(
        'span',
        { class: 'kind-tag' },
        el('span', { class: 'visually-hidden' }, `${m.labelKind}: `),
        m.kind[claim.kind],
      ),
  );

  const prominent = claim.systemNotes
    .filter((note) => PROMINENT_NOTES.has(note))
    .map((note) => m.systemNote[note]);
  const uncertainties = [...claim.uncertainties, ...prominent];

  const more = el(
    'div',
    { class: 'more', id: moreId, hidden: true },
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

  // Knapparna heter likadant i varje faktaruta; rubriken säger vilken de hör till.
  const toggle = el(
    'button',
    { type: 'button', 'aria-expanded': 'false', 'aria-controls': moreId, 'aria-describedby': headingId },
    m.showMore,
  );
  const copy = el('button', { type: 'button', 'aria-describedby': headingId }, m.copy);
  const report = el('button', { type: 'button', 'aria-describedby': headingId }, m.report);
  const feedback = el('span', { class: 'action-feedback muted' });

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
    // Vad etiketten betyder, och att den är maskinell, står alltid intill den.
    el('p', { class: 'verdict-help muted' }, `${m.verdictHelp[claim.verdict]} ${m.machineBadge}`),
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
    el('div', { class: 'actions' }, toggle, copy, report, feedback),
    more,
  );

  toggle.addEventListener('click', () => {
    const expand = toggle.getAttribute('aria-expanded') !== 'true';
    toggle.setAttribute('aria-expanded', String(expand));
    toggle.textContent = expand ? m.showLess : m.showMore;
    more.hidden = !expand;
    for (const node of article.querySelectorAll<HTMLElement>('[data-more]')) node.hidden = !expand;
  });
  copy.addEventListener('click', () => {
    feedback.textContent = '';
    void handlers.onCopy(claim).then((ok) => {
      feedback.textContent = ok ? m.copied : m.copyFailed;
      feedback.classList.toggle('feedback-error', !ok);
    });
  });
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
    // Resultatet är skrivet på granskningens språk, även om gränssnittet byter.
    { class: 'result', lang: result.language },
    el('p', { class: 'summary', id: 'result-summary', tabindex: '-1' }, summaryText(result, m)),
    el('p', { class: 'banner banner-machine' }, m.machineNotice),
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

export function renderError(
  code: FactCheckErrorCode,
  status: number | undefined,
  m: Messages,
  actions?: ErrorActions,
): HTMLElement {
  const buttons: HTMLButtonElement[] = [];
  if (actions?.onRetry) {
    const retry = el('button', { type: 'button', class: 'primary' }, m.retry);
    retry.addEventListener('click', actions.onRetry);
    buttons.push(retry);
  }
  if (actions) {
    const open = el('button', { type: 'button' }, m.settings);
    open.addEventListener('click', actions.onSettings);
    buttons.push(open);
  }
  return el(
    'div',
    { class: 'error', role: 'alert' },
    el('h2', { id: 'error-title', tabindex: '-1' }, m.errorTitle),
    el('p', {}, errorText(code, status, m)),
    buttons.length > 0 && el('div', { class: 'actions' }, ...buttons),
  );
}

export function renderIdle(m: Messages, modeHelp = ''): HTMLElement {
  return el(
    'div',
    { class: 'idle' },
    el('h2', { id: 'idle-title', tabindex: '-1' }, m.idleTitle),
    el('p', {}, m.idleBody),
    modeHelp !== '' && el('p', { id: 'mode-help' }, modeHelp),
    el('p', { class: 'muted' }, m.idlePrivacy),
  );
}
