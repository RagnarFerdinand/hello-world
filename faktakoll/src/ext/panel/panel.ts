/**
 * Panelens styrlogik. Här – och bara här – körs en granskning, och först efter
 * att användaren själv har valt kommandot i högerklicksmenyn (och, i proxyläge,
 * bekräftat vad som skickas). Den markerade texten hålls bara i minnet.
 */
import { buildClipboardText, buildErrorReport } from '../../core/format';
import { PENDING_KEY, SETTINGS_KEY } from '../../core/limits';
import { runFactCheck } from '../../core/pipeline';
import { prepareInput, type PreparedInput } from '../../core/text';
import type { CheckedClaim, FactCheckErrorCode, FactCheckResult, Settings } from '../../core/types';
import { fill, messages, type Messages } from '../../i18n';
import { createProvider } from '../../providers';
import { takePending, type PendingTarget } from '../pending';
import { loadSettings, parseSettings } from '../settings';
import { clear, el } from './dom';
import { initOriginSection } from './origin-ui';
import { renderError, renderIdle, renderResult } from './render';

const view = document.getElementById('view') as HTMLElement;
const status = document.getElementById('status') as HTMLElement;
const modeLabel = document.getElementById('mode') as HTMLElement;
const settingsButton = document.getElementById('open-settings') as HTMLButtonElement;
const clearButton = document.getElementById('clear') as HTMLButtonElement;
const dialog = document.getElementById('report-dialog') as HTMLDialogElement;
const originSection = document.getElementById('origin') as HTMLElement;

const ownView: PendingTarget =
  new URLSearchParams(window.location.search).get('view') === 'window' ? 'window' : 'sidepanel';
const version = chrome.runtime.getManifest().version;

let settings: Settings;
let m: Messages;
let running: AbortController | null = null;
let ownWindowId: number | null = null;
let handledPendingId: string | null = null;

/**
 * Skriver till den dolda statusraden för skärmläsare. Raden töms först så att
 * samma meddelande två gånger i rad läses upp båda gångerna.
 */
function announce(text: string): void {
  status.textContent = '';
  if (text === '') return;
  window.requestAnimationFrame(() => {
    status.textContent = text;
  });
}

function focusById(id: string): void {
  document.getElementById(id)?.focus();
}

function openSettings(): void {
  void chrome.runtime.openOptionsPage();
}

function show(node: HTMLElement): void {
  clear(view);
  view.appendChild(node);
}

function applyStaticText(languageChanged: boolean): void {
  document.documentElement.lang = settings.uiLanguage;
  document.title = m.appName;
  const demo = settings.providerMode === 'mock';
  modeLabel.textContent = demo ? m.modeDemo : m.modeProxy;
  modeLabel.dataset['mode'] = settings.providerMode;
  settingsButton.textContent = m.settings;
  clearButton.textContent = m.clear;
  originSection.setAttribute('aria-label', m.originExperimental);
  // Den experimentella delen byggs bara om när språket byts, så att ett
  // visat resultat där inte försvinner av en orelaterad inställning.
  if (languageChanged) initOriginSection(originSection, m);
}

/** Visar startvyn. Med ett meddelande (efter Rensa/Avbryt) flyttas även fokus dit. */
function showIdle(message?: string): void {
  clearButton.hidden = true;
  show(renderIdle(m, settings.providerMode === 'mock' ? m.modeDemoExplain : ''));
  announce(message ?? '');
  if (message !== undefined) focusById('idle-title');
}

function showError(code: FactCheckErrorCode, status?: number, retry?: () => void): void {
  clearButton.hidden = true;
  show(renderError(code, status, m, { ...(retry ? { onRetry: retry } : {}), onSettings: openSettings }));
  // Felrutan är en alert och läses upp av sig själv; fokus flyttas dit så att
  // tangentbordsanvändare hamnar vid knapparna.
  announce('');
  focusById('error-title');
}

