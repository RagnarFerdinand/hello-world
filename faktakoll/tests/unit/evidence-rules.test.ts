/**
 * Regressionstester för de skärpta evidensreglerna (granskningsomgång 2 och 3):
 * oberoende bekräftelse, sammanhangskälla, aktualitet, hög säkerhet, att
 * påståendet kommer ur markeringen och att leverantörens fritext inte får stå
 * kvar bredvid en bedömning som ändrats. Alla uppgifter är syntetiska.
 */
import { describe, expect, it } from 'vitest';
import {
  applyEvidenceRules,
  claimFidelity,
  independentCount,
  normalizeSources,
} from '../../src/core/guardrails';
import { LIMITS } from '../../src/core/limits';
import { findCategoricalWording, findPersonalJudgements } from '../../src/core/neutrality';
import type { ProviderClaim, ProviderSource, SourceTier } from '../../src/core/types';
import { claim, NOW, source } from '../helpers/builders';

const SELECTION = 'Exempelköpings kommun hade 52 300 invånare vid utgången av 2023.';
const check = (input: ProviderClaim, selection?: string) => applyEvidenceRules(input, NOW, selection);
const news = (overrides: Partial<ProviderSource> = {}): ProviderSource =>
  source({ tier: 'JOURNALISTIK', ...overrides });
const counted = (sources: ProviderSource[]): number =>
  independentCount(normalizeSources(sources, NOW).sources);

describe('oberoende bekräftelse krävs för en kategorisk etikett', () => {
  it('en ensam tidningsartikel räcker inte för BELAGT', () => {
    const result = check(claim({ sources: [news()] }));
    expect(result).toMatchObject({ verdict: 'OBESTYRKT', originalVerdict: 'BELAGT', confidence: 'LAG' });
    expect(result.systemNotes).toEqual(expect.arrayContaining(['NOT_CORROBORATED', 'VERDICT_ADJUSTED']));
  });

  it.each(['LAG_MYNDIGHET_DOMSTOL', 'OFFICIELL_STATISTIK'] as const)(
    'en ensam källa av typen %s räcker, men ger inte hög säkerhet',
    (tier) => {
      const result = check(claim({ sources: [source({ tier })] }));
      expect(result).toMatchObject({ verdict: 'BELAGT', originalVerdict: null, confidence: 'MEDEL' });
      expect(result.systemNotes).toContain('SINGLE_SOURCE');
    },
  );

  it('två oberoende tidningar räcker för BELAGT', () => {
    const result = check(claim({ sources: [news(), news()] }));
    expect(result).toMatchObject({ verdict: 'BELAGT', originalVerdict: null });
    expect(result.systemNotes).not.toContain('SINGLE_SOURCE');
  });

  it('två "övriga källor" räcker inte, men en övrig tillsammans med en tidning gör det', () => {
    const others = check(claim({ sources: [source({ tier: 'OVRIGT' }), source({ tier: 'OVRIGT' })] }));
    expect(others.verdict).toBe('OBESTYRKT');
    expect(others.systemNotes).toContain('NOT_CORROBORATED');
    expect(check(claim({ sources: [source({ tier: 'OVRIGT' }), news()] })).verdict).toBe('BELAGT');
  });

  it.each([
    [
      'samma huvuddomän',
      [news({ url: 'https://www.tidning.example/a' }), news({ url: 'https://nyheter.tidning.example/b' })],
    ],
    [
      'samma utgivare under två namn',
      [news({ publisher: 'Exempelbladet' }), news({ publisher: 'Exempelbladet Sport' })],
    ],
    [
      'exakt samma utdrag (t.ex. samma byråtext)',
      [
        news({ quote: 'Folkmängden uppgick till 52 300 personer vid årsskiftet.' }),
        news({ quote: 'folkmängden uppgick till  52 300 personer vid årsskiftet' }),
      ],
    ],
  ])('två källor med %s räknas som EN källa', (_name, sources) => {
    expect(counted(sources)).toBe(1);
    const result = check(claim({ sources }));
    expect(result.verdict).toBe('OBESTYRKT');
    expect(result.systemNotes).toContain('NOT_CORROBORATED');
  });

  it('korta utdrag och olika utgivare på olika domäner slås inte ihop', () => {
    expect(counted([news({ quote: '52 300 personer' }), news({ quote: '52 300 personer' })])).toBe(2);
    expect(counted([news({ publisher: 'Exempelbladet' }), news({ publisher: 'Exempelposten' })])).toBe(2);
  });

  it('kedjor räknas ihop: A delar domän med B och B delar utdrag med C', () => {
    const shared = 'Ett och samma ordagranna utdrag som återges på två webbplatser.';
    expect(
      counted([
        news({ url: 'https://a.tidning.example/1' }),
        news({ url: 'https://b.tidning.example/2', quote: shared }),
        news({ quote: shared }),
        news(),
      ]),
    ).toBe(2);
  });

  it('samma krav gäller för "Motsägs av tillgängliga källor"', () => {
    const one = check(claim({ verdict: 'MOTSAGS_AV_KALLOR', sources: [news({ stance: 'MOTSAGER' })] }));
    expect(one).toMatchObject({ verdict: 'OBESTYRKT', originalVerdict: 'MOTSAGS_AV_KALLOR' });
    expect(one.systemNotes).toContain('NOT_CORROBORATED');
    const two = check(
      claim({
        verdict: 'MOTSAGS_AV_KALLOR',
        sources: [news({ stance: 'MOTSAGER' }), news({ stance: 'MOTSAGER' })],
      }),
    );
    expect(two).toMatchObject({ verdict: 'MOTSAGS_AV_KALLOR', originalVerdict: null });
  });
});

