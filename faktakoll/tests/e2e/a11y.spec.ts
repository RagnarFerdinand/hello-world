import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { MULTI_SV, SV } from '../fixtures/samples';
import { jpeg, xmp } from '../helpers/images';
import { startServer } from '../helpers/http';
import { discovery, fakeBackend } from '../helpers/proxy-fakes';
import { claims, expect, factCheck, openExtensionPage, setSettings, sv, test } from './fixtures';

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'];

/** Fäller ut "Visa mer" i alla faktarutor. */
async function expandAll(page: Page): Promise<void> {
  const collapsed = page.getByRole('button', { name: sv.showMore, exact: true });
  // Knappen byter namn när den används, så ta alltid den första som återstår.
  for (let guard = 0; guard < 50 && (await collapsed.count()) > 0; guard += 1)
    await collapsed.first().click();
  await expect(collapsed).toHaveCount(0);
}

/** Kör axe och returnerar överträdelserna i läsbar form. */
async function violations(page: Page): Promise<string[]> {
  const results = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  return results.violations.map(
    (violation) =>
      `${violation.id} (${violation.impact ?? '?'}): ${violation.nodes.map((node) => node.target.join(' ')).join(', ')}`,
  );
}

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`automatisk tillgänglighetskontroll (axe, ${scheme})`, () => {
    test.beforeEach(async ({ context }) => {
      context.on('page', (page) => void page.emulateMedia({ colorScheme: scheme }).catch(() => undefined));
    });

    test('panelen: tom, ett resultat, utfällt resultat och flera påståenden', async ({
      context,
      extensionId,
    }) => {
      const idle = await openExtensionPage(context, extensionId, 'panel.html?view=window');
      await idle.emulateMedia({ colorScheme: scheme });
      expect(await violations(idle)).toEqual([]);
      await idle.close();

      const panel = await factCheck(context, SV.correct);
      await panel.emulateMedia({ colorScheme: scheme });
      await expect(claims(panel)).toHaveCount(1);
      expect(await violations(panel)).toEqual([]);
      await claims(panel).first().getByRole('button', { name: sv.showMore }).click();
      expect(await violations(panel)).toEqual([]);

      // Alla etiketter och källägen på en gång.
      await factCheck(
        context,
        [
          MULTI_SV,
          SV.false,
          SV.partlyCorrect,
          SV.contested,
          SV.unknown,
          SV.unavailableSource,
          SV.undatedSource,
          SV.satire,
        ].join(' '),
      );
      await expect(claims(panel).nth(5)).toBeVisible();
      await expandAll(panel);
      await expect(panel.getByRole('button', { name: sv.showLess })).toHaveCount(await claims(panel).count());
      expect(await violations(panel)).toEqual([]);
    });

    test('panelen: samtyckesvy, pågående granskning, fel och felrapport', async ({
      context,
      startProxy,
      guard,
    }) => {
      guard.allow(/Failed to load resource|net::ERR/);
      let release: () => void = () => undefined;
      const gate = new Promise<void>((resolve) => (release = resolve));
      const proxy = await startProxy({
        backend: fakeBackend({ discover: async () => (await gate, discovery([])) }),
      });
      await setSettings(context, { providerMode: 'proxy', proxyUrl: proxy.origin });
      const panel = await factCheck(context, SV.correct);
      await panel.emulateMedia({ colorScheme: scheme });
      await expect(panel.locator('.consent')).toBeVisible();
      expect(await violations(panel)).toEqual([]);

      await panel.getByRole('button', { name: sv.consentSend }).click();
      await expect(panel.locator('.running')).toBeVisible();
      expect(await violations(panel)).toEqual([]);
      release();
      await expect(panel.locator('.running')).toBeHidden();

      // Fel: proxyn går inte att nå.
      const closed = await startServer(() => undefined);
      await closed.close();
      await setSettings(context, {
        providerMode: 'proxy',
        proxyUrl: closed.origin,
        confirmBeforeSend: false,
      });
      await factCheck(context, SV.correct);
      await expect(panel.getByRole('alert')).toBeVisible();
      expect(await violations(panel)).toEqual([]);

      // Felrapporten (modal dialog).
      await setSettings(context, { providerMode: 'mock' });
      await factCheck(context, SV.false);
      await claims(panel).first().getByRole('button', { name: sv.report }).click();
      await expect(panel.locator('#report-dialog')).toBeVisible();
      expect(await violations(panel)).toEqual([]);
    });

    test('den experimentella ursprungsdelen och inställningssidan', async ({ context, extensionId }) => {
      const panel = await openExtensionPage(context, extensionId, 'panel.html?view=window');
      await panel.emulateMedia({ colorScheme: scheme });
      await panel.locator('details.origin summary').click();
      await panel.locator('#origin-file').setInputFiles({
        name: 'ai.jpg',
        mimeType: 'image/jpeg',
        buffer: Buffer.from(jpeg({ xmp: xmp('trainedAlgorithmicMedia') })),
      });
      await expect(panel.locator('#origin-output .verdict-badge')).toBeVisible();
      expect(await violations(panel)).toEqual([]);

      const options = await openExtensionPage(context, extensionId, 'options.html');
      await options.emulateMedia({ colorScheme: scheme });
      expect(await violations(options)).toEqual([]);
      // Med proxyfälten aktiva och ett synligt valideringsfel.
      await options.locator('#label-mode-proxy').click();
      await options.locator('#proxyUrl').fill('https://fel.example');
      await options.getByRole('button', { name: sv.optSave }).click();
      await expect(options.locator('#proxyUrl-error')).toHaveText(sv.optProxyUrlInvalid);
      expect(await violations(options)).toEqual([]);
    });
  });
}

