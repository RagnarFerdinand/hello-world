/**
 * Experimentell, fristående funktion: läser ursprungsinformation ur en bildfil
 * som användaren själv väljer. Filen läses lokalt, visas inte, sparas inte och
 * skickas ingenstans. Resultatet påverkar aldrig faktabedömningen.
 */
import { capLength, cleanInline } from '../../core/text';
import { fill, type Messages } from '../../i18n';
import { assessTextOrigin } from '../../origin/assess';
import { assessImage, MAX_IMAGE_BYTES } from '../../origin/metadata';
import type { OriginAssessment } from '../../origin/types';
import { clear, el } from './dom';

function renderAssessment(assessment: OriginAssessment, m: Messages): HTMLElement {
  return el(
    'div',
    { class: 'origin-result' },
    el('h3', {}, m.originResult),
    el(
      'p',
      {},
      el(
        'span',
        { class: 'verdict-badge', 'data-origin': assessment.verdict },
        m.originVerdict[assessment.verdict],
      ),
    ),
    el('p', { class: 'muted' }, m.originVerdictHelp[assessment.verdict]),
    el('h3', {}, m.originSignals),
    assessment.signals.length === 0
      ? el('p', { class: 'muted' }, m.originNoSignals)
      : el(
          'ul',
          {},
          ...assessment.signals.map((signal) =>
            el(
              'li',
              {},
              fill(m.originSignal[signal.code] ?? signal.code, { where: signal.where, issuer: signal.where }),
            ),
          ),
        ),
  );
}

export function initOriginSection(container: HTMLElement, m: Messages): void {
  const output = el('div', { id: 'origin-output', role: 'status', 'aria-live': 'polite' });
  const input = el('input', {
    type: 'file',
    id: 'origin-file',
    accept: 'image/jpeg,image/png,image/webp',
    'aria-describedby': 'origin-file-help',
  });

  input.addEventListener('change', () => {
    const file = input.files?.[0];
    clear(output);
    if (!file) return;
    // Filväljaren töms efteråt, så filnamnet skrivs ut bredvid resultatet.
    const fileLine = el(
      'p',
      { class: 'muted' },
      fill(m.originFile, { name: capLength(cleanInline(file.name), 120) }),
    );
    if (file.size > MAX_IMAGE_BYTES) {
      output.appendChild(
        el('p', { class: 'error' }, fill(m.originTooLarge, { max: MAX_IMAGE_BYTES / (1024 * 1024) })),
      );
      return;
    }
    void file
      .arrayBuffer()
      .then((buffer) => assessImage(new Uint8Array(buffer)))
      .then(({ format, assessment }) => {
        clear(output);
        output.append(
          fileLine,
          format === null
            ? el('p', { class: 'error' }, m.originUnsupported)
            : renderAssessment(assessment, m),
        );
      })
      .catch(() => {
        clear(output);
        output.appendChild(el('p', { class: 'error' }, m.originUnsupported));
      })
      .finally(() => {
        // Släpp filreferensen direkt.
        input.value = '';
      });
  });

  clear(container);
  container.appendChild(
    el(
      'details',
      { class: 'origin' },
      el('summary', {}, m.originTitle, ' ', el('span', { class: 'tag-experimental' }, m.originExperimental)),
      el('p', {}, m.originIntro),
      el('p', { class: 'muted' }, m.originSeparate),
      el('label', { for: 'origin-file' }, m.originPick),
      input,
      el('p', { class: 'muted', id: 'origin-file-help' }, m.originPickHelp),
      output,
      el('h3', {}, m.originCaveatsTitle),
      el('ul', {}, ...m.originCaveats.map((caveat) => el('li', {}, caveat))),
      el(
        'p',
        { class: 'muted' },
        m.originTextNote,
        ' ',
        el('strong', { id: 'origin-text-verdict' }, m.originVerdict[assessTextOrigin().verdict]),
      ),
    ),
  );
}
