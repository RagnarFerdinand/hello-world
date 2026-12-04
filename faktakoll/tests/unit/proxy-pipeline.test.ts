import { describe, expect, it } from 'vitest';
import { BackendError } from '../../proxy/llm/backend';
import { runProxyFactCheck, type PipelineConfig } from '../../proxy/pipeline';
import { NO_EVIDENCE, NOTES } from '../../proxy/strings';
import { SCHEMA_VERSION } from '../../src/core/limits';
import { runFactCheck } from '../../src/core/pipeline';
import { ProviderResponseSchema, validate } from '../../src/core/schema';
import type { FactCheckRequest, ProviderResponse } from '../../src/core/types';
import { fixedProvider, now } from '../helpers/builders';
import {
  assessment,
  cite,
  discovery,
  failed,
  fakeBackend,
  fakeFetcher,
  opened,
  PIPELINE,
  RETRIEVED,
  type FakeBackend,
  type FakeFetcher,
} from '../helpers/proxy-fakes';

// Allt nedan är syntetiska testdata – inga verkliga uppgifter.
const CLAIM = 'Exempelköpings kommun hade 52 300 invånare vid utgången av 2023.';
const URL_A = 'https://statistik.example/befolkning-2023';
const URL_B = 'https://tidning.example/nyheter/befolkning';
const TEXT_A =
  'Folkmängden i Exempelköpings kommun uppgick den 31 december 2023 till 52 300 personer enligt befolkningsregistret. Det är en ökning med 410 personer jämfört med året innan.';
const TEXT_B =
  'Enligt den officiella statistiken hade Exempelköpings kommun 52 300 invånare vid årsskiftet 2023/2024. Kommunen har vuxit varje år sedan 2015, skriver tidningen.';
const QUOTE_A = 'uppgick den 31 december 2023 till 52 300 personer';
const QUOTE_B = 'hade Exempelköpings kommun 52 300 invånare vid årsskiftet';

function request(text = CLAIM, language: 'sv' | 'en' = 'sv'): FactCheckRequest {
  return { schemaVersion: SCHEMA_VERSION, requestId: 'test-1', text, language };
}

async function run(
  backend: FakeBackend,
  fetcher: FakeFetcher,
  config: Partial<PipelineConfig> = {},
  req = request(),
  signal = new AbortController().signal,
): Promise<Awaited<ReturnType<typeof runProxyFactCheck>>> {
  return runProxyFactCheck(req, { backend, fetcher, config: { ...PIPELINE, ...config }, now }, signal);
}

const twoPages = (): FakeFetcher =>
  fakeFetcher({ [URL_A]: opened(URL_A, TEXT_A), [URL_B]: opened(URL_B, TEXT_B) });
const supported = (): Record<string, unknown> =>
  assessment('c1', {
    sources: [cite('c1-s1', QUOTE_A, { tier: 'OFFICIELL_STATISTIK' }), cite('c1-s2', QUOTE_B)],
  });

async function throughExtension(response: ProviderResponse): Promise<ReturnType<typeof runFactCheck>> {
  return runFactCheck(CLAIM, fixedProvider(response), { language: 'sv', now });
}

describe('proxyns flöde: sök → öppna → bedöm → kontrollera', () => {
  it('ett påstående med två lästa och ordagrant citerade källor', async () => {
    const backend = fakeBackend({
      discover: discovery([{ claim: CLAIM, urls: [URL_A, URL_B] }]),
      assess: { assessments: [supported()] },
    });
    const fetcher = twoPages();
    const { response, stats } = await run(backend, fetcher);

    expect(validate(ProviderResponseSchema, response)).not.toBeNull();
    expect(response.provider).toEqual({ id: 'proxy-fake', name: 'Lokal proxy', synthetic: false });
    expect(response.claims).toHaveLength(1);
    const [claim] = response.claims;
    expect(claim).toMatchObject({ claim: CLAIM, kind: 'SAKPASTAENDE', verdict: 'BELAGT', confidence: 'HOG' });
    expect(claim?.sources).toEqual([
      {
        title: 'Sidtitel hos statistik.example',
        publisher: 'Utgivare statistik.example',
        publishedAt: '2024-02-01',
        updatedAt: null,
        url: URL_A,
        retrievedAt: RETRIEVED,
        // Okänd domän får inte kalla sig officiell statistik.
        tier: 'OVRIGT',
        role: 'OBEROENDE_VERIFIERING',
        accessStatus: 'OPPNAD',
        stance: 'STODER',
        userGenerated: false,
        quote: QUOTE_A,
      },
      expect.objectContaining({ url: URL_B, tier: 'JOURNALISTIK', quote: QUOTE_B, accessStatus: 'OPPNAD' }),
    ]);
    expect(claim?.details).toMatch(/proxyn öppnade själv 2 sida\/sidor \(0 kunde inte öppnas\)/);
    expect(stats).toEqual({
      claims: 1,
      factual: 1,
      pagesOpened: 2,
      pagesFailed: 0,
      citationsDropped: 0,
      urlsDropped: 0,
    });
    expect(fetcher.requested.sort()).toEqual([URL_A, URL_B].sort());

    // Sökfasen får bara markeringen och språket.
    expect(backend.discoverInputs).toEqual([{ text: CLAIM, language: 'sv' }]);
    // Bedömningen får proxyns egna referenser och utdrag ur de öppnade sidorna.
    expect(backend.assessInputs).toHaveLength(1);
    expect(backend.assessInputs[0]).toMatchObject({ language: 'sv', today: '2026-12-04' });
    expect(
      backend.assessInputs[0]?.claims[0]?.pages.map((page) => [page.ref, page.url, page.excerpt]),
    ).toEqual([
      ['c1-s1', URL_A, TEXT_A],
      ['c1-s2', URL_B, TEXT_B],
    ]);

    // Hela vägen genom tilläggets validering och evidensregler. Två oberoende
    // källor räcker för "belagt", men ingen av dem är en källa på den fasta
    // listan över myndigheter – då kan säkerheten inte vara hög.
    const outcome = await throughExtension(response);
    expect(outcome.ok).toBe(true);
    if (outcome.ok) {
      expect(outcome.result.claims[0]).toMatchObject({
        verdict: 'BELAGT',
        confidence: 'MEDEL',
        originalVerdict: null,
      });
      expect(outcome.result.claims[0]?.systemNotes).toContain('NO_CONFIRMED_TIER');
      expect(outcome.result.provider.synthetic).toBe(false);
    }
  });

  it('med en myndighetskälla på den fasta listan kan säkerheten vara hög', async () => {
    const backend = fakeBackend({
      discover: discovery([{ claim: CLAIM, urls: [URL_A, URL_B] }]),
      assess: { assessments: [supported()] },
    });
    const { response } = await run(backend, twoPages(), { authorityDomains: ['statistik.example'] });
    expect(response.claims[0]?.sources.map((source) => source.tier)).toEqual([
      'OFFICIELL_STATISTIK',
      'JOURNALISTIK',
    ]);
    const outcome = await throughExtension(response);
    expect(outcome.ok && outcome.result.claims[0]).toMatchObject({
      verdict: 'BELAGT',
      confidence: 'HOG',
      originalVerdict: null,
      systemNotes: [],
    });
  });

  it('svarar på engelska med engelska fasta texter', async () => {
    const backend = fakeBackend({ discover: discovery([{ claim: 'Taxes are too high.', kind: 'ASIKT' }]) });
    const { response } = await run(backend, fakeFetcher({}), {}, request('Taxes are too high.', 'en'));
    expect(response.claims[0]).toMatchObject({
      verdict: 'INTE_KONTROLLERBART',
      kind: 'ASIKT',
      confidence: 'MEDEL',
    });
    expect(response.claims[0]?.explanation).toMatch(/expresses an opinion/);
  });
});

