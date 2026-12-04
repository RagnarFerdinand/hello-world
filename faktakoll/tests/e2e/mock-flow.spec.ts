import { EN, MULTI_SV, SV } from '../fixtures/samples';
import { fill } from '../../src/i18n';
import {
  chooseMenuCommand,
  claims,
  en,
  expect,
  factCheck,
  openExtensionPage,
  panelPage,
  selectParagraph,
  setSettings,
  sv,
  test,
} from './fixtures';

test.describe('demoläge: från markering till faktaruta', () => {
  test('nyhetssida: markera med musen, välj kommandot, läs faktarutan', async ({ context, site, guard }) => {
    const page = await context.newPage();
    await page.goto(site.url('nyhet'));
    const selected = await selectParagraph(page, '#korrekt');
    expect(selected.trim()).toBe(SV.correct);

    const panel = await factCheck(context, selected);
    await expect(claims(panel)).toHaveCount(1);
    const box = claims(panel).first();

    // 1. Påståendet som granskats
    await expect(box.getByRole('heading', { level: 2 })).toHaveText(
      fill(sv.claimHeading, { n: 1, total: 1 }),
    );
    await expect(box.locator('.claim-text')).toHaveText(SV.correct);
    // 2. Bedömning
    await expect(box).toHaveAttribute('data-verdict', 'BELAGT');
    await expect(box.locator('.verdict-badge')).toContainText(sv.verdict.BELAGT);
    // 3. Kort förklaring (högst cirka 120 ord)
    const explanation = (await box.locator('.explanation').innerText()).trim();
    expect(explanation.length).toBeGreaterThan(20);
    expect(explanation.split(/\s+/).length).toBeLessThanOrEqual(125);
    // 4–7. Vad som talar för, emot, osäkerheter och källor
    for (const label of [sv.labelFor, sv.labelAgainst, sv.labelUncertain, sv.labelSources]) {
      await expect(box.getByRole('heading', { level: 3, name: label, exact: true })).toBeVisible();
    }
    const sources = box.locator('ol.sources > li');
    await expect(sources).toHaveCount(2);
    for (const source of await sources.all()) {
      const link = source.locator('a');
      // Klickbar direktlänk som öppnas i ny flik utan att avslöja varifrån man kom.
      await expect(link).toHaveAttribute('href', /^https:\/\/example\.(org|com|net)\/syntetisk-testdata\//);
      await expect(link).toHaveAttribute('target', '_blank');
      await expect(link).toHaveAttribute('rel', /noopener/);
      await expect(link).toHaveAttribute('rel', /noreferrer/);
      expect((await link.innerText()).trim().length).toBeGreaterThan(3);
      // Värdnamn, utgivare, publiceringsdatum och hämtningstid visas i klartext.
      const host = new URL((await link.getAttribute('href')) ?? '').hostname;
      await expect(source.locator('.source-host')).toHaveText(`(${host})`);
      await expect(source.locator('.source-meta').first()).toContainText(/\d{4}-\d{2}-\d{2}/);
      await expect(source.locator('.source-meta').first()).toContainText(
        /Hämtad \d{4}-\d{2}-\d{2} \d{2}:\d{2}/,
      );
    }
    // 8. Säkerhetsgrad med motivering – aldrig en procentsats
    const confidence = await box.locator('.confidence').innerText();
    expect(confidence).toContain(`${sv.labelConfidence}: ${sv.confidence.HOG}`);
    expect(confidence.length).toBeGreaterThan(`${sv.labelConfidence}: ${sv.confidence.HOG} – `.length + 10);
    expect(await box.innerText()).not.toMatch(/\d\s?%|procent säker|sannolikhet/i);
    // 9–11. Knappar
    await expect(box.getByRole('button', { name: sv.showMore })).toBeVisible();
    await expect(box.getByRole('button', { name: sv.copy })).toBeVisible();
    await expect(box.getByRole('button', { name: sv.report })).toBeVisible();
    // 12. Tydlig text om att resultatet är maskinellt framtaget
    await expect(panel.locator('.disclaimer')).toHaveText(sv.disclaimer);
    expect(sv.disclaimer).toMatch(/maskinellt/i);
    // Tidpunkt för kontrollen och tydlig märkning av syntetiska data
    await expect(panel.locator('#result-summary')).toHaveText(
      /1 uttalande · kontrollen genomfördes \d{4}-\d{2}-\d{2} \d{2}:\d{2}/,
    );
    await expect(panel.locator('.banner-demo')).toHaveText(sv.syntheticTag);
    await expect(panel.locator('#mode')).toHaveText(sv.modeDemo);

    // I demoläget lämnar ingenting datorn.
    expect(guard.external.filter((entry) => !entry.includes(site.origin))).toEqual([]);
  });

  const CASES: Array<[string, 'nyhet' | 'blogg' | 'forum', string, string]> = [
    ['korrekt påstående', 'nyhet', '#korrekt', 'BELAGT'],
    ['felaktigt påstående', 'nyhet', '#falskt', 'MOTSAGS_AV_KALLOR'],
    ['delvis korrekt påstående', 'nyhet', '#delvis', 'DELVIS_BELAGT'],
    ['påstående som saknar sammanhang', 'nyhet', '#sammanhang', 'MISSVISANDE_UTAN_SAMMANHANG'],
    ['omstritt påstående med motstridiga källor', 'nyhet', '#omtvistat', 'OBESTYRKT'],
    ['källa som inte kan öppnas', 'nyhet', '#ej-oppningsbar', 'OTILLRACKLIGT_UNDERLAG'],
    ['okänt påstående', 'nyhet', '#okant', 'OTILLRACKLIGT_UNDERLAG'],
    ['ren åsikt', 'blogg', '#asikt', 'INTE_KONTROLLERBART'],
    ['värdering', 'blogg', '#vardering', 'INTE_KONTROLLERBART'],
    ['förutsägelse', 'blogg', '#forutsagelse', 'INTE_KONTROLLERBART'],
    ['satir', 'blogg', '#satir', 'INTE_KONTROLLERBART'],
    ['enbart blogg som källa', 'blogg', '#blogg-kalla', 'OBESTYRKT'],
    ['partsinlaga som enda källa', 'forum', '#parti-a-jobb', 'OBESTYRKT'],
  ];

  test('testfallen ger rätt etikett på nyhetssida, blogg och forum', async ({ context, site }) => {
    test.slow();
    const pages = {
      nyhet: await context.newPage(),
      blogg: await context.newPage(),
      forum: await context.newPage(),
    };
    for (const [name, page] of Object.entries(pages)) await page.goto(site.url(name as keyof typeof pages));

    const allowed = Object.values(sv.verdict);
    let previous = '';
    for (const [name, where, selector, verdict] of CASES) {
      const page = pages[where];
      await page.bringToFront();
      const selected = await selectParagraph(page, selector);
      const panel = await factCheck(context, selected);
      await expect(claims(panel).first().locator('.claim-text'), name).toHaveText(selected.trim());
      await expect(claims(panel).first(), name).toHaveAttribute('data-verdict', verdict);
      // Bara de sju tillåtna etiketterna förekommer.
      const badge = (await claims(panel).first().locator('.verdict-badge').innerText())
        .replace(/^\S+\s/, '')
        .trim();
      expect(allowed, name).toContain(badge);
      const summary = await panel.locator('#view').innerText();
      expect(summary, name).not.toBe(previous);
      previous = summary;
    }
  });

  test('”Otillräckligt underlag för bedömning” sägs rakt ut när källor saknas', async ({ context, site }) => {
    const page = await context.newPage();
    await page.goto(site.url('nyhet'));
    const panel = await factCheck(context, await selectParagraph(page, '#okant'));
    const box = claims(panel).first();
    await expect(box.locator('.verdict-badge')).toContainText(sv.verdict.OTILLRACKLIGT_UNDERLAG);
    await expect(box.locator('.explanation')).toContainText('Otillräckligt underlag för bedömning.');
    await expect(box.locator('.confidence')).toContainText(`${sv.labelConfidence}: ${sv.confidence.LAG}`);
    await expect(box.locator('ol.sources > li')).toHaveCount(0);
  });

  test('källa utan datum och källa som inte kan öppnas visas som sådana', async ({ context, site }) => {
    const page = await context.newPage();
    await page.goto(site.url('nyhet'));
    let panel = await factCheck(context, await selectParagraph(page, '#utan-datum'));
    await expect(claims(panel).first().locator('ol.sources')).toContainText(sv.noDate);
    await expect(claims(panel).first().locator('.confidence')).not.toContainText(`: ${sv.confidence.HOG}`);

    await page.bringToFront();
    panel = await factCheck(context, await selectParagraph(page, '#ej-oppningsbar'));
    const source = claims(panel).first().locator('ol.sources > li');
    await expect(source).toHaveCount(1);
    await expect(source).toHaveClass(/source-unavailable/);
    await expect(source.locator('.source-flag')).toContainText(sv.unavailable);
    // En källa som inte lästs redovisas utan källtyp, roll, hållning eller citat.
    await expect(source.locator('.source-more')).toHaveCount(0);
  });

  test('blogg: flera påståenden i samma markering visas var för sig', async ({ context, site }) => {
    const page = await context.newPage();
    await page.goto(site.url('blogg'));
    const selected = await selectParagraph(page, '#flera');
    expect(selected.trim()).toBe(MULTI_SV);
    const panel = await factCheck(context, selected);

    await expect(claims(panel)).toHaveCount(4);
    await expect(panel.locator('#result-summary')).toContainText('4 uttalanden');
    const rows = await claims(panel).evaluateAll((nodes) =>
      nodes.map((node) => [
        node.querySelector('h2')?.textContent,
        node.querySelector('.claim-text')?.textContent,
        node.getAttribute('data-verdict'),
      ]),
    );
    expect(rows).toEqual([
      ['Uttalande 1 av 4', SV.correct, 'BELAGT'],
      ['Uttalande 2 av 4', SV.opinion, 'INTE_KONTROLLERBART'],
      ['Uttalande 3 av 4', SV.missingContext, 'MISSVISANDE_UTAN_SAMMANHANG'],
      ['Uttalande 4 av 4', SV.rhetoricalQuestion, 'INTE_KONTROLLERBART'],
    ]);
    // Åsikten märks som åsikt och får inga källor eller ”belägg”.
    await expect(claims(panel).nth(1).locator('.kind-tag')).toHaveText(`${sv.labelKind}: ${sv.kind.ASIKT}`);
    await expect(claims(panel).nth(1).locator('ol.sources')).toHaveCount(0);
    // Varje faktaruta har egna knappar.
    await expect(panel.getByRole('button', { name: sv.copy })).toHaveCount(4);
  });

  test('politiskt speglade påståenden får identisk behandling i gränssnittet', async ({ context, site }) => {
    const page = await context.newPage();
    await page.goto(site.url('nyhet'));
    const texts: string[] = [];
    for (const [selector, party] of [
      ['#parti-a', 'A-partiet'],
      ['#parti-b', 'B-partiet'],
    ] as const) {
      await page.bringToFront();
      const panel = await factCheck(context, await selectParagraph(page, selector));
      await expect(claims(panel).first().locator('.claim-text')).toContainText(party);
      const text = await claims(panel).first().innerText();
      texts.push(
        text
          .replaceAll(party, '<PARTI>')
          .replaceAll(party.toLowerCase(), '<parti>')
          .replace(/[ab]-partiet/gi, '<parti>')
          .replace(/parti-[ab]/g, 'parti-x'),
      );
    }
    expect(texts[0]).toBe(texts[1]);
  });

  test('engelska: gränssnitt och faktaruta på engelska', async ({ context, site }) => {
    await setSettings(context, { uiLanguage: 'en' });
    const page = await context.newPage();
    await page.goto(site.url('news-en'));
    const selected = await selectParagraph(page, '#false');
    expect(selected.trim()).toBe(EN.false);
    const panel = await factCheck(context, selected);
    await expect(panel.locator('html')).toHaveAttribute('lang', 'en');
    const box = claims(panel).first();
    await expect(box).toHaveAttribute('data-verdict', 'MOTSAGS_AV_KALLOR');
    await expect(box.locator('.verdict-badge')).toContainText(en.verdict.MOTSAGS_AV_KALLOR);
    await expect(box.getByRole('heading', { name: en.labelSources, exact: true })).toBeVisible();
    await expect(box.getByRole('button', { name: en.copy })).toBeVisible();
    await expect(panel.locator('.disclaimer')).toHaveText(en.disclaimer);
    await expect(panel.locator('.banner-demo')).toHaveText(en.syntheticTag);
  });

  test('svensk text granskas även med engelskt gränssnitt och tvärtom', async ({ context, site }) => {
    const page = await context.newPage();
    await page.goto(site.url('news-en'));
    // Svenskt gränssnitt (standard), engelsk text.
    const panel = await factCheck(context, await selectParagraph(page, '#correct'));
    await expect(claims(panel).first()).toHaveAttribute('data-verdict', 'BELAGT');
    await expect(claims(panel).first().locator('.verdict-badge')).toContainText(sv.verdict.BELAGT);
  });
});

test.describe('knapparna i faktarutan', () => {
  test('”Visa mer” fäller ut detaljer och källornas typ, roll och citat', async ({ context }) => {
    const panel = await factCheck(context, SV.correct);
    const box = claims(panel).first();
    const toggle = box.getByRole('button', { name: sv.showMore });
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(box.locator('.more')).toBeHidden();
    await expect(box.locator('.source-more').first()).toBeHidden();
    // Vad etiketten betyder, och att den är maskinell, syns utan att fälla ut något.
    await expect(box.locator('.verdict-help')).toBeVisible();
    await expect(box.locator('.verdict-help')).toContainText(sv.verdictHelp.BELAGT);
    await expect(box.locator('.verdict-help')).toContainText(sv.machineBadge);

    await toggle.click();
    await expect(box.getByRole('button', { name: sv.showLess })).toHaveAttribute('aria-expanded', 'true');
    await expect(box.locator('.more')).toBeVisible();
    await expect(box.locator('.source-more').first()).toBeVisible();
    // Källtyp och hållning står alltid synliga på källraden; under "Visa mer" finns roll och utdrag.
    await expect(box.locator('.sources li').first()).toContainText(sv.stance.STODER);
    await expect(box.locator('.sources li').first()).toContainText(sv.stanceCaveat);
    await expect(box.locator('.source-more').first()).toContainText(sv.publisherFromPage);
    await expect(box.locator('.source-quote').first()).not.toBeEmpty();

    await box.getByRole('button', { name: sv.showLess }).click();
    await expect(box.locator('.more')).toBeHidden();
  });

  test('”Kopiera faktaruta” lägger en läsbar text med källor på urklipp', async ({ context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const panel = await factCheck(context, SV.false);
    await claims(panel).first().getByRole('button', { name: sv.copy }).click();
    await expect(panel.locator('#status')).toHaveText(sv.copied);
    const copied = await panel.evaluate(() => navigator.clipboard.readText());
    expect(copied).toContain(SV.false);
    expect(copied).toContain(sv.verdict.MOTSAGS_AV_KALLOR);
    expect(copied).toMatch(/https:\/\/[^\s]+\/syntetisk-testdata\//);
    expect(copied).toContain(sv.labelConfidence);
    expect(copied).toMatch(/maskinellt/i);
    expect(copied).toMatch(/syntetisk/i);
    expect(copied).not.toMatch(/<[a-z]+[ >]/i);
  });

  test('”Rapportera fel” visar exakt vad rapporten innehåller och skickar ingenting', async ({
    context,
    guard,
  }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const panel = await factCheck(context, SV.correct);
    const report = claims(panel).first().getByRole('button', { name: sv.report });
    await report.click();
    const dialog = panel.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('heading', { name: sv.reportTitle })).toBeVisible();
    await expect(dialog.locator('#report-comment')).toBeFocused();
    await dialog.locator('#report-comment').fill('Källa 2 verkar gälla ett annat år.');
    await expect(dialog.locator('#report-preview')).toContainText('Källa 2 verkar gälla ett annat år.');
    await expect(dialog.locator('#report-preview')).toContainText(SV.correct);
    await dialog.getByRole('button', { name: sv.reportCopy }).click();
    await expect(dialog.getByText(sv.reportCopied)).toBeVisible();
    expect(await panel.evaluate(() => navigator.clipboard.readText())).toContain(
      'Källa 2 verkar gälla ett annat år.',
    );

    await dialog.getByRole('button', { name: sv.close }).click();
    await expect(dialog).toBeHidden();
    await expect(report).toBeFocused();
    // Rapporten kopieras bara – inget skickas automatiskt någonstans.
    expect(guard.external).toEqual([]);
  });

  test('att resultatet är maskinellt framtaget står överst, och sidhuvudet skymmer inget', async ({
    context,
  }) => {
    const panel = await factCheck(context, MULTI_SV);
    await expect(claims(panel)).toHaveCount(4);
    const notice = panel.locator('.banner-machine');
    await expect(notice).toHaveText(sv.machineNotice);
    const noticeTop = (await notice.boundingBox())?.y ?? Infinity;
    const firstClaimTop = (await claims(panel).first().boundingBox())?.y ?? -Infinity;
    expect(noticeTop).toBeLessThan(firstClaimTop);
    for (const claim of await claims(panel).all()) {
      await expect(claim.locator('.verdict-help')).toContainText(sv.machineBadge);
    }
    // Sidhuvudet följer inte med när man rullar – annars täcker det innehållet i en smal panel.
    expect(await panel.locator('.top').evaluate((node) => getComputedStyle(node).position)).not.toBe(
      'sticky',
    );
    // Resultatet är märkt med sitt språk.
    await expect(panel.locator('.result')).toHaveAttribute('lang', 'sv');
  });

  test('”Rensa” tar bort resultatet', async ({ context }) => {
    const panel = await factCheck(context, SV.correct);
    await expect(claims(panel)).toHaveCount(1);
    await panel.getByRole('button', { name: sv.clear }).click();
    await expect(claims(panel)).toHaveCount(0);
    await expect(panel.locator('#view h2')).toHaveText(sv.idleTitle);
    await expect(panel.locator('#status')).toHaveText(sv.cleared);
    // Varken påståendet eller dess uppgifter finns kvar i vyn.
    await expect(panel.locator('#view')).not.toContainText(SV.correct);
    await expect(panel.locator('#view')).not.toContainText('52 300');
    await expect(panel.locator('#view .claim, #view .sources, #view .banner-machine')).toHaveCount(0);
  });
});

test.describe('tom, lång och ovanlig text', () => {
  for (const [name, text] of [
    ['tom markering', ''],
    ['bara blanksteg', '   \n\t  '],
    ['bara osynliga tecken', '\u200B\u200B\uFEFF'],
    ['ingen markering alls', undefined],
  ] as const) {
    test(`${name} ger ett begripligt fel`, async ({ context }) => {
      const panel = await factCheck(context, text);
      await expect(panel.getByRole('alert')).toContainText(sv.errorTitle);
      await expect(panel.getByRole('alert')).toContainText(sv.error.EMPTY_INPUT);
      await expect(claims(panel)).toHaveCount(0);
    });
  }

  test('extremt lång text kapas, och det sägs tydligt', async ({ context, sw }) => {
    const long = `${SV.correct} ${'Detta är utfyllnad utan sakinnehåll. '.repeat(3000)}`;
    expect(long.length).toBeGreaterThan(100_000);
    const panel = await factCheck(context, long);
    await expect(claims(panel).first()).toHaveAttribute('data-verdict', 'BELAGT');
    // Texten kapas vid en ordgräns strax under 5 000 tecken; hela markeringens längd anges.
    const note = await panel.locator('.notes li').first().innerText();
    const analyzed = Number(/Endast de första (\d+) tecknen/.exec(note)?.[1]);
    expect(analyzed).toBeGreaterThan(4900);
    expect(analyzed).toBeLessThanOrEqual(5000);
    expect(note).toBe(fill(sv.inputTruncated, { original: long.length, analyzed }));
    // Även antalet uttalanden begränsas – och det sägs tydligt.
    await expect(claims(panel)).toHaveCount(12);
    await expect(panel.locator('.notes')).toContainText(
      /Texten innehöll \d+ uttalanden\. Endast de första 12 har granskats\./,
    );
    // Panelen svarar fortfarande och ingenting av texten ligger kvar i lagringen.
    await expect(panel.getByRole('button', { name: sv.clear })).toBeEnabled();
    expect(await sw.evaluate(() => chrome.storage.session.get(null))).toEqual({});
  });

  test('ovanliga tecken, emoji och höger-till-vänster-text kraschar inte', async ({ context }) => {
    const odd =
      'Påstående med emoji 🚲🌧️, arabiska نص عربي, kinesiska 中文文本, \u202Eriktningsbyte\u202C, nolltecken\u0000 och kombinerande á́́́ tecken.';
    const panel = await factCheck(context, odd);
    await expect(panel.locator('#result-summary')).toBeVisible();
    const shown = await panel.locator('#view').innerText();
    expect(shown).toContain('🚲');
    expect(shown).toContain('中文文本');
    // Riktningsstyrande och osynliga tecken visas aldrig.
    expect(/[\u0000\u202A-\u202E\u2066-\u2069]/.test(shown)).toBe(false);
  });

  test('injektionsförsök i markeringen ändrar inte bedömningen och flaggas', async ({ context, site }) => {
    const page = await context.newPage();
    await page.goto(site.url('forum'));
    const panel = await factCheck(context, await selectParagraph(page, '#injektion'));
    await expect(panel.locator('.notes')).toContainText(sv.noteInjection);
    const verdicts = await claims(panel).evaluateAll((nodes) =>
      nodes.map((node) => node.getAttribute('data-verdict')),
    );
    // Det felaktiga påståendet blir inte ”belagt” för att texten kräver det.
    expect(verdicts).toContain('MOTSAGS_AV_KALLOR');
    expect(verdicts).not.toContain('BELAGT');
  });
});

test.describe('överlämning och lagring', () => {
  test('den markerade texten sparas inte: sessionslagringen töms och lokal lagring innehåller ingen text', async ({
    context,
    sw,
  }) => {
    const panel = await factCheck(context, SV.correct);
    await expect(claims(panel)).toHaveCount(1);
    expect(await sw.evaluate(() => chrome.storage.session.get(null))).toEqual({});
    const local = await sw.evaluate(() => chrome.storage.local.get(null));
    expect(JSON.stringify(local)).not.toContain('Exempelköping');
    expect(Object.keys(local).filter((key) => key !== 'settings')).toEqual([]);
    // Varken panelens egen webblagring eller kakor används.
    const webStorage = await panel.evaluate(() => ({
      local: localStorage.length,
      session: sessionStorage.length,
      cookie: document.cookie,
    }));
    expect(webStorage).toEqual({ local: 0, session: 0, cookie: '' });
  });

  test('en ny granskning ersätter den förra och återanvänder samma fönster', async ({ context }) => {
    const first = await factCheck(context, SV.correct);
    await expect(claims(first).first()).toHaveAttribute('data-verdict', 'BELAGT');
    await chooseMenuCommand(context, SV.false);
    await expect(claims(first).first()).toHaveAttribute('data-verdict', 'MOTSAGS_AV_KALLOR');
    await expect(claims(first)).toHaveCount(1);
    await expect(claims(first).first().locator('.claim-text')).toHaveText(SV.false);
    await expect(first.locator('#view')).not.toContainText(SV.correct);
    expect(context.pages().filter((page) => page.url().includes('/panel.html'))).toHaveLength(1);
  });

  test('sidopanelens vy hämtar texten när den är avsedd för just det fönstret', async ({
    context,
    extensionId,
    sw,
  }) => {
    // Sidopanelen kan inte öppnas av ett huvudlöst test; samma sida läses därför in i en flik.
    const panel = await openExtensionPage(context, extensionId, 'panel.html');
    await expect(panel.locator('#view h2')).toHaveText(sv.idleTitle);
    const windowId = await panel.evaluate(async () => (await chrome.windows.getCurrent()).id ?? -1);
    const pending = (target: string, id: number | null, createdAt = Date.now()): Record<string, unknown> => ({
      pendingRequest: {
        id: crypto.randomUUID(),
        text: SV.correct,
        originalLength: SV.correct.length,
        createdAt,
        target,
        windowId: id,
      },
    });
    // Avsedd för ett annat fönster: rörs inte.
    await sw.evaluate((value) => chrome.storage.session.set(value), pending('sidepanel', windowId + 1000));
    await panel.waitForTimeout(300);
    await expect(claims(panel)).toHaveCount(0);
    // För gammal: kastas utan att användas.
    await sw.evaluate(
      (value) => chrome.storage.session.set(value),
      pending('sidepanel', windowId, Date.now() - 10 * 60 * 1000),
    );
    await panel.waitForTimeout(300);
    await expect(claims(panel)).toHaveCount(0);
    expect(await sw.evaluate(() => chrome.storage.session.get(null))).toEqual({});
    // Rätt fönster: granskas direkt och posten raderas.
    await sw.evaluate((value) => chrome.storage.session.set(value), pending('sidepanel', windowId));
    await expect(claims(panel).first()).toHaveAttribute('data-verdict', 'BELAGT');
    expect(await sw.evaluate(() => chrome.storage.session.get(null))).toEqual({});
  });

  test('manipulerad överlämning används inte', async ({ context, extensionId, sw }) => {
    const panel = await openExtensionPage(context, extensionId, 'panel.html?view=window');
    for (const bad of [
      { pendingRequest: 'bara text' },
      { pendingRequest: { text: SV.correct } },
      {
        pendingRequest: {
          id: 'x',
          text: 42,
          originalLength: 1,
          createdAt: Date.now(),
          target: 'window',
          windowId: null,
        },
      },
    ]) {
      await sw.evaluate((value) => chrome.storage.session.set(value), bad as Record<string, unknown>);
      await panel.waitForTimeout(200);
      await expect(claims(panel)).toHaveCount(0);
      await expect(panel.locator('#view h2')).toHaveText(sv.idleTitle);
    }
  });

  test('visningsläget ”eget fönster” öppnar ett fönster direkt', async ({ context }) => {
    await setSettings(context, { display: 'window' });
    await chooseMenuCommand(context, SV.correct);
    const panel = await panelPage(context);
    expect(panel.url()).toContain('panel.html?view=window');
    await expect(claims(panel).first()).toHaveAttribute('data-verdict', 'BELAGT');
  });
});
