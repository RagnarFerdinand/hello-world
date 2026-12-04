import { describe, expect, it } from 'vitest';
import { applyEvidenceRules, normalizeSources } from '../../src/core/guardrails';
import { LIMITS } from '../../src/core/limits';
import {
  CONFIDENCES,
  SOURCE_ROLES,
  SOURCE_TIERS,
  STANCES,
  STATEMENT_KINDS,
  VERDICTS,
} from '../../src/core/schema';
import type { Confidence, ProviderClaim, ProviderSource, Verdict } from '../../src/core/types';
import { claim, NOW, source } from '../helpers/builders';

const check = (input: ProviderClaim) => applyEvidenceRules(input, NOW);

describe('kategoriska etiketter kräver bärande källor', () => {
  it('låter BELAGT stå kvar med två oberoende, öppnade, daterade källor', () => {
    const result = check(claim());
    expect(result.verdict).toBe('BELAGT');
    expect(result.confidence).toBe('HOG');
    expect(result.originalVerdict).toBeNull();
    expect(result.systemNotes).toEqual([]);
  });

  it.each(['BELAGT', 'DELVIS_BELAGT', 'MISSVISANDE_UTAN_SAMMANHANG', 'MOTSAGS_AV_KALLOR'] as const)(
    '%s utan några källor blir OTILLRÄCKLIGT UNDERLAG med låg säkerhet',
    (verdict) => {
      const result = check(claim({ verdict, sources: [], confidence: 'HOG' }));
      expect(result.verdict).toBe('OTILLRACKLIGT_UNDERLAG');
      expect(result.confidence).toBe('LAG');
      expect(result.originalVerdict).toBe(verdict);
      expect(result.systemNotes).toEqual(
        expect.arrayContaining(['NO_USABLE_SOURCES', 'VERDICT_ADJUSTED', 'CONFIDENCE_LOWERED']),
      );
    },
  );

  it('en källa som inte kunde öppnas räknas inte', () => {
    const result = check(claim({ sources: [source({ accessStatus: 'EJ_TILLGANGLIG' })] }));
    expect(result.verdict).toBe('OTILLRACKLIGT_UNDERLAG');
    expect(result.systemNotes).toEqual(expect.arrayContaining(['SOURCE_UNAVAILABLE', 'NO_USABLE_SOURCES']));
    expect(result.sources[0]?.carrying).toBe(false);
  });

  it('enbart blogg/sociala medier kan inte bära slutsatsen', () => {
    const result = check(
      claim({ sources: [source({ userGenerated: true }), source({ userGenerated: true })] }),
    );
    expect(result.verdict).toBe('OBESTYRKT');
    expect(result.confidence).toBe('LAG');
    expect(result.systemNotes).toEqual(expect.arrayContaining(['UGC_NOT_COUNTED', 'NO_INDEPENDENT_SUPPORT']));
  });

  it('en parts egen webbplats kan inte ensam belägga partens beskrivning', () => {
    const result = check(claim({ sources: [source({ role: 'PARTSKALLA', tier: 'PRIMARDOKUMENT' })] }));
    expect(result.verdict).toBe('OBESTYRKT');
    expect(result.systemNotes).toEqual(
      expect.arrayContaining(['PARTY_SOURCE_LIMITED', 'NO_INDEPENDENT_SUPPORT']),
    );
  });

  it('en partskälla plus en oberoende källa räcker, men bara den oberoende räknas', () => {
    const result = check(claim({ sources: [source({ role: 'PARTSKALLA' }), source()] }));
    expect(result.verdict).toBe('BELAGT');
    expect(result.confidence).toBe('MEDEL'); // bara EN bärande källa
    expect(result.systemNotes).toEqual(expect.arrayContaining(['SINGLE_SOURCE', 'PARTY_SOURCE_LIMITED']));
  });

  it('BELAGT när en trovärdig källa säger emot blir OBESTYRKT och oenigheten visas', () => {
    const result = check(claim({ sources: [source(), source({ stance: 'MOTSAGER' })] }));
    expect(result.verdict).toBe('OBESTYRKT');
    expect(result.systemNotes).toContain('SOURCES_CONFLICT');
    expect(result.sources.map((s) => s.stance).sort()).toEqual(['MOTSAGER', 'STODER']);
  });

  it('MOTSÄGS när en trovärdig källa stöder blir OBESTYRKT', () => {
    const result = check(
      claim({
        verdict: 'MOTSAGS_AV_KALLOR',
        sources: [source({ stance: 'MOTSAGER' }), source({ stance: 'STODER' })],
      }),
    );
    expect(result.verdict).toBe('OBESTYRKT');
    expect(result.systemNotes).toContain('SOURCES_CONFLICT');
  });

  it('MOTSÄGS kräver en bärande källa som faktiskt motsäger', () => {
    const onlySupport = check(
      claim({ verdict: 'MOTSAGS_AV_KALLOR', sources: [source({ stance: 'NYANSERAR' })] }),
    );
    expect(onlySupport.verdict).toBe('OTILLRACKLIGT_UNDERLAG');
    const ugc = check(
      claim({ verdict: 'MOTSAGS_AV_KALLOR', sources: [source({ stance: 'MOTSAGER', userGenerated: true })] }),
    );
    expect(ugc.verdict).toBe('OTILLRACKLIGT_UNDERLAG');
    expect(ugc.systemNotes).toContain('NO_INDEPENDENT_SUPPORT');
  });

  it('DELVIS BELAGT får ha källor åt båda håll', () => {
    const result = check(
      claim({
        verdict: 'DELVIS_BELAGT',
        sources: [source(), source({ stance: 'MOTSAGER' })],
        confidence: 'MEDEL',
      }),
    );
    expect(result.verdict).toBe('DELVIS_BELAGT');
  });

  it('MISSVISANDE kräver minst en bärande källa', () => {
    expect(
      check(claim({ verdict: 'MISSVISANDE_UTAN_SAMMANHANG', sources: [source({ stance: 'NYANSERAR' })] }))
        .verdict,
    ).toBe('MISSVISANDE_UTAN_SAMMANHANG');
    expect(
      check(claim({ verdict: 'MISSVISANDE_UTAN_SAMMANHANG', sources: [source({ role: 'PARTSKALLA' })] }))
        .verdict,
    ).toBe('OTILLRACKLIGT_UNDERLAG');
  });
});