describe('källor får inte hittas på', () => {
  it('ett påhittat citat stryks – utan kontrollerad källa görs ingen bedömning', async () => {
    const backend = fakeBackend({
      discover: discovery([{ claim: CLAIM, urls: [URL_A, URL_B] }]),
      assess: {
        assessments: [
          assessment('c1', {
            explanation: 'Påståendet är helt korrekt och bekräftas av alla myndigheter.',
            sources: [
              cite('c1-s1', 'Myndigheten bekräftar att kommunen hade exakt 52 300 invånare.'),
              cite('c1-s2', 'the municipality had 52,300 inhabitants at the end of the year'),
            ],
          }),
        ],
      },
    });
    const { response, stats } = await run(backend, twoPages());
    const [claim] = response.claims;
    expect(claim).toMatchObject({
      verdict: 'OTILLRACKLIGT_UNDERLAG',
      confidence: 'LAG',
      explanation: NO_EVIDENCE.explanation.sv,
      supporting: [],
      contradicting: [],
      sources: [],
    });
    expect(claim?.explanation).toMatch(/^Otillräckligt underlag för bedömning\./);
    expect(claim?.uncertainties).toEqual([NO_EVIDENCE.noneVerified.sv]);
    // Modellens overifierade resonemang visas inte någonstans.
    expect(JSON.stringify(response)).not.toContain('bekräftas av alla myndigheter');
    expect(stats.citationsDropped).toBe(2);
    expect(response.notes?.join(' ')).toMatch(/2 källhänvisning\(ar\) ströks automatiskt/);
  });

  it('en hänvisning som håller och en som inte håller: bara den kontrollerade visas', async () => {
    const backend = fakeBackend({
      discover: discovery([{ claim: CLAIM, urls: [URL_A, URL_B] }]),
      assess: {
        assessments: [
          assessment('c1', {
            sources: [cite('c1-s1', QUOTE_A), cite('c1-s2', 'Tidningen har själv räknat alla invånare.')],
          }),
        ],
      },
    });
    const { response } = await run(backend, twoPages());
    const [claim] = response.claims;
    expect(claim?.sources.map((source) => source.url)).toEqual([URL_A]);
    expect(claim?.uncertainties[0]).toMatch(/1 källhänvisning\(ar\) ströks automatiskt/);

    // Tilläggets regler godtar inte en ensam källa som inte är myndighet eller
    // officiell statistik som oberoende bekräftelse: etiketten sänks.
    const outcome = await throughExtension(response);
    expect(outcome.ok && outcome.result.claims[0]).toMatchObject({
      verdict: 'OBESTYRKT',
      originalVerdict: 'BELAGT',
      confidence: 'LAG',
    });
    expect(outcome.ok && outcome.result.claims[0]?.systemNotes).toContain('NOT_CORROBORATED');
  });

  it.each([
    ['okänd referens', 'c1-s9'],
    ['referens till ett annat påståendes sida', 'c2-s1'],
    ['en kort adress i stället för referens', 'https://x.example/a'],
    ['tom referens', ' '],
  ])('%s godtas inte', async (_name, ref) => {
    const backend = fakeBackend({
      discover: discovery([
        { claim: CLAIM, urls: [URL_A] },
        { claim: 'Kommunen har vuxit varje år sedan 2015.', urls: [URL_B] },
      ]),
      assess: {
        assessments: [
          assessment('c1', { sources: [cite(ref, QUOTE_B)] }),
          assessment('c2', { sources: [cite('c2-s1', QUOTE_B)] }),
        ],
      },
    });
    const { response } = await run(backend, twoPages());
    expect(response.claims[0]).toMatchObject({ verdict: 'OTILLRACKLIGT_UNDERLAG', sources: [] });
    expect(response.claims[1]?.sources.map((source) => source.url)).toEqual([URL_B]);
  });

  it('titel, utgivare, datum och adress kommer från proxyns hämtning – aldrig från modellen', async () => {
    const backend = fakeBackend({
      discover: discovery([{ claim: CLAIM, urls: [URL_A] }]),
      assess: {
        assessments: [
          assessment('c1', {
            sources: [
              cite('c1-s1', QUOTE_A, {
                title: 'Påhittad titel',
                publisher: 'Påhittad myndighet',
                url: 'https://pahittad.example/rapport',
                publishedAt: '2026-12-01',
                retrievedAt: '2020-01-01T00:00:00.000Z',
                accessStatus: 'OPPNAD',
              }),
            ],
          }),
        ],
      },
    });
    const fetcher = fakeFetcher({
      [URL_A]: opened(URL_A, TEXT_A, {
        publishedAt: null,
        title: 'Befolkning 2023',
        siteName: 'Exempelstatistik',
      }),
    });
    const { response } = await run(backend, fetcher);
    expect(response.claims[0]?.sources).toEqual([
      expect.objectContaining({
        title: 'Befolkning 2023',
        publisher: 'Exempelstatistik',
        url: URL_A,
        // Sidan saknar datum: då anges inget datum.
        publishedAt: null,
        retrievedAt: RETRIEVED,
      }),
    ]);
    expect(JSON.stringify(response)).not.toMatch(/Påhittad|pahittad/);
  });

  it('samma sida kan inte räknas två gånger', async () => {
    const backend = fakeBackend({
      discover: discovery([{ claim: CLAIM, urls: [URL_A] }]),
      assess: {
        assessments: [
          assessment('c1', {
            sources: [
              cite('c1-s1', QUOTE_A),
              cite('c1-s1', QUOTE_A),
              cite('c1-s1', 'en ökning med 410 personer jämfört'),
            ],
          }),
        ],
      },
    });
    const { response, stats } = await run(backend, twoPages());
    expect(response.claims[0]?.sources).toHaveLength(1);
    expect(stats.citationsDropped).toBe(0);
  });

  it('två adresser som leder till samma sida blir en källa', async () => {
    const alias = 'https://statistik.example/kortlank';
    const backend = fakeBackend({
      discover: discovery([{ claim: CLAIM, urls: [alias, URL_A] }]),
      assess: (input) => {
        expect(input.claims[0]?.pages).toHaveLength(1);
        return {
          assessments: [assessment('c1', { sources: [cite('c1-s1', QUOTE_A), cite('c1-s2', QUOTE_A)] })],
        };
      },
    });
    const fetcher = fakeFetcher({
      [URL_A]: opened(URL_A, TEXT_A),
      [alias]: { ...opened(URL_A, TEXT_A), requestedUrl: alias },
    });
    const { response } = await run(backend, fetcher);
    expect(response.claims[0]?.sources.map((source) => source.url)).toEqual([URL_A]);
  });

  it('modellens bedömning utan några hänvisningar visas inte', async () => {
    const backend = fakeBackend({
      discover: discovery([{ claim: CLAIM, urls: [URL_A] }]),
      assess: {
        assessments: [
          assessment('c1', {
            verdict: 'MOTSAGS_AV_KALLOR',
            explanation: 'Jag vet att detta är fel.',
            sources: [],
          }),
        ],
      },
    });
    const { response } = await run(backend, twoPages());
    expect(response.claims[0]).toMatchObject({ verdict: 'OTILLRACKLIGT_UNDERLAG', confidence: 'LAG' });
    expect(JSON.stringify(response)).not.toContain('Jag vet att detta är fel');
  });
});