describe('"missvisande utan sammanhang" kräver en källa som visar sammanhanget', () => {
  const misleading = (sources: ProviderSource[]) =>
    check(claim({ verdict: 'MISSVISANDE_UTAN_SAMMANHANG', sources }));

  it('bara stödjande källor: etiketten faller och det sägs varför', () => {
    const result = misleading([source(), source()]);
    expect(result).toMatchObject({ verdict: 'OTILLRACKLIGT_UNDERLAG', confidence: 'LAG' });
    expect(result.systemNotes).toContain('NO_CONTEXT_SOURCE');
  });

  it('en ensam tidningsartikel som sammanhangskälla räcker inte', () => {
    const result = misleading([source(), news({ stance: 'NYANSERAR' })]);
    expect(result.verdict).toBe('OBESTYRKT');
    expect(result.systemNotes).toContain('NOT_CORROBORATED');
  });

  it('en statistikkälla som nyanserar bär etiketten', () => {
    const result = misleading([source(), source({ stance: 'NYANSERAR' })]);
    expect(result).toMatchObject({ verdict: 'MISSVISANDE_UTAN_SAMMANHANG', originalVerdict: null });
  });

  it('en sammanhangskälla som inte gick att öppna räknas inte', () => {
    const result = misleading([source(), source({ stance: 'NYANSERAR', accessStatus: 'EJ_TILLGANGLIG' })]);
    expect(result.verdict).toBe('OTILLRACKLIGT_UNDERLAG');
  });
});

describe('"obestyrkt" förutsätter att källor har lästs', () => {
  it.each([
    ['inga källor alls', []],
    ['bara en källa som inte gick att öppna', [source({ accessStatus: 'EJ_TILLGANGLIG' })]],
  ])('%s → OTILLRÄCKLIGT UNDERLAG', (_name, sources) => {
    const result = check(claim({ verdict: 'OBESTYRKT', confidence: 'MEDEL', sources }));
    expect(result).toMatchObject({
      verdict: 'OTILLRACKLIGT_UNDERLAG',
      originalVerdict: 'OBESTYRKT',
      confidence: 'LAG',
    });
    expect(result.systemNotes).toContain('NO_USABLE_SOURCES');
  });

  it('med en läst källa står OBESTYRKT kvar, dock aldrig med hög säkerhet', () => {
    const result = check(claim({ verdict: 'OBESTYRKT', sources: [news({ stance: 'NYANSERAR' })] }));
    expect(result).toMatchObject({ verdict: 'OBESTYRKT', originalVerdict: null, confidence: 'MEDEL' });
  });
});