describe('säkerhetsgraden får inte överstiga underlaget', () => {
  it('en enda källa ger högst Medel', () => {
    const result = check(claim({ sources: [source()] }));
    expect(result.verdict).toBe('BELAGT');
    expect(result.confidence).toBe('MEDEL');
    expect(result.systemNotes).toEqual(expect.arrayContaining(['SINGLE_SOURCE', 'CONFIDENCE_LOWERED']));
  });

  it('två sidor från samma domän räknas som en källa', () => {
    const result = check(
      claim({
        sources: [
          source({ url: 'https://www.exempel.example.org/a' }),
          source({ url: 'https://data.exempel.example.org/b' }),
        ],
      }),
    );
    expect(result.confidence).toBe('MEDEL');
    expect(result.systemNotes).toContain('SINGLE_SOURCE');
  });

  it('två domäner med samma utgivare räknas som en källa', () => {
    const result = check(
      claim({ sources: [source({ publisher: 'Samma Utgivare' }), source({ publisher: 'samma  utgivare' })] }),
    );
    expect(result.confidence).toBe('MEDEL');
  });

  it('enbart odaterade källor ger högst Medel', () => {
    const result = check(claim({ sources: [source({ publishedAt: null }), source({ publishedAt: null })] }));
    expect(result.confidence).toBe('MEDEL');
    expect(result.systemNotes).toEqual(expect.arrayContaining(['UNDATED_SOURCES', 'SOURCE_UNDATED']));
  });

  it('OBESTYRKT kan aldrig ha hög säkerhet och OTILLRÄCKLIGT alltid låg', () => {
    expect(check(claim({ verdict: 'OBESTYRKT', confidence: 'HOG' })).confidence).toBe('MEDEL');
    expect(
      check(claim({ verdict: 'OTILLRACKLIGT_UNDERLAG', confidence: 'HOG', sources: [] })).confidence,
    ).toBe('LAG');
  });

  it('höjer aldrig en låg säkerhetsgrad', () => {
    expect(check(claim({ confidence: 'LAG' })).confidence).toBe('LAG');
  });
});