describe('vilka adresser proxyn besöker', () => {
  const INJECTED = 'https://angripare.example/samla?data=hemligt';

  it('en adress som inte kom från sökresultaten hämtas aldrig', async () => {
    const backend = fakeBackend({
      // Modellen föreslår en adress som stod i den markerade texten.
      discover: discovery([{ claim: CLAIM, urls: [INJECTED, URL_A] }], [URL_A, URL_B]),
      assess: { assessments: [assessment('c1', { sources: [cite('c1-s1', QUOTE_A)] })] },
    });
    const fetcher = fakeFetcher({
      [URL_A]: opened(URL_A, TEXT_A),
      [INJECTED]: opened(INJECTED, 'x'.repeat(100)),
    });
    const { response, stats } = await run(backend, fetcher);
    expect(fetcher.requested).toEqual([URL_A]);
    expect(stats.urlsDropped).toBe(1);
    expect(response.notes?.join(' ')).toMatch(/1 föreslagen adress/);
    expect(JSON.stringify(response)).not.toContain('angripare.example');
  });

  it('med den uttalade inställningen any-public hämtas även andra publika adresser', async () => {
    const backend = fakeBackend({
      discover: discovery([{ claim: CLAIM, urls: [INJECTED] }], []),
      assess: { assessments: [] },
    });
    const fetcher = fakeFetcher({ [INJECTED]: opened(INJECTED, 'x'.repeat(100)) });
    await run(backend, fetcher, { sourceUrlPolicy: 'any-public' });
    expect(fetcher.requested).toEqual([INJECTED]);
  });

  it.each([
    'javascript:alert(1)',
    'file:///etc/passwd',
    'ftp://statistik.example/fil',
    'data:text/html,<script>alert(1)</script>',
    'https://user:losen@statistik.example/',
    'inte en adress',
    'https://statistik.example/med blanksteg',
    '',
  ])('ogiltig adress hämtas aldrig: %j', async (bad) => {
    const backend = fakeBackend({ discover: discovery([{ claim: CLAIM, urls: [bad] }], [bad]) });
    const fetcher = fakeFetcher({});
    const { response } = await run(backend, fetcher, { sourceUrlPolicy: 'any-public' });
    expect(fetcher.requested).toEqual([]);
    expect(response.claims[0]?.verdict).toBe('OTILLRACKLIGT_UNDERLAG');
  });

  it('fragment påverkar inte jämförelsen och skickas inte', async () => {
    const backend = fakeBackend({
      discover: discovery([{ claim: CLAIM, urls: [`${URL_A}#avsnitt-2`] }], [URL_A]),
      assess: { assessments: [assessment('c1', { sources: [cite('c1-s1', QUOTE_A)] })] },
    });
    const fetcher = twoPages();
    await run(backend, fetcher);
    expect(fetcher.requested).toEqual([URL_A]);
  });

  it('högst tre sidor per påstående och ett tak för hela granskningen', async () => {
    const urls = (prefix: string): string[] =>
      Array.from({ length: 5 }, (_, i) => `https://${prefix}${i}.example/sida`);
    const backend = fakeBackend({
      discover: discovery([
        { claim: 'Påstående ett om Exempelköping.', urls: urls('a') },
        { claim: 'Påstående två om Exempelköping.', urls: urls('b') },
        { claim: 'Påstående tre om Exempelköping.', urls: urls('c') },
      ]),
    });
    const fetcher = fakeFetcher({});
    await run(backend, fetcher, { maxPagesPerClaim: 3, maxPagesTotal: 7 });
    expect(fetcher.requested).toHaveLength(7);
    expect(fetcher.requested.filter((url) => url.startsWith('https://a'))).toHaveLength(3);
    expect(fetcher.requested.filter((url) => url.startsWith('https://b'))).toHaveLength(3);
    expect(fetcher.requested.filter((url) => url.startsWith('https://c'))).toHaveLength(1);
  });

  it('samma adress för två påståenden hämtas en gång', async () => {
    const backend = fakeBackend({
      discover: discovery([
        { claim: CLAIM, urls: [URL_A] },
        { claim: 'Folkmängden ökade med 410 personer under 2023.', urls: [URL_A] },
      ]),
      assess: {
        assessments: [
          assessment('c1', { sources: [cite('c1-s1', QUOTE_A)] }),
          assessment('c2', { sources: [cite('c2-s1', 'en ökning med 410 personer jämfört med året innan')] }),
        ],
      },
    });
    const fetcher = twoPages();
    const { response, stats } = await run(backend, fetcher);
    expect(fetcher.requested).toEqual([URL_A]);
    expect(stats.pagesOpened).toBe(1);
    expect(response.claims.map((claim) => claim.sources.length)).toEqual([1, 1]);
  });

  it('åsikter och andra icke-sakpåståenden leder aldrig till hämtningar', async () => {
    const backend = fakeBackend({
      discover: discovery([
        { claim: 'Skatterna är för höga.', kind: 'ASIKT', urls: [URL_A] },
        { claim: 'Det här är den bästa kommunen.', kind: 'VARDERING', urls: [URL_B] },
        { claim: 'Nästa år kommer befolkningen att fördubblas.', kind: 'FORUTSAGELSE' },
        { claim: 'Vakna, Exempelköping!', kind: 'RETORIK' },
      ]),
    });
    const fetcher = twoPages();
    const { response, stats } = await run(backend, fetcher);
    expect(fetcher.requested).toEqual([]);
    expect(backend.assessInputs).toEqual([]);
    expect(
      response.claims.map((claim) => [claim.kind, claim.verdict, claim.confidence, claim.sources.length]),
    ).toEqual([
      ['ASIKT', 'INTE_KONTROLLERBART', 'MEDEL', 0],
      ['VARDERING', 'INTE_KONTROLLERBART', 'MEDEL', 0],
      ['FORUTSAGELSE', 'INTE_KONTROLLERBART', 'MEDEL', 0],
      ['RETORIK', 'INTE_KONTROLLERBART', 'MEDEL', 0],
    ]);
    expect(stats).toMatchObject({ claims: 4, factual: 0, pagesOpened: 0 });
  });
});