test.describe('tangentbord, fokus och skärmläsare', () => {
  test('resultatet meddelas och får fokus; allt går att nå och använda med tangentbordet', async ({
    context,
  }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const panel = await factCheck(context, SV.false);
    await expect(panel.locator('#result-summary')).toBeFocused();
    await expect(panel.locator('#result-summary')).toContainText('1 uttalande');
    // Fokus flyttas till sammanfattningen, som då läses upp. Samma text läggs
    // inte också i statusraden – annars läses den två gånger.
    await expect(panel.locator('#status')).toBeEmpty();
    await expect(panel.locator('#status')).toHaveAttribute('aria-live', 'polite');

    // Tabba från sammanfattningen: första stoppet är en källänk, därefter knapparna.
    const order: string[] = [];
    for (let step = 0; step < 12; step += 1) {
      await panel.keyboard.press('Tab');
      const label = await panel.evaluate(() => {
        const active = document.activeElement as HTMLElement | null;
        if (!active || active === document.body) return 'body';
        return `${active.tagName.toLowerCase()}:${(active.textContent ?? '').trim().slice(0, 40)}`;
      });
      order.push(label);
      if (label.startsWith(`button:${sv.report}`)) break;
    }
    expect(order.some((entry) => entry.startsWith('a:'))).toBe(true);
    expect(order).toContain(`button:${sv.showMore}`);
    expect(order).toContain(`button:${sv.copy}`);
    expect(order.at(-1)).toBe(`button:${sv.report}`);
    // Länkar kommer före knapparna – samma ordning som på skärmen.
    expect(order.findIndex((entry) => entry.startsWith('a:'))).toBeLessThan(
      order.indexOf(`button:${sv.showMore}`),
    );

    // "Visa mer" med mellanslag och Enter.
    const toggle = claims(panel).first().getByRole('button', { name: sv.showMore });
    await toggle.focus();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await panel.keyboard.press('Space');
    const expanded = claims(panel).first().getByRole('button', { name: sv.showLess });
    await expect(expanded).toHaveAttribute('aria-expanded', 'true');
    await expect(expanded).toBeFocused();
    const controlled = await expanded.getAttribute('aria-controls');
    await expect(panel.locator(`#${controlled}`)).toBeVisible();
    await panel.keyboard.press('Enter');
    await expect(panel.locator(`#${controlled}`)).toBeHidden();

    // Kopiera med tangentbordet – och få det bekräftat i statusraden.
    await claims(panel).first().getByRole('button', { name: sv.copy }).focus();
    await panel.keyboard.press('Enter');
    await expect(panel.locator('#status')).toHaveText(sv.copied);
  });

  test('felrapportens dialog fångar fokus, stängs med Escape och lämnar tillbaka fokus', async ({
    context,
  }) => {
    const panel = await factCheck(context, SV.false);
    const report = claims(panel).first().getByRole('button', { name: sv.report });
    await report.focus();
    await panel.keyboard.press('Enter');
    const dialog = panel.getByRole('dialog', { name: sv.reportTitle });
    await expect(dialog).toBeVisible();
    await expect(panel.locator('#report-comment')).toBeFocused();
    // Fokus stannar i dialogen.
    for (let step = 0; step < 8; step += 1) {
      await panel.keyboard.press('Tab');
      // Webbläsarens egna gränssnitt kan få fokus mellan varven (då är body aktivt).
      expect(
        await panel.evaluate(
          () =>
            document.activeElement === document.body || document.activeElement?.closest('dialog') !== null,
        ),
      ).toBe(true);
    }
    // Sidan bakom går inte att nå.
    expect(await panel.locator('#open-settings').evaluate((node) => node.matches(':focus'))).toBe(false);
    await panel.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(report).toBeFocused();
    // Dialogen töms när den stängs – inget innehåll ligger kvar.
    await expect(panel.locator('#report-dialog')).toBeEmpty();
  });

  test('samtyckesvyn får fokus och kan avbrytas med tangentbordet', async ({ context, startProxy }) => {
    const proxy = await startProxy();
    await setSettings(context, { providerMode: 'proxy', proxyUrl: proxy.origin });
    const panel = await factCheck(context, SV.correct);
    await expect(panel.locator('#consent-title')).toBeFocused();
    await expect(panel.locator('#consent-title')).toHaveText(sv.consentTitle);
    // Rubriken har fokus och läses upp; statusraden upprepar den inte.
    await expect(panel.locator('#status')).toBeEmpty();
    // Förhandsvisningen av texten som ska skickas går att nå och rulla med tangentbordet.
    await panel.keyboard.press('Tab');
    await expect(panel.locator('#consent-preview')).toBeFocused();
    await expect(panel.locator('#consent-preview')).toHaveText(SV.correct);
    await panel.keyboard.press('Tab');
    await expect(panel.getByRole('button', { name: sv.consentSend })).toBeFocused();
    await panel.keyboard.press('Tab');
    await expect(panel.getByRole('button', { name: sv.cancel })).toBeFocused();
    await panel.keyboard.press('Enter');
    await expect(panel.locator('#status')).toHaveText(sv.cancelled);
    expect(proxy.seen).toEqual([]);
  });

  test('fel meddelas direkt (role=alert) och bedömningen förmedlas inte bara med färg', async ({
    context,
  }) => {
    const panel = await factCheck(context, undefined);
    await expect(panel.getByRole('alert')).toContainText(sv.error.EMPTY_INPUT);

    await factCheck(context, MULTI_SV);
    await expect(claims(panel)).toHaveCount(4);
    for (const claim of await claims(panel).all()) {
      const badge = claim.locator('.verdict-badge');
      // Text + tecken; tecknet är dolt för skärmläsare, texten är det inte.
      await expect(badge.locator('.verdict-icon')).toHaveAttribute('aria-hidden', 'true');
      expect((await badge.innerText()).replace(/^\S\s+/, '').length).toBeGreaterThan(5);
      await expect(claim.locator('.verdict-line .visually-hidden').first()).toHaveText(`${sv.labelVerdict}:`);
      // Typen av uttalande (åsikt, värdering …) har också en utskriven ledtext.
      for (const tag of await claim.locator('.kind-tag').all()) {
        await expect(tag.locator('.visually-hidden')).toHaveText(`${sv.labelKind}:`);
      }
      // Varje faktaruta är en egen, namngiven region med rubrik.
      const labelledBy = await claim.getAttribute('aria-labelledby');
      await expect(panel.locator(`#${labelledBy}`)).toHaveText(/Uttalande \d av 4/);
    }
    // Rubrikstrukturen hoppar inte över nivåer.
    const levels = await panel
      .locator('h1, h2, h3, h4')
      .evaluateAll((nodes) =>
        nodes
          .filter((node) => (node as HTMLElement).offsetParent !== null)
          .map((node) => Number(node.tagName[1])),
      );
    expect(levels[0]).toBe(1);
    expect(levels.filter((level) => level === 1)).toHaveLength(1);
    for (let index = 1; index < levels.length; index += 1)
      expect((levels[index] ?? 0) - (levels[index - 1] ?? 0)).toBeLessThanOrEqual(1);
  });

  test('synlig fokusmarkering och tillräckligt stora klickytor', async ({ context }) => {
    const panel = await factCheck(context, SV.correct);
    await expect(panel.locator('#result-summary')).toBeFocused();
    await panel.keyboard.press('Tab');
    const focus = await panel.evaluate(() => {
      const style = getComputedStyle(document.activeElement as Element);
      return { style: style.outlineStyle, width: Number.parseFloat(style.outlineWidth) };
    });
    expect(focus.style).not.toBe('none');
    expect(focus.width).toBeGreaterThanOrEqual(2);
    // WCAG 2.2, 2.5.8: minst 24 × 24 CSS-pixlar.
    const sizes = await panel.locator('button, summary, a[href]').evaluateAll((nodes) =>
      nodes
        .filter((node) => (node as HTMLElement).offsetParent !== null)
        .map((node) => ({
          what: `${node.tagName.toLowerCase()}:${(node.textContent ?? '').trim().slice(0, 30)}`,
          box: node.getBoundingClientRect(),
        }))
        .map(({ what, box }) => [Math.round(box.width), Math.round(box.height), what] as const),
    );
    expect(sizes.length).toBeGreaterThan(5);
    for (const [width, height, what] of sizes) {
      expect(width, what).toBeGreaterThanOrEqual(24);
      // Länkar i löpande text är undantagna från höjdkravet (2.5.8, "inline").
      if (!what.startsWith('a:')) expect(height, what).toBeGreaterThanOrEqual(24);
    }
  });

  test('smal vy (320 px) och 200 % zoom: inget vågrätt rullande, inget innehåll kapas', async ({
    context,
    extensionId,
  }) => {
    const panel = await factCheck(
      context,
      [
        MULTI_SV,
        SV.false,
        `En_väldigt_lång_sträng_utan_mellanslag_${'x'.repeat(180)} hade 52 300 invånare.`,
      ].join(' '),
    );
    const options = await openExtensionPage(context, extensionId, 'options.html');
    for (const page of [panel, options]) {
      await page.setViewportSize({ width: 320, height: 640 });
      await expandAll(page);
      const overflow = await page.evaluate(() => {
        const root = document.documentElement;
        const wide = [...document.querySelectorAll<HTMLElement>('body *')].filter(
          (node) =>
            node.offsetParent !== null &&
            node.getBoundingClientRect().right > root.clientWidth + 1 &&
            !node.closest('.visually-hidden'),
        );
        return {
          scroll: root.scrollWidth - root.clientWidth,
          wide: wide.slice(0, 5).map((node) => `${node.tagName.toLowerCase()}.${node.className}`),
        };
      });
      expect(overflow, page.url()).toEqual({ scroll: 0, wide: [] });
    }
  });

  test('inställningssidan: etiketter, hjälptexter och fel är kopplade till sina fält', async ({
    context,
    extensionId,
  }) => {
    const options = await openExtensionPage(context, extensionId, 'options.html');
    // Varje formulärfält har ett tillgängligt namn.
    const unnamed = await options.locator('input, select, textarea').evaluateAll((nodes) =>
      nodes
        .filter((node) => {
          const field = node as HTMLInputElement;
          return (
            !(field.labels && field.labels.length > 0) &&
            !field.getAttribute('aria-label') &&
            !field.getAttribute('aria-labelledby')
          );
        })
        .map((node) => node.id),
    );
    expect(unnamed).toEqual([]);
    await options.locator('#label-mode-proxy').click();
    await options.locator('#proxyUrl').fill('fel');
    await options.locator('#proxyUrl').press('Enter');
    await expect(options.locator('#proxyUrl')).toHaveAttribute('aria-invalid', 'true');
    const describedBy = (await options.locator('#proxyUrl').getAttribute('aria-describedby')) ?? '';
    expect(describedBy.split(' ')).toContain('proxyUrl-error');
    await expect(options.locator('#proxyUrl')).toBeFocused();
    // Felet försvinner när det rättas.
    await options.locator('#proxyUrl').fill('http://127.0.0.1:8787');
    await options.locator('#proxyUrl').press('Enter');
    await expect(options.locator('#save-result')).toHaveText(sv.optSaved);
    await expect(options.locator('#proxyUrl')).not.toHaveAttribute('aria-invalid', 'true');
    await expect(options.locator('#proxyUrl-error')).toHaveText('');
  });

  test('rörelse stängs av för den som bett om det', async ({ context, startProxy }) => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const proxy = await startProxy({
      backend: fakeBackend({ discover: async () => (await gate, discovery([])) }),
    });
    await setSettings(context, { providerMode: 'proxy', proxyUrl: proxy.origin, confirmBeforeSend: false });
    const panel = await factCheck(context, SV.correct);
    await panel.emulateMedia({ reducedMotion: 'reduce' });
    await expect(panel.locator('.spinner')).toBeVisible();
    const animation = await panel
      .locator('.spinner')
      .evaluate((node) => getComputedStyle(node).animationName);
    expect(animation).toBe('none');
    // Pågående arbete går att avbryta med tangentbordet.
    await panel.getByRole('button', { name: sv.cancel }).focus();
    await panel.keyboard.press('Enter');
    await expect(panel.locator('#status')).toHaveText(sv.cancelled);
    release();
  });
});
