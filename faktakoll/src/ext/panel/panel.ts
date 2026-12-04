/**
 * Panelens styrlogik. Här – och bara här – körs en granskning, och först efter
 * att användaren själv har valt kommandot i högerklicksmenyn (och, i proxyläge,
 * bekräftat vad som skickas). Den markerade texten hålls bara i minnet.
 */
import { buildClipboardText, buildErrorReport } from '../../core/format';
import { PENDING_KEY, SETTINGS_KEY } from '../../core/limits';
import { runFactCheck } from '../../core/pipeline';
import { capLength, prepareInput, type PreparedInput } from '../../core/text';
import type { CheckedClaim, FactCheckResult, Settings } from '../../core/types';
import { fill, messages, type Messages } from '../../i18n';
import { createProvider } from '../../providers';
import { takePending, type PendingTarget } from '../pending';
import { loadSettings, parseSettings } from '../settings';
import { clear, el } from './dom';
import { initOriginSection } from './origin-ui';
import { renderError, renderIdle, renderResult, summaryText } from './render';

const view = document.getElementById('view') as HTMLElement;
const status = document.getElementById('status') as HTMLElement;
const modeLabel = document.getElementById('mode') as HTMLElement;
const modeHelp = document.getElementById('mode-help') as HTMLElement;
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
let lastResult: FactCheckResult | null = null;
let ownWindowId: number | null = null;

function announce(text: string): void {
  status.textContent = text;
}

function show(node: HTMLElement): void {
  clear(view);
  view.appendChild(node);
}

function applyStaticText(): void {
  document.documentElement.lang = settings.uiLanguage;
  document.title = m.appName;
  const demo = settings.providerMode === 'mock';
  modeLabel.textContent = demo ? m.modeDemo : m.modeProxy;
  modeLabel.dataset['mode'] = settings.providerMode;
  modeHelp.textContent = demo ? m.modeDemoExplain : '';
  modeHelp.hidden = !demo;
  settingsButton.textContent = m.settings;
  clearButton.textContent = m.clear;
  initOriginSection(originSection, m);
}

function showIdle(message?: string): void {
  lastResult = null;
  clearButton.hidden = true;
  show(renderIdle(m));
  announce(message ?? '');
}

async function copyText(text: string, okMessage: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    announce(okMessage);
  } catch {
    announce(m.copyFailed);
  }
}

function openReportDialog(claim: CheckedClaim, result: FactCheckResult, opener: HTMLButtonElement): void {
  const comment = el('textarea', { id: 'report-comment', rows: '4', maxlength: '2000' });
  const preview = el('pre', { class: 'report-preview', id: 'report-preview', tabindex: '0' });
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
        feedback.textContent = m.reportCopied;
      },
      () => {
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
  preview.setAttribute('aria-labelledby', 'report-preview-label');
  dialog.addEventListener(
    'close',
    () => {
      clear(dialog);
      opener.focus();
    },
    { once: true },
  );
  dialog.showModal();
  comment.focus();
}

function showResult(result: FactCheckResult): void {
  lastResult = result;
  clearButton.hidden = false;
  show(
    renderResult(result, m, {
      onCopy: (claim) => void copyText(buildClipboardText(claim, result, version), m.copied),
      onReport: (claim, button) => openReportDialog(claim, result, button),
    }),
  );
  announce(summaryText(result, m));
  document.getElementById('result-summary')?.focus();
}

async function run(text: string, originalLength: number): Promise<void> {
  running?.abort();
  const controller = new AbortController();
  running = controller;
  lastResult = null;
  clearButton.hidden = true;

  const cancel = el('button', { type: 'button' }, m.cancel);
  cancel.addEventListener('click', () => controller.abort());
  show(
    el(
      'div',
      { class: 'running' },
      el('p', { class: 'spinner-line' }, el('span', { class: 'spinner', 'aria-hidden': 'true' }), m.running),
      cancel,
    ),
  );
  announce(m.running);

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

  if (outcome.ok) {
    showResult(outcome.result);
  } else if (outcome.error.code === 'ABORTED') {
    showIdle(m.cancelled);
  } else {
    show(renderError(outcome.error.code, outcome.error.status, m));
    announce(m.errorTitle);
  }
}

function showConsent(input: PreparedInput, originalLength: number): void {
  running?.abort();
  running = null;
  lastResult = null;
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
      el('blockquote', { class: 'claim-text preview' }, capLength(input.text, 600)),
      el('div', { class: 'actions' }, send, cancel),
    ),
  );
  announce(m.consentTitle);
  document.getElementById('consent-title')?.focus();
}

function start(rawText: string, originalLength: number): void {
  const input = prepareInput(rawText);
  if (!input) {
    running?.abort();
    running = null;
    show(renderError('EMPTY_INPUT', undefined, m));
    announce(m.errorTitle);
    return;
  }
  // Uttrycklig bekräftelse innan något lämnar datorn.
  if (settings.providerMode === 'proxy' && settings.confirmBeforeSend) showConsent(input, originalLength);
  else void run(input.text, Math.max(input.originalLength, originalLength));
}

async function pickUp(): Promise<void> {
  const pending = await takePending(ownView, ownWindowId).catch(() => null);
  if (pending) start(pending.text, pending.originalLength);
}

async function init(): Promise<void> {
  settings = await loadSettings();
  m = messages(settings.uiLanguage);
  try {
    ownWindowId = (await chrome.windows.getCurrent()).id ?? null;
  } catch {
    ownWindowId = null;
  }
  applyStaticText();
  showIdle();

  settingsButton.addEventListener('click', () => void chrome.runtime.openOptionsPage());
  clearButton.addEventListener('click', () => showIdle(m.cleared));

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'session' && changes[PENDING_KEY]?.newValue !== undefined) void pickUp();
    if (area === 'local' && changes[SETTINGS_KEY]) {
      settings = parseSettings(changes[SETTINGS_KEY].newValue);
      m = messages(settings.uiLanguage);
      applyStaticText();
      if (running === null && lastResult === null) showIdle();
    }
  });
  // Avbryt pågående granskning och släpp texten när panelen stängs.
  window.addEventListener('pagehide', () => running?.abort());

  await pickUp();
  document.body.dataset['ready'] = 'true';
}

void init();