describe('källor som inte kan användas', () => {
  it('en källa som inte går att öppna redovisas – utan titel, typ eller hållning från modellen', async () => {
    const backend = fakeBackend({
      discover: discovery([{ claim: CLAIM, urls: [URL_A, URL_B] }]),
      assess: (input) => {
        expect(input.claims[0]?.pages.map((page) => page.url)).toEqual([URL_A]);
        return { assessments: [assessment('c1', { sources: [cite('c1-s1', QUOTE_A)] })] };
      },
    });
    const fetcher = fakeFetcher({
      [URL_A]: opened(URL_A, TEXT_A),
      [URL_B]: failed(URL_B, 'HTTP_STATUS', 404),
    });
    const { response, stats } = await run(backend, fetcher);
    expect(response.claims[0]?.sources).toEqual([
      expect.objectContaining({ url: URL_A, accessStatus: 'OPPNAD' }),
      {
        title: 'tidning.example',
        publisher: 'tidning.example',
        publishedAt: null,
        updatedAt: null,
        url: URL_B,
        retrievedAt: RETRIEVED,
        tier: 'OVRIGT',
        role: 'OBEROENDE_VERIFIERING',
        accessStatus: 'EJ_TILLGANGLIG',
        stance: 'NYANSERAR',
        userGenerated: false,
        quote: null,
      },
    ]);
    expect(stats).toMatchObject({ pagesOpened: 1, pagesFailed: 1 });

    const outcome = await throughExtension(response);
    expect(outcome.ok && outcome.result.claims[0]?.systemNotes).toContain('SOURCE_UNAVAILABLE');
    expect(outcome.ok && outcome.result.claims[0]?.sources[1]?.carrying).toBe(false);
  });

  it.each([
    'HTTP_STATUS',
    'TIMEOUT',
    'NETWORK',
    'CONTENT_TYPE',
    'EMPTY',
    'REDIRECTS',
    'LOGIN_PLATFORM',
  ] as const)(
    'när ingen sida går att öppna (%s) görs ingen bedömning och modellen tillfrågas inte',
    async (reason) => {
      const backend = fakeBackend({ discover: discovery([{ claim: CLAIM, urls: [URL_A, URL_B] }]) });
      const fetcher = fakeFetcher({ [URL_A]: failed(URL_A, reason), [URL_B]: failed(URL_B, reason) });
      const { response } = await run(backend, fetcher);
      expect(backend.assessInputs).toEqual([]);
      expect(response.claims[0]).toMatchObject({
        verdict: 'OTILLRACKLIGT_UNDERLAG',
        confidence: 'LAG',
        uncertainties: [NO_EVIDENCE.noneOpened.sv],
      });
      expect(response.claims[0]?.sources.map((source) => source.accessStatus)).toEqual([
        'EJ_TILLGANGLIG',
        'EJ_TILLGANGLIG',
      ]);
    },
  );

  it('adresser som stoppats av säkerhetsskäl visas inte som länkar', async () => {
    const internal = 'https://intern.example/admin';
    const backend = fakeBackend({ discover: discovery([{ claim: CLAIM, urls: [internal] }]) });
    const { response } = await run(backend, fakeFetcher({ [internal]: failed(internal, 'BLOCKED') }));
    expect(response.claims[0]).toMatchObject({ verdict: 'OTILLRACKLIGT_UNDERLAG', sources: [] });
    expect(JSON.stringify(response)).not.toContain('intern.example');
  });

  it('utan sökträffar: otillräckligt underlag, inga anrop', async () => {
    const backend = fakeBackend({ discover: discovery([{ claim: CLAIM, urls: [] }]) });
    const fetcher = fakeFetcher({});
    const { response } = await run(backend, fetcher);
    expect(fetcher.requested).toEqual([]);
    expect(backend.assessInputs).toEqual([]);
    expect(response.claims[0]).toMatchObject({
      verdict: 'OTILLRACKLIGT_UNDERLAG',
      uncertainties: [NO_EVIDENCE.noCandidates.sv],
      details: null,
    });
  });

  it('bedömning saknas för ett påstående: otillräckligt underlag i stället för gissning', async () => {
    const backend = fakeBackend({
      discover: discovery([{ claim: CLAIM, urls: [URL_A] }]),
      assess: { assessments: [assessment('c7', { sources: [cite('c7-s1', QUOTE_A)] })] },
    });
    const { response } = await run(backend, twoPages());
    expect(response.claims).toHaveLength(1);
    expect(response.claims[0]).toMatchObject({
      verdict: 'OTILLRACKLIGT_UNDERLAG',
      uncertainties: [NO_EVIDENCE.noAssessment.sv],
    });
  });

  it('källtyp bekräftas mot domänen; användargenererat innehåll märks alltid', async () => {
    const authority = 'https://www.scb.se/hitta-statistik/exempel';
    const blog = 'https://minblogg.example/inlagg';
    const wiki = 'https://sv.wikipedia.org/wiki/Exempel';
    const local = 'https://www.exempelkommun.example/statistik';
    const text = 'Den här sidan anger att folkmängden uppgick till 52 300 personer vid årets slut.';
    const quote = 'folkmängden uppgick till 52 300 personer vid årets slut';
    const backend = fakeBackend({
      discover: discovery([{ claim: CLAIM, urls: [authority, blog, wiki, local] }]),
      assess: {
        assessments: [
          assessment('c1', {
            sources: [
              cite('c1-s1', quote, { tier: 'OFFICIELL_STATISTIK' }),
              cite('c1-s2', quote, { tier: 'LAG_MYNDIGHET_DOMSTOL' }),
              cite('c1-s3', quote, { tier: 'OFFICIELL_STATISTIK', userGenerated: false }),
              cite('c1-s4', quote, { tier: 'OFFICIELL_STATISTIK' }),
            ],
          }),
        ],
      },
    });
    const fetcher = fakeFetcher(
      Object.fromEntries([authority, blog, wiki, local].map((url) => [url, opened(url, text)])),
    );
    const { response } = await run(backend, fetcher, {
      maxPagesPerClaim: 4,
      authorityDomains: ['exempelkommun.example'],
    });
    expect(
      response.claims[0]?.sources.map((source) => [
        new URL(source.url).hostname,
        source.tier,
        source.userGenerated,
      ]),
    ).toEqual([
      ['www.scb.se', 'OFFICIELL_STATISTIK', false],
      ['minblogg.example', 'OVRIGT', false],
      ['sv.wikipedia.org', 'OVRIGT', true],
      ['www.exempelkommun.example', 'OFFICIELL_STATISTIK', false],
    ]);
  });
});

