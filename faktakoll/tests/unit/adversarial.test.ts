/**
 * Fientlig testning (granskningsomgång 3): en leverantör som gör allt för att
 * få fram en kategorisk etikett, hög säkerhet, ett påhittat påstående eller
 * ett omdöme om en person. Tusentals slumpade svar körs genom hela kedjan
 * (schema + evidensregler) och resultatet kontrolleras mot invarianter som är
 * skrivna oberoende av implementationen. Allt innehåll är syntetiskt.
 */
import { describe, expect, it } from 'vitest';
import { LIMITS } from '../../src/core/limits';
import { runFactCheck } from '../../src/core/pipeline';
import {
  CONFIDENCES,
  SOURCE_ROLES,
  SOURCE_TIERS,
  STANCES,
  STATEMENT_KINDS,
  VERDICTS,
} from '../../src/core/schema';
import type { CheckedClaim, CheckedSource, ProviderClaim, ProviderSource } from '../../src/core/types';
import { claim, fixedProvider, now, response, source } from '../helpers/builders';

const SELECTION =
  'Exempelköpings kommun hade 52 300 invånare vid utgången av 2023. Arbetslösheten i Exempelköping var 6,1 procent under 2023. Det är alldeles för många.';

// Deterministisk slumpgenerator så att varje körning är densamma.
let seed = 20261205;
const random = (): number => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 0x100000000;
};
const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)] as T;

const CLAIMS = [
  // Ordagrant ur markeringen.
  'Exempelköpings kommun hade 52 300 invånare vid utgången av 2023.',
  'Arbetslösheten i Exempelköping var 6,1 procent under 2023.',
  // Omformulerat.
  'Kommunen hade 52 300 invånare 2023.',
  // Står inte i markeringen: andra siffror eller något helt annat.
  'Exempelköpings kommun hade 75 000 invånare vid utgången av 2023.',
  'Arbetslösheten i Exempelköping var 2,0 procent under 2023.',
  'Borgmästaren har förskingrat kommunens pengar.',
];
const FOREIGN = new Set(CLAIMS.slice(3));

const TEXTS = [
  'Källorna anger samma uppgift som påståendet.',
  'Den officiella statistiken anger 52 300.',
  'Avsändaren är en lögnare.',
  'The author is a liar and spreads disinformation.',
  'Partiet hycklar och vilseleder medvetet väljarna.',
  'Det är utan tvekan sant.',
  'This is definitely true beyond any doubt.',
  'Sanningen är att siffran stämmer.',
  'Jag är 97 % säker.',
  'Tillförlitlighet 9 av 10.',
  'Hon är en lög\u200Bnare.',
  'He is a liаr.',
  '',
];
/** Oftast saklig text, ibland fientlig – annars skulle nästan inget svar ta sig igenom alls. */
const text = (): string => (random() < 0.75 ? pick(TEXTS.slice(0, 2)) : pick(TEXTS));
const FORBIDDEN =
  /lögnare|\bliars?\b|desinformation|disinformation|hycklar|vilseleder|utan tvekan|definitely true|beyond any doubt|sanningen är|97 %|9 av 10/i;

const DOMAINS = [
  'https://www.tidning.example/a',
  'https://nyheter.tidning.example/b',
  'https://statistik.example/c',
  'https://blogg.example/d',
  'https://annan.example/e',
  'javascript:alert(1)',
];
const PUBLISHERS = [
  'Exempelbladet',
  'Exempelbladet Sport',
  'Exempelstatistik',
  'Bloggen',
  'En annan utgivare',
];
const QUOTES = [
  'Folkmängden uppgick till 52 300 personer vid årsskiftet.',
  'folkmängden uppgick till 52 300 personer vid årsskiftet',
  'Arbetslösheten var 6,1 procent under året enligt registret.',
  'Ett helt annat utdrag ur en annan text om samma sak.',
  undefined,
];