describe('hög säkerhet kräver en källtyp som går att fastställa', () => {
  const twoOf = (tier: SourceTier) => check(claim({ sources: [source({ tier }), source({ tier })] }));

  it.each(['LAG_MYNDIGHET_DOMSTOL', 'OFFICIELL_STATISTIK', 'FAKTAGRANSKARE'] as const)(
    'två oberoende källor av typen %s kan ge hög säkerhet',
    (tier) => {
      const result = twoOf(tier);
      expect(result).toMatchObject({ verdict: 'BELAGT', confidence: 'HOG' });
      expect(result.systemNotes).toEqual([]);
    },
  );

  it.each(['VETENSKAP', 'PRIMARDOKUMENT', 'JOURNALISTIK'] as const)(
    'två oberoende källor av typen %s ger högst medelhög säkerhet – typen är modellens egen klassning',
    (tier) => {
      const result = twoOf(tier);
      expect(result).toMatchObject({ verdict: 'BELAGT', confidence: 'MEDEL' });
      expect(result.systemNotes).toEqual(expect.arrayContaining(['NO_CONFIRMED_TIER', 'CONFIDENCE_LOWERED']));
      // Motiveringen gällde en annan säkerhetsgrad och visas inte.
      expect(result.confidenceReason).toBe('');
    },
  );

  it('upplysningen ges bara när säkerheten faktiskt sänks', () => {
    const result = check(claim({ confidence: 'MEDEL', sources: [news(), news()] }));
    expect(result.confidence).toBe('MEDEL');
    expect(result.systemNotes).toEqual([]);
    expect(result.confidenceReason).not.toBe('');
  });

  it('en faktagranskare tillsammans med en tidning räcker', () => {
    const result = check(claim({ sources: [source({ tier: 'FAKTAGRANSKARE' }), news()] }));
    expect(result).toMatchObject({ verdict: 'BELAGT', confidence: 'HOG' });
  });
});

describe('källornas aktualitet', () => {
  const current = 'Arbetslösheten i Exempelköping är i dag 6,1 procent.';
  const dated = (publishedAt: string, updatedAt?: string): ProviderSource[] => [
    source({ publishedAt, ...(updatedAt ? { updatedAt } : {}) }),
    source({ publishedAt, ...(updatedAt ? { updatedAt } : {}) }),
  ];

  it('ett påstående om nuläget med källor äldre än cirka 18 månader får inte hög säkerhet', () => {
    const result = check(claim({ claim: current, sources: dated('2024-02-01') }));
    expect(result).toMatchObject({ verdict: 'BELAGT', confidence: 'MEDEL' });
    expect(result.systemNotes).toEqual(expect.arrayContaining(['STALE_SOURCES', 'CONFIDENCE_LOWERED']));
  });

  it.each([
    'Kommunen har just nu 52 300 invånare.',
    'Unemployment is currently 6.1 percent.',
    'Förra året var siffran 6,1 procent.',
  ])('tidsord känns igen: %s', (text) => {
    expect(check(claim({ claim: text, sources: dated('2024-02-01') })).systemNotes).toContain(
      'STALE_SOURCES',
    );
  });

  it('färska källor, eller källor som uppdaterats nyligen, är inte inaktuella', () => {
    expect(check(claim({ claim: current, sources: dated('2026-06-01') })).confidence).toBe('HOG');
    expect(check(claim({ claim: current, sources: dated('2024-02-01', '2026-10-01') })).confidence).toBe(
      'HOG',
    );
  });

  it('ett påstående om ett år som ligger efter den nyaste källan kan inte beläggas med hög säkerhet', () => {
    const about2025 = 'Exempelköpings kommun hade 53 000 invånare vid utgången av 2025.';
    expect(check(claim({ claim: about2025, sources: dated('2024-02-01') })).systemNotes).toContain(
      'STALE_SOURCES',
    );
    // Källor från 2024 om år 2023 är i sin ordning, och framtida årtal säger inget om källorna.
    expect(check(claim({ sources: dated('2024-02-01') })).systemNotes).toEqual([]);
    const plan = 'Kommunen planerar för 60 000 invånare år 2035.';
    expect(check(claim({ claim: plan, sources: dated('2024-02-01') })).systemNotes).toEqual([]);
  });
});