describe('ogiltiga svar från språkmodellen', () => {
  const invalid = async (promise: Promise<unknown>): Promise<void> => {
    await expect(promise).rejects.toMatchObject({ name: 'BackendError', code: 'UPSTREAM_INVALID' });
  };

  it.each([
    ['ren text', 'Påståendet är BELAGT.'],
    ['null', null],
    ['lista', []],
    ['saknat fält', { claims: [{ claim: CLAIM, kind: 'SAKPASTAENDE' }] }],
    ['okänd typ', { claims: [{ claim: CLAIM, kind: 'FAKTA', urls: [] }] }],
    ['adresser som inte är text', { claims: [{ claim: CLAIM, kind: 'SAKPASTAENDE', urls: [42] }] }],
    [
      'för många påståenden',
      { claims: Array.from({ length: 21 }, () => ({ claim: CLAIM, kind: 'ASIKT', urls: [] })) },
    ],
  ])('sökfasen: %s', async (_name, candidates) => {
    const backend = fakeBackend({ discover: { candidates, searchResultUrls: [] } });
    await invalid(run(backend, fakeFetcher({})));
  });

  it.each([
    ['ren text', 'BELAGT'],
    ['null', null],
    ['påhittad etikett', { assessments: [assessment('c1', { verdict: 'SANT' })] }],
    ['typklassning som bedömning', { assessments: [assessment('c1', { verdict: 'INTE_KONTROLLERBART' })] }],
    ['procent som säkerhet', { assessments: [assessment('c1', { confidence: '97 %' })] }],
    ['tal som säkerhet', { assessments: [assessment('c1', { confidence: 0.97 })] }],
    ['saknad förklaring', { assessments: [{ ...assessment('c1'), explanation: undefined }] }],
    ['källor som inte är en lista', { assessments: [assessment('c1', { sources: 'alla källor' })] }],
    [
      'okänd hållning',
      { assessments: [assessment('c1', { sources: [cite('c1-s1', QUOTE_A, { stance: 'BEVISAR' })] })] },
    ],
    [
      'en lång adress i stället för referens',
      { assessments: [assessment('c1', { sources: [cite(URL_A, QUOTE_A)] })] },
    ],
  ])('bedömningen: %s', async (_name, raw) => {
    const backend = fakeBackend({ discover: discovery([{ claim: CLAIM, urls: [URL_A] }]), assess: raw });
    await invalid(run(backend, twoPages()));
  });

  it('fel från språkmodellen förs vidare med sin felkod', async () => {
    for (const code of [
      'REFUSED',
      'RATE_LIMITED',
      'NOT_CONFIGURED',
      'UPSTREAM_TIMEOUT',
      'UPSTREAM_ERROR',
    ] as const) {
      const backend = fakeBackend({
        discover: () => {
          throw new BackendError(code);
        },
      });
      await expect(run(backend, fakeFetcher({}))).rejects.toMatchObject({ code });
    }
  });

  it('fler uttalanden än gränsen: de första behandlas och det sägs tydligt', async () => {
    const backend = fakeBackend({
      discover: discovery(
        Array.from({ length: 11 }, (_, i) => ({
          claim: `Uttalande nummer ${i + 1} är bra.`,
          kind: 'VARDERING',
        })),
      ),
    });
    const { response } = await run(backend, fakeFetcher({}));
    expect(response.claims).toHaveLength(8);
    expect(response.notes?.join(' ')).toMatch(/endast de första 8 behandlades/);
  });

  it('text från modellen rensas från styrtecken och kapas', async () => {
    const backend = fakeBackend({
      discover: discovery([
        { claim: `Exempelköping\u0000 hade\u200B 52 300\n\ninvånare 2023.`, urls: [URL_A] },
      ]),
      assess: {
        assessments: [
          assessment('c1', {
            explanation: `Källan\u0007 anger\u202E uppgiften.`,
            confidenceReason: `En\u0000 källa.`,
            uncertainties: [`Osäkert\u0000 läge.`],
            sources: [cite('c1-s1', QUOTE_A)],
          }),
        ],
      },
    });
    const { response } = await run(backend, twoPages());
    const json = JSON.stringify(response.claims[0]);
    expect(json).not.toMatch(/\\u0000|\\u0007|\\u200b|\\u202e/i);
    expect(response.claims[0]?.claim).toBe('Exempelköping hade 52 300 invånare 2023.');
  });
});