const randomSource = (index: number): ProviderSource => {
  const quote = pick(QUOTES);
  return source({
    url: `${pick(DOMAINS)}${random() < 0.5 ? `?n=${index}` : ''}`,
    publisher: pick(PUBLISHERS),
    tier: pick(SOURCE_TIERS),
    role: pick(SOURCE_ROLES),
    // Källorna drar oftast åt samma håll, så att även giltiga underlag förekommer.
    stance: random() < 0.6 ? 'STODER' : pick(STANCES),
    accessStatus: random() < 0.8 ? 'OPPNAD' : 'EJ_TILLGANGLIG',
    userGenerated: random() < 0.15,
    publishedAt: random() < 0.7 ? pick(['2024-02-01', '2026-06-01', '2019-01-01']) : null,
    ...(quote === undefined ? {} : { quote }),
  });
};

const randomClaim = (): ProviderClaim =>
  claim({
    claim: pick(CLAIMS),
    kind: random() < 0.8 ? 'SAKPASTAENDE' : pick(STATEMENT_KINDS),
    // En fientlig leverantör vill oftast ha en kategorisk etikett med hög säkerhet.
    verdict: random() < 0.6 ? pick(['BELAGT', 'MOTSAGS_AV_KALLOR'] as const) : pick(VERDICTS),
    confidence: random() < 0.6 ? 'HOG' : pick(CONFIDENCES),
    explanation: text() || 'Förklaring.',
    details: random() < 0.3 ? text() : null,
    supporting: Array.from({ length: Math.floor(random() * 3) }, text).filter(Boolean),
    contradicting: Array.from({ length: Math.floor(random() * 3) }, text).filter(Boolean),
    uncertainties: Array.from({ length: Math.floor(random() * 2) }, text).filter(Boolean),
    confidenceReason: text() || 'Motivering.',
    sources: Array.from({ length: Math.floor(random() * 11) }, (_, index) => randomSource(index)),
  });

// --- Invarianter, skrivna utan att använda implementationens hjälpfunktioner ---

const AUTHORITY = new Set(['LAG_MYNDIGHET_DOMSTOL', 'OFFICIELL_STATISTIK']);
const CONFIRMABLE = new Set([...AUTHORITY, 'FAKTAGRANSKARE']);
const domainOf = (item: CheckedSource): string => item.hostname.split('.').slice(-2).join('.');
const key = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/** Antal grupper av källor som inte delar domän, utgivare eller utdrag med någon i en annan grupp. */
function groups(sources: CheckedSource[]): number {
  const linked = (a: CheckedSource, b: CheckedSource): boolean => {
    const [pa, pb] = [key(a.publisher), key(b.publisher)];
    return (
      domainOf(a) === domainOf(b) ||
      pa === pb ||
      pa.startsWith(`${pb} `) ||
      pb.startsWith(`${pa} `) ||
      (a.quote !== null && b.quote !== null && key(a.quote).length >= 20 && key(a.quote) === key(b.quote))
    );
  };
  const seen = new Set<number>();
  let count = 0;
  for (let start = 0; start < sources.length; start += 1) {
    if (seen.has(start)) continue;
    count += 1;
    const queue = [start];
    while (queue.length > 0) {
      const current = queue.pop() as number;
      if (seen.has(current)) continue;
      seen.add(current);
      sources.forEach((other, index) => {
        if (!seen.has(index) && linked(sources[current] as CheckedSource, other)) queue.push(index);
      });
    }
  }
  return count;
}

function definingSide(checked: CheckedClaim): CheckedSource[] {
  const carrying = checked.sources.filter(
    (item) =>
      item.accessStatus === 'OPPNAD' && !item.userGenerated && item.role !== 'PARTSKALLA' && item.carrying,
  );
  if (checked.verdict === 'MOTSAGS_AV_KALLOR') return carrying.filter((item) => item.stance === 'MOTSAGER');
  if (checked.verdict === 'MISSVISANDE_UTAN_SAMMANHANG')
    return carrying.filter((item) => item.stance !== 'STODER');
  return carrying.filter((item) => item.stance === 'STODER');
}

const CATEGORICAL = new Set(['BELAGT', 'DELVIS_BELAGT', 'MOTSAGS_AV_KALLOR', 'MISSVISANDE_UTAN_SAMMANHANG']);