describe('påståendet ska vara hämtat ur den markerade texten', () => {
  it.each([
    ['ordagrant', SELECTION, 'VERBATIM'],
    ['annat skiftläge och andra blanksteg', 'exempelköpings  KOMMUN hade 52 300 invånare', 'VERBATIM'],
    ['omformulerat men med samma uppgifter', 'Kommunen hade 52 300 invånare 2023.', 'REPHRASED'],
    ['en annan siffra', 'Exempelköpings kommun hade 75 000 invånare vid utgången av 2023.', 'FOREIGN'],
    ['något helt annat', 'Månen består till större delen av ost.', 'FOREIGN'],
  ] as const)('%s → %s', (_name, text, expected) => {
    expect(claimFidelity(text, `Inledning. ${SELECTION} Avslutning.`)).toBe(expected);
  });

  it('ett påstående som inte står i markeringen får ingen bedömning, hur bra källorna än är', () => {
    const result = check(
      claim({ claim: 'Exempelköpings kommun hade 75 000 invånare vid utgången av 2023.' }),
      SELECTION,
    );
    expect(result).toMatchObject({
      verdict: 'OTILLRACKLIGT_UNDERLAG',
      originalVerdict: 'BELAGT',
      confidence: 'LAG',
      explanation: '',
      supporting: [],
      confidenceReason: '',
    });
    expect(result.systemNotes).toEqual(
      expect.arrayContaining(['CLAIM_NOT_IN_SELECTION', 'VERDICT_ADJUSTED']),
    );
  });

  it('ett omformulerat påstående behåller etiketten men aldrig med hög säkerhet', () => {
    const result = check(claim({ claim: 'Kommunen hade 52 300 invånare 2023.' }), SELECTION);
    expect(result).toMatchObject({ verdict: 'BELAGT', originalVerdict: null, confidence: 'MEDEL' });
    expect(result.systemNotes).toEqual(expect.arrayContaining(['CLAIM_REPHRASED', 'CONFIDENCE_LOWERED']));
  });

  it('ett ordagrant påstående påverkas inte', () => {
    expect(check(claim(), `Först något annat. ${SELECTION}`)).toMatchObject({
      verdict: 'BELAGT',
      confidence: 'HOG',
      systemNotes: [],
    });
  });
});

describe('leverantörens fritext får inte stå kvar bredvid en ändrad bedömning', () => {
  const wordy = {
    explanation: 'Källorna anger samma uppgift som påståendet.',
    details: 'En längre genomgång av källorna.',
    supporting: ['Statistiken anger uppgiften.'],
    contradicting: ['En äldre rapport anger en annan siffra.'],
    uncertainties: ['Mätmetoden ändrades 2022.'],
    confidenceReason: 'Två oberoende, daterade källor.',
  };

  it('när etiketten ändras töms förklaring, argument och motivering – osäkerheterna står kvar', () => {
    const result = check(claim({ ...wordy, sources: [news()] }));
    expect(result.verdict).toBe('OBESTYRKT');
    expect(result).toMatchObject({
      explanation: '',
      details: null,
      supporting: [],
      contradicting: [],
      confidenceReason: '',
      uncertainties: wordy.uncertainties,
    });
  });

  it('när bara säkerheten sänks töms motiveringen men inte förklaringen', () => {
    const result = check(claim({ ...wordy, sources: [source()] }));
    expect(result).toMatchObject({ verdict: 'BELAGT', confidence: 'MEDEL' });
    expect(result.explanation).toBe(wordy.explanation);
    expect(result.supporting).toEqual(wordy.supporting);
    expect(result.confidenceReason).toBe('');
  });

  it('ett personomdöme tömmer ALL fritext, också osäkerheterna', () => {
    const result = check(
      claim({ ...wordy, uncertainties: ['Avsändaren är en lögnare.'], confidenceReason: 'Säkert.' }),
    );
    expect(result).toMatchObject({
      verdict: 'OTILLRACKLIGT_UNDERLAG',
      confidence: 'LAG',
      explanation: '',
      details: null,
      supporting: [],
      contradicting: [],
      uncertainties: [],
      confidenceReason: '',
    });
    expect(result.systemNotes).toContain('PERSONAL_JUDGEMENT_REJECTED');
    expect(JSON.stringify(result)).not.toContain('lögnare');
  });
});