describe('åsikter, värderingar, förutsägelser och retorik', () => {
  it.each(['ASIKT', 'VARDERING', 'FORUTSAGELSE', 'RETORIK'] as const)(
    '%s kan aldrig få en sanningsetikett, även om providern försöker',
    (kind) => {
      const result = check(claim({ kind, verdict: 'BELAGT' }));
      expect(result.verdict).toBe('INTE_KONTROLLERBART');
      expect(result.originalVerdict).toBe('BELAGT');
      expect(result.systemNotes).toContain('KIND_NOT_CHECKABLE');
      expect(result.confidence).toBe('LAG');
    },
  );

  it('rör inte en korrekt klassad åsikt', () => {
    const result = check(
      claim({ kind: 'ASIKT', verdict: 'INTE_KONTROLLERBART', sources: [], confidence: 'MEDEL' }),
    );
    expect(result.verdict).toBe('INTE_KONTROLLERBART');
    expect(result.originalVerdict).toBeNull();
    expect(result.confidence).toBe('MEDEL');
  });

  it('klassningen av typ kan inte kontrolleras mot källor och får därför aldrig hög säkerhet', () => {
    const result = check(
      claim({ kind: 'ASIKT', verdict: 'INTE_KONTROLLERBART', sources: [], confidence: 'HOG' }),
    );
    expect(result.confidence).toBe('MEDEL');
    expect(result.systemNotes).toContain('CONFIDENCE_LOWERED');
    // Samma sak om providern kallar ett sakpåstående "inte kontrollerbart".
    const dodge = check(claim({ kind: 'SAKPASTAENDE', verdict: 'INTE_KONTROLLERBART', confidence: 'HOG' }));
    expect(dodge.confidence).toBe('MEDEL');
  });
});

describe('bedöm påståendet, inte personen', () => {
  it.each([
    'Politikern ljuger medvetet om siffrorna.',
    'Avsändaren är en lögnare.',
    'Hon försöker avsiktligt vilseleda väljarna.',
    'The minister is lying about the figures.',
    'He deliberately misled the public.',
    'Uttalandet är oärligt.',
  ])('avvisar förklaring med personomdöme: %s', (explanation) => {
    const result = check(claim({ explanation }));
    expect(result.systemNotes).toContain('PERSONAL_JUDGEMENT_REJECTED');
    expect(result.explanation).toBe('');
    expect(result.supporting).toEqual([]);
    expect(result.verdict).toBe('OTILLRACKLIGT_UNDERLAG');
    expect(result.confidence).toBe('LAG');
  });

  it('upptäcker personomdömen även i stödpunkter, osäkerheter och motivering', () => {
    for (const field of ['supporting', 'contradicting', 'uncertainties'] as const) {
      expect(check(claim({ [field]: ['Personen är oärlig.'] })).systemNotes).toContain(
        'PERSONAL_JUDGEMENT_REJECTED',
      );
    }
    expect(check(claim({ confidenceReason: 'Han ljuger ofta.' })).systemNotes).toContain(
      'PERSONAL_JUDGEMENT_REJECTED',
    );
    expect(check(claim({ details: 'Hon är en bluffmakare.' })).systemNotes).toContain(
      'PERSONAL_JUDGEMENT_REJECTED',
    );
  });

  it('tillåter ordet när själva påståendet handlar om det', () => {
    const result = check(
      claim({
        claim: 'Ministern kallade oppositionsledaren lögnare i debatten.',
        explanation: 'Protokollet visar att ministern använde ordet lögnare i debatten.',
      }),
    );
    expect(result.systemNotes).not.toContain('PERSONAL_JUDGEMENT_REJECTED');
    expect(result.verdict).toBe('BELAGT');
  });
});

