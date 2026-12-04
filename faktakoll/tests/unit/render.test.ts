// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildClipboardText,
  buildErrorReport,
  confidenceReasonText,
  explanationText,
  sourceKindText,
} from '../../src/core/format';
import { runFactCheck } from '../../src/core/pipeline';
import type { FactCheckResult } from '../../src/core/types';
import { el, externalLink } from '../../src/ext/panel/dom';
import { renderError, renderIdle, renderResult } from '../../src/ext/panel/render';
import { fill, messages } from '../../src/i18n';
import { MockProvider } from '../../src/providers/mock/mock-provider';
import { claim, fixedProvider, now, response, source } from '../helpers/builders';
import { MULTI_SV, SV, XSS_PAYLOADS } from '../fixtures/samples';

const m = messages('sv');
const handlers = { onCopy: vi.fn(), onReport: vi.fn() };

async function resultFor(data: unknown): Promise<FactCheckResult> {
  const outcome = await runFactCheck(SV.correct, fixedProvider(data), { language: 'sv', now });
  if (!outcome.ok) throw new Error(outcome.error.code);
  return outcome.result;
}
async function mockResult(text: string): Promise<FactCheckResult> {
  const outcome = await runFactCheck(text, new MockProvider({ delayMs: 0, now }), { language: 'sv', now });
  if (!outcome.ok) throw new Error(outcome.error.code);
  return outcome.result;
}
function mount(node: HTMLElement): HTMLElement {
  document.body.replaceChildren(node);
  return node;
}

beforeEach(() => {
  handlers.onCopy.mockReset();
  handlers.onCopy.mockResolvedValue(true);
  handlers.onReport.mockReset();
  delete (window as unknown as Record<string, unknown>)['__xss'];
});

describe('el() och externalLink() – enda vägen till DOM', () => {
  it('sätter text som textnoder, aldrig som HTML', () => {
    const node = el('p', {}, '<b>fet</b><script>window.__xss=1</script>');
    expect(node.children).toHaveLength(0);
    expect(node.textContent).toBe('<b>fet</b><script>window.__xss=1</script>');
  });

  it.each(['onclick', 'onerror', 'ONLOAD', 'href', 'src', 'srcdoc', 'style', 'action', 'formaction'])(
    'vägrar attributet %s',
    (name) => {
      expect(() => el('div', { [name]: 'x' })).toThrow(/otillåtet attribut/);
    },
  );

  it('skapar bara länkar för http(s) och alltid utan opener och referrer', () => {
    const link = externalLink('https://example.org/sida', 'Titel', '(öppnas i ny flik)');
    expect(link?.getAttribute('href')).toBe('https://example.org/sida');
    expect(link?.target).toBe('_blank');
    expect(link?.rel).toBe('noopener noreferrer nofollow');
    expect(link?.referrerPolicy).toBe('no-referrer');
    for (const bad of [
      'javascript:alert(1)',
      'data:text/html,x',
      'file:///etc/passwd',
      'chrome://settings',
      '//example.org',
      '',
    ]) {
      expect(externalLink(bad, 'x', 'y')).toBeNull();
    }
  });
});