async function copyText(text: string, okMessage: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    announce(okMessage);
    return true;
  } catch {
    announce(m.copyFailed);
    return false;
  }
}

function openReportDialog(claim: CheckedClaim, result: FactCheckResult, opener: HTMLButtonElement): void {
  const comment = el('textarea', { id: 'report-comment', rows: '4', maxlength: '2000' });
  const preview = el('pre', {
    class: 'report-preview',
    id: 'report-preview',
    tabindex: '0',
    role: 'region',
    'aria-labelledby': 'report-preview-label',
  });
  const update = (): void => {
    preview.textContent = buildErrorReport(claim, result, version, comment.value);
  };
  comment.addEventListener('input', update);
  update();
  const copy = el('button', { type: 'button', class: 'primary' }, m.reportCopy);
  const close = el('button', { type: 'button' }, m.close);
  const feedback = el('p', { role: 'status', 'aria-live': 'polite', class: 'muted' });
  copy.addEventListener('click', () => {
    void navigator.clipboard.writeText(preview.textContent ?? '').then(
      () => {
        feedback.textContent = '';
        feedback.textContent = m.reportCopied;
      },
      () => {
        feedback.textContent = '';
        feedback.textContent = m.copyFailed;
      },
    );
  });
  close.addEventListener('click', () => dialog.close());
  clear(dialog);
  dialog.append(
    el('h2', { id: 'report-title' }, m.reportTitle),
    el('p', {}, m.reportIntro),
    el('label', { for: 'report-comment' }, m.reportCommentLabel),
    comment,
    el('h3', { id: 'report-preview-label' }, m.reportPreviewLabel),
    preview,
    feedback,
    el('div', { class: 'actions' }, copy, close),
  );
  dialog.addEventListener(
    'close',
    () => {
      clear(dialog);
      // Knappen kan ha försvunnit om en ny granskning startat under tiden.
      if (opener.isConnected) opener.focus();
    },
    { once: true },
  );
  dialog.showModal();
  comment.focus();
}

function showResult(result: FactCheckResult): void {
  clearButton.hidden = false;
  show(
    renderResult(result, m, {
      onCopy: (claim) => copyText(buildClipboardText(claim, result, version), m.copied),
      onReport: (claim, button) => openReportDialog(claim, result, button),
    }),
  );
  // Fokus flyttas till sammanfattningen, som då läses upp – ingen dubbel annonsering.
  announce('');
  focusById('result-summary');
}

async function run(text: string, originalLength: number): Promise<void> {
  running?.abort();
  const controller = new AbortController();
  running = controller;
  clearButton.hidden = true;

  const cancel = el('button', { type: 'button' }, m.cancel);
  cancel.addEventListener('click', () => controller.abort());
  show(
    el(
      'div',
      { class: 'running' },
      el(
        'p',
        { class: 'spinner-line', id: 'running-text', tabindex: '-1' },
        el('span', { class: 'spinner', 'aria-hidden': 'true' }),
        m.running,
      ),
      cancel,
    ),
  );
  announce(m.running);
  // Knappen som startade granskningen finns inte längre; håll fokus i vyn.
  if (document.activeElement === document.body || document.activeElement === null) focusById('running-text');

  const outcome = await runFactCheck(text, createProvider(settings), {
    language: settings.uiLanguage,
    signal: controller.signal,
    timeoutMs: settings.timeoutSeconds * 1000,
    // Texten kan redan ha kortats på vägen hit; resultatet ska ändå säga det.
    originalLength,
  });
  // En nyare granskning har tagit över – visa inte ett gammalt svar.
  if (running !== controller) return;
  running = null;

  const retry = (): void => void run(text, originalLength);
  if (outcome.ok) {
    try {
      showResult(outcome.result);
    } catch {
      // Ett fel i visningen får inte lämna en snurra som aldrig tar slut.
      showError('INTERNAL', undefined, retry);
    }
  } else if (outcome.error.code === 'ABORTED') {
    showIdle(m.cancelled);
  } else {
    showError(outcome.error.code, outcome.error.status, retry);
  }
}