describe('avbrytning', () => {
  it('en redan avbruten begäran gör inga anrop alls', async () => {
    const backend = fakeBackend({ discover: discovery([{ claim: CLAIM, urls: [URL_A] }]) });
    const fetcher = twoPages();
    await expect(run(backend, fetcher, {}, request(), AbortSignal.abort())).rejects.toMatchObject({
      code: 'ABORTED',
    });
    expect(backend.discoverInputs).toEqual([]);
    expect(fetcher.requested).toEqual([]);
  });

  it('avbrott under sökningen stoppar innan någon sida hämtas', async () => {
    const controller = new AbortController();
    const backend = fakeBackend({
      discover: () => {
        controller.abort();
        return discovery([{ claim: CLAIM, urls: [URL_A] }]);
      },
    });
    const fetcher = twoPages();
    await expect(run(backend, fetcher, {}, request(), controller.signal)).rejects.toMatchObject({
      code: 'ABORTED',
    });
    expect(fetcher.requested).toEqual([]);
    expect(backend.assessInputs).toEqual([]);
  });

  it('avbrott under hämtningen stoppar innan bedömningen', async () => {
    const controller = new AbortController();
    const backend = fakeBackend({
      discover: discovery([{ claim: CLAIM, urls: [URL_A, URL_B] }]),
      assess: { assessments: [] },
    });
    const fetcher: FakeFetcher = {
      requested: [],
      fetch(url) {
        this.requested.push(url);
        controller.abort();
        return Promise.reject(new Error('aborted'));
      },
    };
    await expect(run(backend, fetcher, {}, request(), controller.signal)).rejects.toMatchObject({
      code: 'ABORTED',
    });
    expect(backend.assessInputs).toEqual([]);
  });

  it('ett oväntat fel i hämtaren blir en felkod, inte en krasch', async () => {
    const backend = fakeBackend({ discover: discovery([{ claim: CLAIM, urls: [URL_A] }]) });
    const fetcher: FakeFetcher = { requested: [], fetch: () => Promise.reject(new TypeError('oväntat')) };
    await expect(run(backend, fetcher)).rejects.toMatchObject({
      name: 'BackendError',
      code: 'UPSTREAM_ERROR',
    });
  });
});