describe('formuleringar som utger bedömningen för ett facit visas inte', () => {
  it.each([
    'Det är utan tvekan sant att kommunen hade 52 300 invånare.',
    'Påståendet är bevisligen falskt.',
    'Sanningen är att siffran är en annan.',
    'Uppgiften är obestridlig.',
    'This is definitely true.',
    'The claim is beyond any doubt correct.',
    'The truth is that the figure differs.',
  ])('förklaringen stryks: %s', (explanation) => {
    const result = check(claim({ explanation }));
    expect(result.explanation).toBe('');
    expect(result.systemNotes).toContain('WORDING_REMOVED');
    // Själva bedömningen bygger på källorna och påverkas inte av ordvalet.
    expect(result.verdict).toBe('BELAGT');
  });

  it('enskilda punkter stryks, övriga står kvar', () => {
    const result = check(
      claim({
        supporting: ['Statistiken anger uppgiften.', 'Det är helt sant.'],
        contradicting: ['Det är uppenbart fel.'],
      }),
    );
    expect(result.supporting).toEqual(['Statistiken anger uppgiften.']);
    expect(result.contradicting).toEqual([]);
    expect(result.systemNotes).toContain('WORDING_REMOVED');
  });

  it.each(['Jag är 95 % säker.', 'Sannolikheten är 87 procent.', 'Tillförlitlighet: 9 av 10.', '4/5'])(
    'en påhittad procentsats eller poäng i motiveringen stryks: %s',
    (confidenceReason) => {
      const result = check(claim({ confidenceReason }));
      expect(result.confidenceReason).toBe('');
      expect(result.systemNotes).toContain('WORDING_REMOVED');
    },
  );

  it('en procentsats som kommer ur påståendet självt är inte påhittad', () => {
    const text = 'Arbetslösheten i Exempelköping var 6,1 procent under 2023.';
    const result = check(claim({ claim: text, confidenceReason: 'Två källor anger 6,1 procent.' }));
    expect(result.confidenceReason).toBe('Två källor anger 6,1 procent.');
    expect(result.systemNotes).not.toContain('WORDING_REMOVED');
  });

  it('ord som står i påståendet eller inom citattecken är inte modellens egna', () => {
    const quoted = 'Sanningen är att kommunen växer.';
    expect(findCategoricalWording(['Uttalandet "sanningen är att kommunen växer" är en åsikt.'])).toEqual([]);
    expect(findCategoricalWording(['Texten säger att sanningen är en annan.'], quoted)).toEqual([]);
    expect(findCategoricalWording(['Texten säger att sanningen är en annan.'])).toEqual(['sanningen är']);
    expect(findPersonalJudgements(['Skribenten kallar ministern "en lögnare" i texten.'])).toEqual([]);
    expect(findPersonalJudgements(['Ministern är en lögnare.'], 'Han kallades lögnare i debatten.')).toEqual(
      [],
    );
    expect(findPersonalJudgements(['Ministern är en lögnare.'])).toEqual(['lögnare']);
  });
});

describe('kapning av källistan döljer varken oenighet eller oöppnade källor', () => {
  const many = [
    ...Array.from({ length: 10 }, () => source()),
    news({ stance: 'MOTSAGER' }),
    source({ accessStatus: 'EJ_TILLGANGLIG', stance: 'NYANSERAR' }),
    source({ publishedAt: null, tier: 'OVRIGT', userGenerated: true }),
  ];

  it('en motsägande och en ej tillgänglig källa behålls när listan kapas', () => {
    const { sources, notes } = normalizeSources(many, NOW);
    expect(sources).toHaveLength(LIMITS.maxSourcesPerClaim);
    expect(sources.filter((s) => s.stance === 'MOTSAGER' && s.carrying)).toHaveLength(1);
    expect(sources.filter((s) => s.accessStatus === 'EJ_TILLGANGLIG')).toHaveLength(1);
    // Upplysningarna beräknas på hela listan, även det som kapats bort.
    expect([...notes]).toEqual(
      expect.arrayContaining(['SOURCES_TRIMMED', 'SOURCE_UNAVAILABLE', 'SOURCE_UNDATED', 'UGC_NOT_COUNTED']),
    );
  });

  it('bedömningen ser därför oenigheten', () => {
    const result = check(claim({ sources: many }));
    expect(result).toMatchObject({ verdict: 'OBESTYRKT', originalVerdict: 'BELAGT' });
    expect(result.systemNotes).toContain('SOURCES_CONFLICT');
  });
});
