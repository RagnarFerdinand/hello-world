import { LIMITS } from '../../core/limits';
import { HealthSchema, validate } from '../../core/schema';
import { capLength, cleanInline } from '../../core/text';
import type { Settings } from '../../core/types';
import { parseLoopbackOrigin } from '../../core/url';
import { fill, messages, type Messages } from '../../i18n';
import { el } from '../panel/dom';
import { DEFAULT_SETTINGS, loadSettings, saveSettings } from '../settings';

const byId = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

const form = byId<HTMLFormElement>('form');
const modeMock = byId<HTMLInputElement>('mode-mock');
const modeProxy = byId<HTMLInputElement>('mode-proxy');
const proxyFields = byId<HTMLFieldSetElement>('proxy-fields');
const proxyUrl = byId<HTMLInputElement>('proxyUrl');
const confirmBeforeSend = byId<HTMLInputElement>('confirmBeforeSend');
const timeoutSeconds = byId<HTMLInputElement>('timeoutSeconds');
const display = byId<HTMLSelectElement>('display');
const uiLanguage = byId<HTMLSelectElement>('uiLanguage');
const saveResult = byId('save-result');
const testResult = byId('test-result');

let m: Messages = messages('sv');

function setText(id: string, text: string): void {
  byId(id).textContent = text;
}

function applyText(language: Settings['uiLanguage']): void {
  m = messages(language);
  document.documentElement.lang = language;
  document.title = m.optTitle;
  setText('title', m.optTitle);
  setText('legend-mode', m.optMode);
  setText('label-mode-mock', m.optModeMock);
  setText('mode-mock-help', m.optModeMockHelp);
  setText('label-mode-proxy', m.optModeProxy);
  setText('mode-proxy-help', m.optModeProxyHelp);
  setText('legend-proxy', m.optModeProxy);
  setText('label-proxyUrl', m.optProxyUrl);
  setText('proxyUrl-help', m.optProxyUrlHelp);
  setText('test', m.optTest);
  setText('label-confirm', m.optConfirm);
  setText('confirm-help', m.optConfirmHelp);
  setText('label-timeout', m.optTimeout);
  setText('label-origin', m.optExtensionId);
  setText('origin-help', m.optExtensionIdHelp);
  setText('legend-display', m.optDisplay);
  setText('label-display', m.optDisplay);
  setText('opt-sidepanel', m.optDisplayPanel);
  setText('opt-window', m.optDisplayWindow);
  setText('label-language', m.optLanguage);
  setText('save', m.optSave);
  setText('reset', m.optReset);
  setText('privacy-title', m.optPrivacyTitle);
  byId('privacy-list').replaceChildren(...m.optPrivacy.map((line) => el('li', {}, line)));
}

function fillForm(settings: Settings): void {
  modeMock.checked = settings.providerMode === 'mock';
  modeProxy.checked = settings.providerMode === 'proxy';
  proxyUrl.value = settings.proxyUrl;
  confirmBeforeSend.checked = settings.confirmBeforeSend;
  timeoutSeconds.value = String(settings.timeoutSeconds);
  display.value = settings.display;
  uiLanguage.value = settings.uiLanguage;
  proxyFields.disabled = settings.providerMode !== 'proxy';
}

function setError(input: HTMLInputElement, errorId: string, message: string): void {
  setText(errorId, message);
  input.setAttribute('aria-invalid', message === '' ? 'false' : 'true');
}

/** Läser formuläret. Returnerar null och visar fel om något värde är ogiltigt. */
function readForm(): Settings | null {
  const proxyMode = modeProxy.checked;
  let valid = true;

  const origin = parseLoopbackOrigin(proxyUrl.value.trim());
  if (!origin && proxyMode) {
    setError(proxyUrl, 'proxyUrl-error', m.optProxyUrlInvalid);
    valid = false;
  } else setError(proxyUrl, 'proxyUrl-error', '');

  const timeout = Number(timeoutSeconds.value);
  const timeoutOk =
    Number.isInteger(timeout) && timeout >= LIMITS.minTimeoutSeconds && timeout <= LIMITS.maxTimeoutSeconds;
  if (!timeoutOk && proxyMode) {
    setError(
      timeoutSeconds,
      'timeout-error',
      fill(m.optTimeoutInvalid, { min: LIMITS.minTimeoutSeconds, max: LIMITS.maxTimeoutSeconds }),
    );
    valid = false;
  } else setError(timeoutSeconds, 'timeout-error', '');

  if (!valid) return null;
  return {
    providerMode: proxyMode ? 'proxy' : 'mock',
    proxyUrl: origin ?? DEFAULT_SETTINGS.proxyUrl,
    confirmBeforeSend: confirmBeforeSend.checked,
    timeoutSeconds: timeoutOk ? timeout : DEFAULT_SETTINGS.timeoutSeconds,
    display: display.value === 'window' ? 'window' : 'sidepanel',
    uiLanguage: uiLanguage.value === 'en' ? 'en' : 'sv',
  };
}

/** Kontrollerar att proxyn svarar. Skickar ingen användardata – bara GET /v1/health. */
async function testConnection(): Promise<void> {
  testResult.textContent = '';
  const origin = parseLoopbackOrigin(proxyUrl.value.trim());
  if (!origin) {
    setError(proxyUrl, 'proxyUrl-error', m.optProxyUrlInvalid);
    return;
  }
  setError(proxyUrl, 'proxyUrl-error', '');
  try {
    const response = await fetch(`${origin}/v1/health`, {
      method: 'GET',
      credentials: 'omit',
      cache: 'no-store',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
      signal: AbortSignal.timeout(5000),
    });
    if (response.status === 403) {
      // Proxyn finns men känner inte igen tillägget – det vanligaste felet första gången.
      testResult.textContent = m.optTestForbidden;
      return;
    }
    const health = validate(HealthSchema, await response.json());
    if (!response.ok || !health) throw new Error('health');
    testResult.textContent = fill(m.optTestOk, { backend: capLength(cleanInline(health.backend), 60) });
  } catch {
    testResult.textContent = m.optTestFail;
  }
}

async function init(): Promise<void> {
  const settings = await loadSettings();
  applyText(settings.uiLanguage);
  fillForm(settings);
  setText('extension-origin', new URL(chrome.runtime.getURL('')).origin);

  for (const radio of [modeMock, modeProxy]) {
    radio.addEventListener('change', () => {
      proxyFields.disabled = !modeProxy.checked;
    });
  }
  byId('test').addEventListener('click', () => void testConnection());
  const saveFailed = (): void => {
    saveResult.textContent = m.optSaveFailed;
  };
  byId('reset').addEventListener('click', () => {
    saveSettings(DEFAULT_SETTINGS).then(() => {
      applyText(DEFAULT_SETTINGS.uiLanguage);
      fillForm(DEFAULT_SETTINGS);
      // Gamla felmeddelanden gäller inte de återställda värdena.
      setError(proxyUrl, 'proxyUrl-error', '');
      setError(timeoutSeconds, 'timeout-error', '');
      testResult.textContent = '';
      saveResult.textContent = m.optResetDone;
    }, saveFailed);
  });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    saveResult.textContent = '';
    const next = readForm();
    if (!next) {
      form.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
      return;
    }
    saveSettings(next).then(() => {
      applyText(next.uiLanguage);
      fillForm(next);
      saveResult.textContent = m.optSaved;
    }, saveFailed);
  });
  document.body.dataset['ready'] = 'true';
}

void init();