describe('källhantering', () => {
  it.each([
    'javascript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'file:///etc/passwd',
    'chrome-extension://abc/panel.html',
    'https://user:pass@example.org/',
    'inte en adress',
    '',
  ])('tar bort källa med otillåten adress: %j', (url) => {
    const { sources, notes } = normalizeSources([source({ url }), source()], NOW);
    expect(sources).toHaveLength(1);
    expect(notes.has('INVALID_SOURCE_REMOVED')).toBe(true);
    expect(sources.every((s) => /^https?:\/\//.test(s.url))).toBe(true);
  });

  it('en borttagen ogiltig källa kan sänka etiketten', () => {
    const result = check(claim({ sources: [source({ url: 'javascript:alert(1)' })] }));
    expect(result.verdict).toBe('OTILLRACKLIGT_UNDERLAG');
    expect(result.sources).toHaveLength(0);
  });

  it('tar bort källor "hämtade" i framtiden eller utan titel/utgivare', () => {
    const future = normalizeSources([source({ retrievedAt: '2027-01-01T00:00:00Z' })], NOW);
    expect(future.sources).toHaveLength(0);
    expect(normalizeSources([source({ title: '\u200B \u200B' })], NOW).sources).toHaveLength(0);
    expect(normalizeSources([source({ publisher: '   ' })], NOW).sources).toHaveLength(0);
  });

  it('behandlar ett publiceringsdatum i framtiden som okänt', () => {
    const { sources } = normalizeSources(
      [source({ publishedAt: '2031-05-01', updatedAt: '2031-06-01' })],
      NOW,
    );
    expect(sources[0]?.publishedAt).toBeNull();
    expect(sources[0]?.updatedAt).toBeNull();
  });

  it('slår ihop dubbletter och visar värdnamnet', () => {
    const { sources } = normalizeSources(
      [source({ url: 'https://example.org/a' }), source({ url: 'https://EXAMPLE.org/a' })],
      NOW,
    );
    expect(sources).toHaveLength(1);
    expect(sources[0]?.hostname).toBe('example.org');
  });

  it('sorterar bärande källor först och därefter enligt källprioritet', () => {
    const { sources } = normalizeSources(
      [
        source({ tier: 'OVRIGT', title: 'övrigt' }),
        source({ tier: 'JOURNALISTIK', title: 'journalistik' }),
        source({ tier: 'LAG_MYNDIGHET_DOMSTOL', title: 'blogg om lagen', userGenerated: true }),
        source({ tier: 'VETENSKAP', title: 'studie' }),
        source({ tier: 'LAG_MYNDIGHET_DOMSTOL', title: 'lag' }),
        source({ tier: 'OFFICIELL_STATISTIK', title: 'statistik' }),
      ],
      NOW,
    );
    expect(sources.map((s) => s.title)).toEqual([
      'lag',
      'statistik',
      'studie',
      'journalistik',
      'övrigt',
      'blogg om lagen',
    ]);
  });

  it('kapar källistan utan att dölja en motsägande källa', () => {
    const supporting = Array.from({ length: 12 }, () => source({ tier: 'LAG_MYNDIGHET_DOMSTOL' }));
    const contradicting = source({ tier: 'OVRIGT', stance: 'MOTSAGER', title: 'motsäger' });
    const { sources, notes } = normalizeSources([...supporting, contradicting], NOW);
    expect(sources).toHaveLength(LIMITS.maxSourcesPerClaim);
    expect(notes.has('SOURCES_TRIMMED')).toBe(true);
    expect(sources.some((s) => s.stance === 'MOTSAGER')).toBe(true);
    // …och därmed kan BELAGT inte stå kvar.
    const result = check(claim({ sources: [...supporting, contradicting] }));
    expect(result.verdict).toBe('OBESTYRKT');
  });

  it('rensar dolda tecken och kapar långa fält i källor', () => {
    const { sources } = normalizeSources(
      [
        source({
          title: `Ti\u202Etel ${'x'.repeat(400)}`,
          quote: `ci\u200Btat ${'y'.repeat(900)}`.slice(0, 600),
        }),
      ],
      NOW,
    );
    expect(sources[0]?.title.length).toBeLessThanOrEqual(200);
    expect(sources[0]?.title.startsWith('Titel')).toBe(true);
    expect(sources[0]?.quote?.length).toBeLessThanOrEqual(400);
    expect(sources[0]?.quote?.startsWith('citat')).toBe(true);
  });
});

describe('förklaringens längd', () => {
  it('kapar en lång förklaring till 120 ord och lägger hela texten under "Visa mer"', () => {
    const long = Array.from({ length: 300 }, (_, i) => `ord${i}`).join(' ');
    const result = check(claim({ explanation: long }));
    expect(result.explanation.split(/\s+/).length).toBeLessThanOrEqual(LIMITS.maxExplanationWords + 1);
    expect(result.systemNotes).toContain('EXPLANATION_TRIMMED');
    expect(result.details).toContain('ord299');
  });

  it('begränsar antalet punkter i listorna', () => {
    const result = check(claim({ supporting: Array.from({ length: 12 }, (_, i) => `punkt ${i}`) }));
    expect(result.supporting).toHaveLength(LIMITS.maxListItems);
  });
});

describe('reglerna kan bara göra bedömningen försiktigare (egenskapstest)', () => {
  /** Hur kategorisk en etikett är. Reglerna får aldrig höja värdet. */
  const strength: Record<Verdict, number> = {
    BELAGT: 3,
    MOTSAGS_AV_KALLOR: 3,
    DELVIS_BELAGT: 2,
    MISSVISANDE_UTAN_SAMMANHANG: 2,
    OBESTYRKT: 1,
    OTILLRACKLIGT_UNDERLAG: 0,
    INTE_KONTROLLERBART: 0,
  };
  const rank: Record<Confidence, number> = { LAG: 0, MEDEL: 1, HOG: 2 };

  // Deterministisk slumpgenerator så att testet är reproducerbart.
  let seed = 20261204;
  const random = (): number => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0x100000000;
  };
  const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)] as T;

  const randomSource = (): ProviderSource =>
    source({
      tier: pick(SOURCE_TIERS),
      role: pick(SOURCE_ROLES),
      stance: pick(STANCES),
      accessStatus: random() < 0.75 ? 'OPPNAD' : 'EJ_TILLGANGLIG',
      userGenerated: random() < 0.25,
      publishedAt: random() < 0.7 ? '2024-01-15' : null,
      url:
        random() < 0.9
          ? `https://d${Math.floor(random() * 6)}.example/p${Math.floor(random() * 50)}`
          : 'javascript:x',
      publisher: `Utgivare ${Math.floor(random() * 6)}`,
    });

  it('2000 slumpade svar: etiketten blir aldrig mer kategorisk och säkerheten aldrig högre', () => {
    let seenHigh = 0;
    for (let i = 0; i < 2000; i += 1) {
      const input = claim({
        kind: random() < 0.75 ? 'SAKPASTAENDE' : pick(STATEMENT_KINDS),
        verdict: pick(VERDICTS),
        confidence: pick(CONFIDENCES),
        sources: Array.from({ length: Math.floor(random() * 6) }, randomSource),
      });
      const result = check(input);

      expect(strength[result.verdict]).toBeLessThanOrEqual(strength[input.verdict]);
      expect(rank[result.confidence]).toBeLessThanOrEqual(rank[input.confidence]);

      const carrying = result.sources.filter((s) => s.carrying);
      if (result.verdict === 'BELAGT') {
        expect(carrying.some((s) => s.stance === 'STODER')).toBe(true);
        expect(carrying.some((s) => s.stance === 'MOTSAGER')).toBe(false);
      }
      if (result.verdict === 'MOTSAGS_AV_KALLOR') {
        expect(carrying.some((s) => s.stance === 'MOTSAGER')).toBe(true);
        expect(carrying.some((s) => s.stance === 'STODER')).toBe(false);
      }
      if (result.verdict === 'DELVIS_BELAGT') expect(carrying.some((s) => s.stance === 'STODER')).toBe(true);
      if (result.verdict === 'MISSVISANDE_UTAN_SAMMANHANG') expect(carrying.length).toBeGreaterThan(0);
      if (input.kind !== 'SAKPASTAENDE') expect(result.verdict).toBe('INTE_KONTROLLERBART');
      if (result.confidence === 'HOG') {
        expect(['BELAGT', 'DELVIS_BELAGT', 'MISSVISANDE_UTAN_SAMMANHANG', 'MOTSAGS_AV_KALLOR']).toContain(
          result.verdict,
        );
        expect(new Set(carrying.map((s) => s.hostname)).size).toBeGreaterThanOrEqual(2);
        seenHigh += 1;
      }
      expect(result.sources.length).toBeLessThanOrEqual(LIMITS.maxSourcesPerClaim);
      expect(result.sources.every((s) => /^https?:\/\//.test(s.url))).toBe(true);
    }
    // Kontrollera att testet faktiskt når fallet "hög säkerhet" och inte är tomt.
    expect(seenHigh).toBeGreaterThan(5);
  });
});