describe('faktarutan innehåller alla delar', () => {
  it('visar påstående, bedömning, förklaring, stöd, invändningar, osäkerheter, källor, säkerhet, knappar och förbehåll', async () => {
    const root = mount(renderResult(await mockResult(SV.partlyCorrect), m, handlers));
    const article = root.querySelector('article.claim') as HTMLElement;
    expect(article.querySelector('.claim-text')?.textContent).toBe(SV.partlyCorrect); // 1
    expect(article.querySelector('.verdict-badge')?.textContent).toContain('DELVIS BELAGT'); // 2
    expect(article.querySelector('.explanation')?.textContent?.length).toBeGreaterThan(20); // 3
    const headings = [...article.querySelectorAll('h3')].map((h) => h.textContent);
    expect(headings).toEqual(
      expect.arrayContaining([m.labelFor, m.labelAgainst, m.labelUncertain, m.labelSources]),
    ); // 4–7
    expect(article.querySelector('.confidence')?.textContent).toMatch(
      new RegExp(`^${m.labelConfidence}: Medel – \\S+`),
    ); // 8
    const buttons = [...article.querySelectorAll('button')].map((b) => b.textContent);
    expect(buttons).toEqual(['Visa mer', 'Kopiera faktaruta', 'Rapportera fel']); // 9–11
    expect(root.querySelector('.disclaimer')?.textContent).toMatch(/maskin/i); // 12
    expect(root.querySelector('.disclaimer')?.textContent).toMatch(/kontrollera/i);
    expect(root.querySelector('#result-summary')?.textContent).toContain('2026-12-04'); // när kontrollen gjordes
    expect(root.querySelector('.banner-demo')?.textContent).toMatch(/syntet/i);
  });

  it('varje källa har titel, utgivare, datum, direktlänk, värdnamn och hämtningstid', async () => {
    const root = mount(renderResult(await mockResult(SV.correct), m, handlers));
    const sources = [...root.querySelectorAll('li.source')];
    expect(sources).toHaveLength(2);
    for (const item of sources) {
      const link = item.querySelector('a') as HTMLAnchorElement;
      expect(link.href).toMatch(/^https:\/\/example\.(org|com|net)\//);
      expect(link.target).toBe('_blank');
      expect(link.rel).toContain('noopener');
      expect(link.textContent?.length).toBeGreaterThan(5);
      expect(item.querySelector('.source-host')?.textContent).toMatch(/^\(example\.(org|com|net)\)$/);
      const meta = item.querySelector('.source-meta')?.textContent ?? '';
      expect(meta).toMatch(/publicerad \d{4}-\d{2}-\d{2}/i);
      expect(meta).toMatch(/hämtad \d{4}-\d{2}-\d{2} \d{2}:\d{2}/i);
    }
  });

  it('källa utan datum och källa som inte kunde öppnas visas som sådana', async () => {
    const undated = mount(renderResult(await mockResult(SV.undatedSource), m, handlers));
    expect(undated.textContent).toContain(m.noDate);
    const unavailable = mount(renderResult(await mockResult(SV.unavailableSource), m, handlers));
    const item = unavailable.querySelector('li.source-unavailable') as HTMLElement;
    expect(item.querySelector('.source-flag')?.textContent).toContain(m.unavailable);
    // En oläst källa får varken källtyp, roll, hållning eller citat.
    expect(item.querySelector('.source-more')).toBeNull();
    expect(item.querySelector('q')).toBeNull();
  });

  it('flera påståenden redovisas var för sig med egna rubriker', async () => {
    const root = mount(renderResult(await mockResult(MULTI_SV), m, handlers));
    const articles = [...root.querySelectorAll('article.claim')];
    expect(articles).toHaveLength(4);
    expect(articles.map((a) => a.querySelector('h2')?.textContent)).toEqual([
      'Uttalande 1 av 4',
      'Uttalande 2 av 4',
      'Uttalande 3 av 4',
      'Uttalande 4 av 4',
    ]);
    expect(new Set(articles.map((a) => a.getAttribute('aria-labelledby'))).size).toBe(4);
    for (const article of articles)
      expect(document.getElementById(article.getAttribute('aria-labelledby') ?? '')).not.toBeNull();
  });

  it('en sänkt etikett redovisas öppet tillsammans med skälet', async () => {
    const root = mount(renderResult(await resultFor(response([claim({ sources: [] })])), m, handlers));
    expect(root.querySelector('.verdict-badge')?.textContent).toContain('OTILLRÄCKLIGT UNDERLAG');
    expect(root.querySelector('.adjusted')?.textContent).toContain('BELAGT');
    expect(root.textContent).toContain(m.systemNote.NO_USABLE_SOURCES);
  });

  it('"Visa mer" växlar detaljerna och anger tillståndet för skärmläsare', async () => {
    const root = mount(renderResult(await mockResult(SV.correct), m, handlers));
    const toggle = root.querySelector('button[aria-expanded]') as HTMLButtonElement;
    const more = document.getElementById(toggle.getAttribute('aria-controls') ?? '') as HTMLElement;
    const extras = [...root.querySelectorAll<HTMLElement>('[data-more]')];
    expect(more.hidden).toBe(true);
    expect(extras.every((node) => node.hidden)).toBe(true);
    toggle.click();
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(toggle.textContent).toBe('Visa mindre');
    expect(more.hidden).toBe(false);
    expect(extras.every((node) => !node.hidden)).toBe(true);
    expect(root.querySelector('q.source-quote')?.textContent?.length).toBeGreaterThan(10);
    toggle.click();
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(more.hidden).toBe(true);
  });

  it('knapparna anropar rätt hanterare med rätt påstående', async () => {
    const result = await mockResult(MULTI_SV);
    const root = mount(renderResult(result, m, handlers));
    const second = root.querySelectorAll('article.claim')[1] as HTMLElement;
    const [, copy, report] = [...second.querySelectorAll('button')];
    copy?.click();
    report?.click();
    expect(handlers.onCopy).toHaveBeenCalledWith(result.claims[1]);
    expect(handlers.onReport).toHaveBeenCalledWith(result.claims[1], report);
    // Knapparna heter likadant i varje faktaruta; rubriken säger vilken de hör till.
    for (const button of second.querySelectorAll('button'))
      expect(button.getAttribute('aria-describedby')).toBe(second.getAttribute('aria-labelledby'));
  });

  it('kopieringen kvitteras synligt – både när den lyckas och när den misslyckas', async () => {
    const result = await mockResult(SV.correct);
    for (const [ok, text] of [
      [true, m.copied],
      [false, m.copyFailed],
    ] as const) {
      const root = mount(
        renderResult(result, m, { onCopy: () => Promise.resolve(ok), onReport: () => undefined }),
      );
      const feedback = root.querySelector('.action-feedback') as HTMLElement;
      expect(feedback.textContent).toBe('');
      [...root.querySelectorAll('button')].find((b) => b.textContent === m.copy)?.click();
      await Promise.resolve();
      await Promise.resolve();
      expect(feedback.textContent).toBe(text);
      expect(feedback.classList.contains('feedback-error')).toBe(!ok);
    }
  });

  it('att resultatet är maskinellt framtaget står överst och intill varje bedömning', async () => {
    const result = await mockResult(MULTI_SV);
    const root = mount(renderResult(result, m, handlers));
    // Resultatet märks med sitt eget språk, även om gränssnittet har ett annat.
    expect(root.getAttribute('lang')).toBe('sv');
    const banner = root.querySelector('.banner-machine');
    expect(banner?.textContent).toBe(m.machineNotice);
    // Meddelandet kommer före den första faktarutan.
    const first = root.querySelector('article');
    expect(banner && first && banner.compareDocumentPosition(first) & 4).toBeTruthy();
    for (const article of root.querySelectorAll('article')) {
      const help = article.querySelector('.verdict-help');
      expect(help?.textContent).toContain(m.machineBadge);
      // Hjälptexten står direkt efter bedömningen, inte gömd under "Visa mer".
      expect(help?.closest('.more')).toBeNull();
    }
  });

  it('varje källa visar källtyp och hållning – och att hållningen är maskinens läsning', async () => {
    const result = await mockResult(SV.partlyCorrect);
    const root = mount(renderResult(result, m, handlers));
    const items = [...root.querySelectorAll('.sources li')];
    expect(items.length).toBeGreaterThan(0);
    for (const [index, item] of items.entries()) {
      const source = result.claims[0]!.sources[index]!;
      expect(item.textContent).toContain(sourceKindText(source, m));
    }
    const opened = result.claims[0]!.sources.find((entry) => entry.accessStatus === 'OPPNAD')!;
    expect(sourceKindText(opened, m)).toContain(m.stanceCaveat);
    expect(sourceKindText({ ...opened, carrying: false }, m)).toContain(m.notCarrying);
    expect(sourceKindText({ ...opened, userGenerated: true }, m)).toContain(m.userGenerated);
    expect(sourceKindText({ ...opened, accessStatus: 'EJ_TILLGANGLIG' }, m)).toBe(m.unavailable);
  });

  it('när en kontroll har ändrat bedömningen visas kontrollens skäl – aldrig leverantörens gamla text', async () => {
    const adjusted = (await resultFor(response([claim({ sources: [source({ tier: 'JOURNALISTIK' })] })])))
      .claims[0]!;
    expect(adjusted.verdict).toBe('OBESTYRKT');
    expect(explanationText(adjusted, m)).toBe(m.adjustedExplanation);
    expect(confidenceReasonText(adjusted, m)).toBe(m.systemNote.NOT_CORROBORATED);
    const rejected = (await resultFor(response([claim({ explanation: 'Avsändaren är en lögnare.' })])))
      .claims[0]!;
    expect(explanationText(rejected, m)).toBe(m.rejectedExplanation);
    expect(confidenceReasonText(rejected, m)).toBe(m.systemNote.PERSONAL_JUDGEMENT_REJECTED);
    // Utan någon kontroll att hänvisa till sägs det rent ut att motivering saknas.
    expect(confidenceReasonText({ ...adjusted, systemNotes: [] }, m)).toBe(m.noReason);
    const root = mount(
      renderResult(
        await resultFor(response([claim({ sources: [source({ tier: 'JOURNALISTIK' })] })])),
        m,
        handlers,
      ),
    );
    expect(root.textContent).toContain(m.adjustedExplanation);
    expect(root.textContent).not.toContain('Källorna anger samma uppgift som påståendet.');
  });

  it('felvyn erbjuder att försöka igen och att öppna inställningarna', () => {
    const onRetry = vi.fn();
    const onSettings = vi.fn();
    const error = mount(renderError('NETWORK', undefined, m, { onRetry, onSettings }));
    const title = error.querySelector('#error-title');
    expect(title?.getAttribute('tabindex')).toBe('-1');
    const [retry, settings] = [...error.querySelectorAll('button')];
    expect(retry?.textContent).toBe(m.retry);
    expect(settings?.textContent).toBe(m.settings);
    retry?.click();
    settings?.click();
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(onSettings).toHaveBeenCalledTimes(1);
    // Utan något att försöka igen med (t.ex. tom markering) visas bara inställningarna.
    const only = mount(renderError('EMPTY_INPUT', undefined, m, { onSettings }));
    expect([...only.querySelectorAll('button')].map((button) => button.textContent)).toEqual([m.settings]);
  });

  it('viloläget talar om vilket läge som är aktivt', () => {
    const idle = mount(renderIdle(m, m.modeProxy));
    expect(idle.querySelector('#mode-help')?.textContent).toBe(m.modeProxy);
    expect(idle.querySelector('#idle-title')?.getAttribute('tabindex')).toBe('-1');
    expect(mount(renderIdle(m)).querySelector('#mode-help')).toBeNull();
  });

  it('fel- och viloläge', () => {
    const error = mount(renderError('NETWORK', undefined, m));
    expect(error.getAttribute('role')).toBe('alert');
    expect(error.textContent).toContain(m.error.NETWORK);
    expect(mount(renderError('HTTP_ERROR', 502, m)).textContent).toContain('502');
    expect(mount(renderIdle(m)).textContent).toContain('Faktagranska markerad text');
  });
});

describe('XSS: opålitligt innehåll kan aldrig bli uppmärkning eller kod', () => {
  it.each(XSS_PAYLOADS)('skadlig text i alla fält visas som ren text: %s', async (payload) => {
    const hostile = response(
      [
        claim({
          claim: payload,
          explanation: payload,
          supporting: [payload],
          contradicting: [payload],
          uncertainties: [payload],
          confidenceReason: payload,
          details: payload,
          sources: [
            source({ title: payload, publisher: payload, quote: payload }),
            source({ title: payload, publisher: payload, url: payload }),
            source({ title: `två ${payload}`, publisher: `utg ${payload}` }),
          ],
        }),
      ],
      {
        provider: { id: payload.slice(0, 50), name: payload.slice(0, 80), synthetic: false },
        notes: [payload],
      },
    );
    const result = await resultFor(hostile);
    const root = mount(renderResult(result, m, handlers));
    root.querySelector<HTMLButtonElement>('button[aria-expanded]')?.click();

    // Inga element som kan köra kod eller ladda resurser har uppstått.
    expect(
      root.querySelectorAll('script, img, svg, iframe, object, embed, style, link, form, input, base, meta'),
    ).toHaveLength(0);
    // Inga händelseattribut och inga inline-stilar.
    for (const node of root.querySelectorAll('*')) {
      for (const attribute of node.attributes) {
        expect(attribute.name.startsWith('on')).toBe(false);
        expect(['style', 'srcdoc', 'src']).not.toContain(attribute.name);
      }
    }
    // Alla länkar är http(s) och pekar på källor – aldrig javascript: eller data:.
    for (const link of root.querySelectorAll('a')) {
      expect(link.protocol).toMatch(/^https?:$/);
      expect(link.rel).toContain('noopener');
    }
    expect((window as unknown as Record<string, unknown>)['__xss']).toBeUndefined();
    // Texten finns kvar – som text.
    expect(root.querySelector('.claim-text')?.textContent).toBe(payload);
    expect(root.querySelector('.claim-text')?.children).toHaveLength(0);
  });

  it('en källa med javascript:-adress visas aldrig, varken som länk eller text', async () => {
    const result = await resultFor(
      response([
        claim({
          sources: [source(), source({ url: 'javascript:alert(document.domain)', title: 'Lockande titel' })],
        }),
      ]),
    );
    const root = mount(renderResult(result, m, handlers));
    expect(root.querySelectorAll('li.source')).toHaveLength(1);
    expect(root.textContent).not.toContain('Lockande titel');
    expect(root.textContent).toContain(m.systemNote.INVALID_SOURCE_REMOVED.slice(0, 20));
  });

  it('länktexten kan inte dölja målet: värdnamnet visas alltid bredvid', async () => {
    const result = await resultFor(
      response([
        claim({
          sources: [
            source({ title: 'riksdagen.se – officiellt protokoll', url: 'https://evil.example/fejk' }),
            source(),
          ],
        }),
      ]),
    );
    const root = mount(renderResult(result, m, handlers));
    const item = [...root.querySelectorAll('li.source')].find((node) =>
      node.textContent?.includes('riksdagen.se'),
    ) as HTMLElement;
    expect(item.querySelector('.source-host')?.textContent).toBe('(evil.example)');
  });
});

describe('kopiera faktaruta och rapportera fel', () => {
  it('den kopierade texten innehåller alla delar, tidpunkten och förbehållet', async () => {
    const result = await mockResult(SV.partlyCorrect);
    const text = buildClipboardText(result.claims[0]!, result, '0.1.0');
    for (const expected of [
      SV.partlyCorrect,
      'DELVIS BELAGT',
      `${m.labelConfidence}: Medel – `,
      m.labelFor,
      m.labelAgainst,
      m.labelUncertain,
      m.labelSources,
      'https://example.',
      fill(m.checkedAt, { time: '2026-12-04 ' }).trim(),
      m.disclaimer,
      m.syntheticTag,
      '0.1.0',
    ]) {
      expect(text).toContain(expected);
    }
    // Ren text: ingen HTML.
    expect(text).not.toMatch(/<\/?[a-z][^>]*>/i);
  });

  it('den kopierade texten anger för varje källa värdnamn, källtyp och hållning', async () => {
    const result = await mockResult(SV.partlyCorrect);
    const copied = buildClipboardText(result.claims[0]!, result, '0.1.0');
    for (const entry of result.claims[0]!.sources) {
      expect(copied).toContain(`, ${entry.hostname} (`);
      expect(copied).toContain(`[${sourceKindText(entry, m)}]`);
      expect(copied).toContain(entry.url);
    }
  });

  it('en tom lista över invändningar får inte dölja att en källa talar emot', async () => {
    const result = await resultFor(
      response([
        claim({
          verdict: 'OBESTYRKT',
          confidence: 'MEDEL',
          contradicting: [],
          sources: [source(), source({ stance: 'MOTSAGER' })],
        }),
      ]),
    );
    const copied = buildClipboardText(result.claims[0]!, result, '0.1.0');
    const against = copied.slice(
      copied.indexOf(`${m.labelAgainst}:`),
      copied.indexOf(`${m.labelUncertain}:`),
    );
    expect(against).toContain(m.seeSources);
    expect(against).not.toContain(m.noneListed);
    // Utan någon sådan källa står det som förut att inget är angivet.
    const plain = await resultFor(response([claim({ contradicting: [] })]));
    const plainText = buildClipboardText(plain.claims[0]!, plain, '0.1.0');
    expect(
      plainText.slice(plainText.indexOf(`${m.labelAgainst}:`), plainText.indexOf(`${m.labelUncertain}:`)),
    ).toContain(m.noneListed);
  });

  it('kopierad text för påstående utan källor säger det uttryckligen', async () => {
    const result = await mockResult(SV.unknown);
    const text = buildClipboardText(result.claims[0]!, result, '0.1.0');
    expect(text).toContain('OTILLRÄCKLIGT UNDERLAG');
    expect(text).toContain(m.noSources);
  });

  it('felrapporten innehåller bara det användaren ser – och skickas inte av sig själv', async () => {
    const result = await mockResult(SV.correct);
    const report = buildErrorReport(
      result.claims[0]!,
      result,
      '0.1.0',
      '  Siffran gäller 2022, inte 2023.  ',
    );
    expect(report).toContain(SV.correct);
    expect(report).toContain('Siffran gäller 2022, inte 2023.');
    // Att uppgifterna är syntetiska står på rapportens språk, inte hårdkodat.
    expect(report).toContain('Provider: mock');
    expect(report).toContain(m.syntheticTag);
    expect(buildErrorReport(result.claims[0]!, result, '0.1.0', '   ')).toContain(m.reportNoComment);
  });
});