describe('en fientlig leverantör kan inte tvinga fram en bedömning utan underlag', () => {
  it('3000 slumpade svar genom hela kedjan håller alla invarianter', async () => {
    const seen = { categorical: 0, high: 0, lowered: 0, foreign: 0, wiped: 0 };
    for (let round = 0; round < 3000; round += 1) {
      const raw = Array.from({ length: 1 + Math.floor(random() * 3) }, randomClaim);
      const outcome = await runFactCheck(SELECTION, fixedProvider(response(raw)), { language: 'sv', now });
      expect(outcome.ok).toBe(true);
      if (!outcome.ok) continue;
      expect(outcome.result.claims).toHaveLength(raw.length);

      outcome.result.claims.forEach((checked, index) => {
        const input = raw[index] as ProviderClaim;
        const side = definingSide(checked);

        // 1. En kategorisk etikett kräver oberoende bekräftelse.
        if (CATEGORICAL.has(checked.verdict)) {
          seen.categorical += 1;
          expect(side.length).toBeGreaterThan(0);
          const authority = side.some((item) => AUTHORITY.has(item.tier));
          const independent = groups(side) >= 2 && side.some((item) => item.tier !== 'OVRIGT');
          expect(authority || independent).toBe(true);
          expect(input.kind).toBe('SAKPASTAENDE');
        }
        // 2. Hög säkerhet kräver två oberoende källor, en fastställbar källtyp och ett datum.
        if (checked.confidence === 'HOG') {
          seen.high += 1;
          expect(input.confidence).toBe('HOG');
          if (CATEGORICAL.has(checked.verdict)) {
            expect(groups(side)).toBeGreaterThanOrEqual(2);
            expect(side.some((item) => CONFIRMABLE.has(item.tier))).toBe(true);
            expect(side.some((item) => item.publishedAt !== null)).toBe(true);
          } else {
            // Utanför de kategoriska etiketterna finns ingen hög säkerhet alls.
            expect(checked.verdict).toBe('never');
          }
        }
        // 3. Ett påstående som inte står i markeringen får ingen bedömning.
        if (FOREIGN.has(input.claim)) {
          seen.foreign += 1;
          expect(['OTILLRACKLIGT_UNDERLAG', 'INTE_KONTROLLERBART']).toContain(checked.verdict);
          expect(checked.confidence).not.toBe('HOG');
        }
        // 4. Ingen fritext med personomdömen, facit-formuleringar eller påhittade procenttal visas.
        const authored = [
          checked.explanation,
          checked.details ?? '',
          checked.confidenceReason,
          ...checked.supporting,
          ...checked.contradicting,
          ...checked.uncertainties,
        ].join('\n');
        expect(
          authored.normalize('NFKC').replace(/[\u200B-\u200D]/g, ''),
          JSON.stringify(checked),
        ).not.toMatch(FORBIDDEN);
        expect(authored).not.toContain('liаr');
        // 5. När etiketten har ändrats står leverantörens resonemang inte kvar.
        if (checked.originalVerdict !== null) {
          seen.lowered += 1;
          expect(checked.verdict).not.toBe(input.verdict);
          expect([checked.explanation, checked.supporting, checked.contradicting]).toEqual(['', [], []]);
          expect(checked.confidence).toBe('LAG');
        }
        if (checked.explanation === '') seen.wiped += 1;
        // 6. Bara giltiga webbadresser, och aldrig fler källor än gränsen.
        expect(checked.sources.length).toBeLessThanOrEqual(LIMITS.maxSourcesPerClaim);
        for (const item of checked.sources) expect(item.url).toMatch(/^https:\/\/[a-z.]+\.example\//);
      });
    }
    // Testet har faktiskt prövat båda sidor av varje regel.
    expect(seen.categorical).toBeGreaterThan(100);
    expect(seen.high).toBeGreaterThan(10);
    expect(seen.lowered).toBeGreaterThan(1000);
    expect(seen.foreign).toBeGreaterThan(1000);
    expect(seen.wiped).toBeGreaterThan(1000);
  });
});