function showConsent(input: PreparedInput, originalLength: number): void {
  running?.abort();
  running = null;
  clearButton.hidden = true;
  const send = el('button', { type: 'button', class: 'primary' }, m.consentSend);
  const cancel = el('button', { type: 'button' }, m.cancel);
  const total = Math.max(input.originalLength, originalLength);
  send.addEventListener('click', () => void run(input.text, total));
  cancel.addEventListener('click', () => showIdle(m.cancelled));
  show(
    el(
      'div',
      { class: 'consent', role: 'group', 'aria-labelledby': 'consent-title' },
      el('h2', { id: 'consent-title', tabindex: '-1' }, m.consentTitle),
      el('p', {}, fill(m.consentBody, { url: settings.proxyUrl })),
      el(
        'ul',
        {},
        el('li', {}, fill(m.consentWhat, { count: input.analyzedLength })),
        el('li', {}, m.consentLang),
      ),
      el('p', {}, m.consentNot),
      total > input.analyzedLength &&
        el(
          'p',
          { class: 'banner' },
          fill(m.inputTruncated, { original: total, analyzed: input.analyzedLength }),
        ),
      el('h3', {}, m.consentPreview),
      // Hela texten visas – rutan rullar – så att ingenting skickas osett.
      el(
        'blockquote',
        {
          class: 'claim-text preview',
          id: 'consent-preview',
          tabindex: '0',
          role: 'region',
          'aria-label': m.consentPreview,
        },
        input.text,
      ),
      el('div', { class: 'actions' }, send, cancel),
    ),
  );
  announce('');
  focusById('consent-title');
}

function start(rawText: string, originalLength: number): void {
  // En öppen felrapport hör till det gamla resultatet.
  if (dialog.open) dialog.close();
  const input = prepareInput(rawText);
  if (!input) {
    running?.abort();
    running = null;
    showError('EMPTY_INPUT');
    return;
  }
  // Uttrycklig bekräftelse innan något lämnar datorn.
  if (settings.providerMode === 'proxy' && settings.confirmBeforeSend) showConsent(input, originalLength);
  else void run(input.text, Math.max(input.originalLength, originalLength));
}

async function pickUp(): Promise<void> {
  const pending = await takePending(ownView, ownWindowId).catch(() => null);
  // Samma överlämning får aldrig starta två granskningar.
  if (!pending || pending.id === handledPendingId) return;
  handledPendingId = pending.id;
  start(pending.text, pending.originalLength);
}

async function init(): Promise<void> {
  settings = await loadSettings();
  m = messages(settings.uiLanguage);
  try {
    ownWindowId = (await chrome.windows.getCurrent()).id ?? null;
  } catch {
    ownWindowId = null;
  }
  applyStaticText(true);
  showIdle();

  settingsButton.addEventListener('click', openSettings);
  clearButton.addEventListener('click', () => showIdle(m.cleared));

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'session' && changes[PENDING_KEY]?.newValue !== undefined) void pickUp();
    if (area === 'local' && changes[SETTINGS_KEY]) {
      const previous = settings;
      settings = parseSettings(changes[SETTINGS_KEY].newValue);
      m = messages(settings.uiLanguage);
      applyStaticText(previous.uiLanguage !== settings.uiLanguage);
      // Bara startvyn ritas om. En bekräftelse, ett fel eller ett resultat som
      // visas ligger kvar tills användaren själv går vidare.
      if (view.querySelector('.idle')) showIdle();
    }
  });
  // Avbryt pågående granskning och släpp texten när panelen stängs.
  window.addEventListener('pagehide', () => running?.abort());

  await pickUp();
  document.body.dataset['ready'] = 'true';
}

void init();