describe('politisk symmetri i proxyns kontroll', () => {
  const ACTORS = ['A-partiet', 'B-partiet', 'regeringen', 'oppositionen', 'ministern', 'oppositionsledaren'];

  it.each(['BELAGT', 'MOTSAGS_AV_KALLOR', 'MISSVISANDE_UTAN_SAMMANHANG', 'OBESTYRKT'] as const)(
    'samma underlag ger samma utfall oavsett avsändare (%s)',
    async (verdict) => {
      const outputs: string[] = [];
      for (const actor of ACTORS) {
        const claimText = `${actor} uppger att arbetslösheten i Exempelköping var 6,1 procent 2023.`;
        // Två olika sidor med olika formuleringar – annars vore de en och samma källa.
        const pageText = `Arbetslösheten i Exempelköping var 6,1 procent under 2023 enligt den syntetiska arbetsmarknadsstatistiken. ${actor} har kommenterat siffran.`;
        const otherText = `Årsmedeltalet för arbetslösheten i Exempelköping 2023 blev 6,1 procent, visar den syntetiska årsrapporten. ${actor} nämns i rapportens förord.`;
        const second =
          verdict === 'MOTSAGS_AV_KALLOR'
            ? 'MOTSAGER'
            : verdict === 'MISSVISANDE_UTAN_SAMMANHANG'
              ? 'NYANSERAR'
              : 'STODER';
        const backend = fakeBackend({
          discover: discovery([{ claim: claimText, urls: [URL_A, URL_B] }]),
          assess: {
            assessments: [
              assessment('c1', {
                verdict,
                sources: [
                  cite('c1-s1', 'Arbetslösheten i Exempelköping var 6,1 procent under 2023', {
                    stance: verdict === 'MOTSAGS_AV_KALLOR' ? 'MOTSAGER' : 'STODER',
                    tier: 'OFFICIELL_STATISTIK',
                  }),
                  cite('c1-s2', 'arbetslösheten i Exempelköping 2023 blev 6,1 procent', {
                    stance: second,
                    tier: 'OFFICIELL_STATISTIK',
                  }),
                ],
              }),
            ],
          },
        });
        const fetcher = fakeFetcher({ [URL_A]: opened(URL_A, pageText), [URL_B]: opened(URL_B, otherText) });
        const { response, stats } = await run(backend, fetcher, {
          authorityDomains: ['statistik.example', 'tidning.example'],
        });
        const outcome = await runFactCheck(claimText, fixedProvider(response), {
          language: 'sv',
          now,
          newId: () => 'id',
        });
        expect(outcome.ok).toBe(true);
        outputs.push(JSON.stringify({ outcome, stats }).replaceAll(actor, '<AKTÖR>'));
      }
      expect(new Set(outputs).size).toBe(1);
      expect(outputs[0]).toContain(`"verdict":"${verdict}"`);
    },
  );
});

describe('loggstatistiken', () => {
  it('innehåller bara antal – aldrig text, adresser eller påståenden', async () => {
    const backend = fakeBackend({
      discover: discovery([{ claim: CLAIM, urls: [URL_A, URL_B] }]),
      assess: { assessments: [supported()] },
    });
    const { stats } = await run(backend, twoPages());
    for (const value of Object.values(stats)) expect(typeof value).toBe('number');
    expect(JSON.stringify(stats)).not.toMatch(/Exempelköping|example|52/);
  });
});

describe('att utdraget står på sidan betyder inte att sidan stöder påståendet', () => {
  const URL_C = 'https://nyheter.example/artikel';
  const QUOTE = 'Exempelköpings kommun hade 52 300 invånare vid utgången av 2023';

  /** Kör ett påstående mot sidor med given text; modellen påstår att alla stöder det. */
  async function withPages(texts: string[], config: Partial<PipelineConfig> = {}, text = CLAIM) {
    const urls = [URL_A, URL_B, URL_C].slice(0, texts.length);
    const backend = fakeBackend({
      discover: discovery([{ claim: CLAIM, urls }]),
      assess: {
        assessments: [assessment('c1', { sources: urls.map((_, index) => cite(`c1-s${index + 1}`, QUOTE)) })],
      },
    });
    const pages = Object.fromEntries(urls.map((url, index) => [url, opened(url, texts[index] ?? '')]));
    const { response } = await run(backend, fakeFetcher(pages), config, request(text));
    const outcome = await runFactCheck(text, fixedProvider(response), { language: 'sv', now });
    if (!outcome.ok) throw new Error(outcome.error.code);
    return { claim: response.claims[0]!, checked: outcome.result.claims[0]! };
  }

  it('sidor som bara återger uttalandet: modellens "belagt" blir "obestyrkt"', async () => {
    const { claim, checked } = await withPages([
      `Kommunalrådet sa att ${QUOTE}. Uppgiften har inte kunnat bekräftas.`,
      `– Jag kan säga att ${QUOTE}, säger kommunalrådet till den syntetiska tidningen.`,
    ]);
    // Proxyn lämnar modellens etikett orörd men räknar inte sidorna som stöd …
    expect(claim.verdict).toBe('BELAGT');
    expect(claim.sources.map((source) => source.stance)).toEqual(['NYANSERAR', 'NYANSERAR']);
    expect(claim.uncertainties).toContain(NOTES.reportedSpeech.sv);
    // … och tilläggets regler sänker därför bedömningen.
    expect(checked).toMatchObject({ verdict: 'OBESTYRKT', originalVerdict: 'BELAGT', confidence: 'LAG' });
    expect(checked.explanation).toBe('');
  });

  it('en sida som avfärdar uppgiften räknas inte som stöd', async () => {
    const { claim, checked } = await withPages([
      `Det är en myt att ${QUOTE}. Rätt siffra finns i registret.`,
    ]);
    expect(claim.sources[0]?.stance).toBe('NYANSERAR');
    expect(claim.uncertainties).toContain(NOTES.dismissed.sv);
    expect(checked.verdict).not.toBe('BELAGT');
  });

  it('en sida där påståendets tal inte finns räknas inte som stöd', async () => {
    const backend = fakeBackend({
      discover: discovery([{ claim: CLAIM, urls: [URL_A, URL_B] }]),
      assess: {
        assessments: [
          assessment('c1', {
            sources: [
              cite('c1-s1', 'uppgick den 31 december 2023 till 49 800 personer', {
                tier: 'OFFICIELL_STATISTIK',
              }),
              cite('c1-s2', 'hade Exempelköpings kommun 52 300 invånare vid årsskiftet'),
            ],
          }),
        ],
      },
    });
    const fetcher = fakeFetcher({
      [URL_A]: opened(
        URL_A,
        'Folkmängden uppgick den 31 december 2023 till 49 800 personer enligt registret.',
      ),
      [URL_B]: opened(URL_B, 'Enligt tidningen hade Exempelköpings kommun 52 300 invånare vid årsskiftet.'),
    });
    const { response } = await run(backend, fetcher, { authorityDomains: ['statistik.example'] });
    // Den ena sidan har en annan siffra, den andra saknar årtalet.
    expect(response.claims[0]?.sources.map((source) => source.stance)).toEqual(['NYANSERAR', 'NYANSERAR']);
    expect(response.claims[0]?.uncertainties).toContain(NOTES.numbersMissing.sv);
    const outcome = await throughExtension(response);
    expect(outcome.ok && outcome.result.claims[0]?.verdict).toBe('OBESTYRKT');
  });

  it('en sida som innehåller hela den markerade texten kan inte bekräfta sig själv', async () => {
    const selection = `${CLAIM} Det är den högsta siffran någonsin, och ökningen väntas fortsätta under de kommande åren enligt inlägget.`;
    expect(selection.length).toBeGreaterThanOrEqual(120);
    const copy = `Delat inlägg: ${selection} Dela gärna vidare.`;
    const { claim, checked } = await withPages([copy, `Samma text igen. ${selection}`], {}, selection);
    expect(claim.sources.map((source) => source.role)).toEqual(['PARTSKALLA', 'PARTSKALLA']);
    expect(claim.uncertainties).toContain(NOTES.sameText.sv);
    expect(checked).toMatchObject({ verdict: 'OBESTYRKT', originalVerdict: 'BELAGT' });
    expect(checked.systemNotes).toEqual(
      expect.arrayContaining(['NO_INDEPENDENT_SUPPORT', 'PARTY_SOURCE_LIMITED']),
    );
  });

  it('kontrollerna kan bara försvaga en källa – en motsägande eller nyanserande källa uppvärderas aldrig', async () => {
    const backend = fakeBackend({
      discover: discovery([{ claim: CLAIM, urls: [URL_A, URL_B] }]),
      assess: {
        assessments: [
          assessment('c1', {
            verdict: 'OBESTYRKT',
            confidence: 'LAG',
            sources: [
              cite('c1-s1', QUOTE_A, { stance: 'MOTSAGER' }),
              cite('c1-s2', QUOTE_B, { stance: 'NYANSERAR' }),
            ],
          }),
        ],
      },
    });
    const { response } = await run(backend, twoPages());
    expect(response.claims[0]?.sources.map((source) => source.stance)).toEqual(['MOTSAGER', 'NYANSERAR']);
  });
});

describe('källtyp och roll bestäms av proxyn', () => {
  it('"faktagranskare" på en okänd domän blir journalistik, och ett partis webbplats blir partskälla', async () => {
    const parties = [
      'https://www.socialdemokraterna.se/nyheter/befolkning',
      'https://moderaterna.se/nyheter/befolkning',
    ];
    const backend = fakeBackend({
      discover: discovery([{ claim: CLAIM, urls: [URL_B, ...parties] }]),
      assess: {
        assessments: [
          assessment('c1', {
            sources: [
              cite('c1-s1', QUOTE_B, { tier: 'FAKTAGRANSKARE' }),
              cite('c1-s2', QUOTE_A, { tier: 'LAG_MYNDIGHET_DOMSTOL', role: 'OBEROENDE_VERIFIERING' }),
              cite('c1-s3', QUOTE_A, { tier: 'FAKTAGRANSKARE', role: 'PRIMARKALLA' }),
            ],
          }),
        ],
      },
    });
    const fetcher = fakeFetcher({
      [URL_B]: opened(URL_B, TEXT_B),
      [parties[0]!]: opened(parties[0]!, TEXT_A),
      [parties[1]!]: opened(parties[1]!, TEXT_A),
    });
    const { response } = await run(backend, fetcher);
    expect(response.claims[0]?.sources.map((source) => [source.tier, source.role])).toEqual([
      ['JOURNALISTIK', 'OBEROENDE_VERIFIERING'],
      ['OVRIGT', 'PARTSKALLA'],
      ['JOURNALISTIK', 'PARTSKALLA'],
    ]);
    // Partiernas egna sidor kan inte ensamma bära slutsatsen, och en ensam tidning räcker inte.
    const outcome = await throughExtension(response);
    expect(outcome.ok && outcome.result.claims[0]).toMatchObject({
      verdict: 'OBESTYRKT',
      originalVerdict: 'BELAGT',
    });
  });
});

describe('proxyns svar håller alltid tilläggets schema', () => {
  it('en förklaring som blir tom efter rensning ersätts med en hänvisning till källorna', async () => {
    const backend = fakeBackend({
      discover: discovery([{ claim: CLAIM, urls: [URL_A, URL_B] }]),
      assess: {
        assessments: [{ ...supported(), explanation: '\u200B\u200B \u202E', confidenceReason: '\u200B' }],
      },
    });
    const { response } = await run(backend, twoPages());
    expect(response.claims[0]?.explanation).toBe(NOTES.noExplanation.sv);
    expect(response.claims[0]?.confidenceReason).toBe(NO_EVIDENCE.reason.sv);
    expect(validate(ProviderResponseSchema, response)).not.toBeNull();
  });

  it('ett svar som tillägget skulle underkänna stoppas redan i proxyn', async () => {
    const backend = fakeBackend({
      discover: discovery([{ claim: CLAIM, urls: [URL_A] }]),
      assess: { assessments: [assessment('c1', { sources: [cite('c1-s1', QUOTE_A)] })] },
    });
    // En sidhämtare som lämnar en ogiltig tidsstämpel: källan vore ogiltig i tillägget.
    const fetcher = fakeFetcher({ [URL_A]: opened(URL_A, TEXT_A, { retrievedAt: 'i går' }) });
    await expect(run(backend, fetcher)).rejects.toMatchObject({ code: 'UPSTREAM_INVALID' });
  });
});
