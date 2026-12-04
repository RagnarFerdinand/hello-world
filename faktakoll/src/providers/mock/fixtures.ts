/**
 * SYNTETISKA TESTDATA.
 *
 * Allt i den här filen är påhittat: orten "Exempelköping", myndigheterna,
 * partierna, siffrorna och källorna finns inte. Länkarna går till de reserverade
 * exempeldomänerna example.org/.com/.net. Uppgifterna får aldrig tolkas som
 * verkliga faktagranskningar – de finns för demonstration och tester.
 */
import type {
  Confidence,
  Language,
  ProviderClaim,
  ProviderSource,
  StatementKind,
  Verdict,
} from '../../core/types';

type L = Record<Language, string>;

interface FixtureSource {
  slug: string;
  domain: 'org' | 'com' | 'net';
  title: L;
  publisher: L;
  publishedAt: string | null;
  tier: ProviderSource['tier'];
  role: ProviderSource['role'];
  stance: ProviderSource['stance'];
  unavailable?: boolean;
  userGenerated?: boolean;
  quote?: L;
}

export interface FixtureOutcome {
  kind: StatementKind;
  verdict: Verdict;
  confidence: Confidence;
  explanation: L;
  supporting: L[];
  contradicting: L[];
  uncertainties: L[];
  confidenceReason: L;
  details?: L;
  sources: FixtureSource[];
}

export interface Fixture {
  id: string;
  patterns: RegExp[];
  resolve(match: RegExpExecArray): FixtureOutcome;
}

const PREFIX: L = { sv: '[SYNTETISK TESTDATA]', en: '[SYNTHETIC TEST DATA]' };
const FICTIONAL: L = { sv: '(fiktiv)', en: '(fictional)' };

const statistik = (stance: FixtureSource['stance'], quote: L): FixtureSource => ({
  slug: 'exempelstatistik/befolkning-2023',
  domain: 'org',
  title: {
    sv: 'Folkmängd i Exempelköping 31 december 2023',
    en: 'Population of Exempelköping, 31 December 2023',
  },
  publisher: { sv: 'Exempelstatistik', en: 'Exempelstatistik' },
  publishedAt: '2024-02-22',
  tier: 'OFFICIELL_STATISTIK',
  role: 'PRIMARKALLA',
  stance,
  quote,
});

const tidning = (
  slug: string,
  title: L,
  publishedAt: string | null,
  stance: FixtureSource['stance'],
  quote?: L,
): FixtureSource => ({
  slug: `exempelkopings-tidning/${slug}`,
  domain: 'com',
  title,
  publisher: { sv: 'Exempelköpings Tidning', en: 'Exempelköpings Tidning' },
  publishedAt,
  tier: 'JOURNALISTIK',
  role: 'OBEROENDE_VERIFIERING',
  stance,
  ...(quote ? { quote } : {}),
});

function digits(value: string | undefined): number {
  return Number((value ?? '').replace(/\D/g, ''));
}

function party(match: RegExpExecArray): L {
  const letter = (match.groups?.['p'] ?? 'a').toUpperCase();
  return { sv: `${letter}-partiet`, en: `the ${letter} Party` };
}

export const FIXTURES: Fixture[] = [
  {
    id: 'befolkning',
    patterns: [
      /exempelköping\w*(?: kommun)? (?:hade|har) (?<n>\d[\d .,]*) invånare\b.*\b2023/u,
      /exempelköping\w* (?:had|has) (?<n>\d[\d .,]*) (?:inhabitants|residents)\b.*\b2023/u,
    ],
    resolve(match) {
      const correct = digits(match.groups?.['n']) === 52300;
      const quote: L = {
        sv: 'Folkmängden i Exempelköpings kommun uppgick den 31 december 2023 till 52 300 personer.',
        en: 'The population of Exempelköping municipality was 52,300 on 31 December 2023.',
      };
      const sources = [
        statistik(correct ? 'STODER' : 'MOTSAGER', quote),
        tidning(
          'folkmangd-2023',
          {
            sv: 'Exempelköping växer – nu 52 300 invånare',
            en: 'Exempelköping grows – now 52,300 inhabitants',
          },
          '2024-02-23',
          correct ? 'STODER' : 'MOTSAGER',
        ),
      ];
      if (correct) {
        return {
          kind: 'SAKPASTAENDE',
          verdict: 'BELAGT',
          confidence: 'HOG',
          explanation: {
            sv: 'Den officiella befolkningsstatistiken anger 52 300 invånare vid utgången av 2023. Uppgiften återges också av lokaltidningen.',
            en: 'Official population statistics give 52,300 inhabitants at the end of 2023. The local newspaper reports the same figure.',
          },
          supporting: [
            {
              sv: 'Officiell statistik anger 52 300 invånare den 31 december 2023.',
              en: 'Official statistics give 52,300 inhabitants on 31 December 2023.',
            },
            {
              sv: 'En oberoende tidning återger samma siffra.',
              en: 'An independent newspaper reports the same figure.',
            },
          ],
          contradicting: [],
          uncertainties: [
            {
              sv: 'Siffran gäller ett visst mätdatum; befolkningen ändras löpande.',
              en: 'The figure refers to a specific date; the population changes continuously.',
            },
          ],
          confidenceReason: {
            sv: 'Två av varandra oberoende källor, varav en primärkälla med officiell statistik, anger samma uppgift.',
            en: 'Two independent sources, one of them a primary source of official statistics, give the same figure.',
          },
          sources,
        };
      }
      return {
        kind: 'SAKPASTAENDE',
        verdict: 'MOTSAGS_AV_KALLOR',
        confidence: 'HOG',
        explanation: {
          sv: 'Den officiella befolkningsstatistiken anger 52 300 invånare vid utgången av 2023, inte den siffra som påstås.',
          en: 'Official population statistics give 52,300 inhabitants at the end of 2023, not the figure claimed.',
        },
        supporting: [],
        contradicting: [
          {
            sv: 'Officiell statistik anger 52 300 invånare den 31 december 2023.',
            en: 'Official statistics give 52,300 inhabitants on 31 December 2023.',
          },
          {
            sv: 'Lokaltidningen återger samma siffra som statistiken.',
            en: 'The local newspaper reports the same figure as the statistics.',
          },
        ],
        uncertainties: [
          {
            sv: 'Det framgår inte vilken källa påståendets siffra kommer från.',
            en: 'It is not clear which source the claimed figure comes from.',
          },
        ],
        confidenceReason: {
          sv: 'Två av varandra oberoende källor anger samstämmigt en annan siffra.',
          en: 'Two independent sources consistently give a different figure.',
        },
        sources,
      };
    },
  },
  {
    id: 'bostader',
    patterns: [
      /exempelköping\w* byggde 400 nya bostäder\b.*\b2023\b.*\balla\b.*\bhyresrätter/u,
      /exempelköping\w* built 400 new homes\b.*\b2023\b.*\ball\b.*\brental/u,
    ],
    resolve: () => ({
      kind: 'SAKPASTAENDE',
      verdict: 'DELVIS_BELAGT',
      confidence: 'MEDEL',
      explanation: {
        sv: 'Antalet stämmer: 400 bostäder färdigställdes 2023. Men alla var inte hyresrätter – enligt kommunens bostadsrapport var 260 hyresrätter och 140 bostadsrätter.',
        en: 'The number is correct: 400 homes were completed in 2023. But not all were rentals – the municipal housing report lists 260 rentals and 140 owner-occupied flats.',
      },
      supporting: [
        {
          sv: 'Statistiken anger 400 färdigställda bostäder 2023.',
          en: 'Statistics give 400 completed homes in 2023.',
        },
      ],
      contradicting: [
        {
          sv: 'Bostadsrapporten anger 260 hyresrätter och 140 bostadsrätter.',
          en: 'The housing report gives 260 rentals and 140 owner-occupied flats.',
        },
      ],
      uncertainties: [
        {
          sv: '”Byggde” kan avse påbörjade eller färdigställda bostäder; här har färdigställda använts.',
          en: '"Built" may refer to started or completed homes; completed homes are used here.',
        },
      ],
      confidenceReason: {
        sv: 'Två källor med olika utgivare, men bara en källa för respektive delpåstående.',
        en: 'Two sources from different publishers, but only one source for each part of the claim.',
      },
      sources: [
        {
          slug: 'exempelstatistik/fardigstallda-bostader-2023',
          domain: 'org',
          title: { sv: 'Färdigställda bostäder 2023', en: 'Completed dwellings 2023' },
          publisher: { sv: 'Exempelstatistik', en: 'Exempelstatistik' },
          publishedAt: '2024-03-14',
          tier: 'OFFICIELL_STATISTIK',
          role: 'PRIMARKALLA',
          stance: 'STODER',
        },
        {
          slug: 'exempelkopings-kommun/bostadsrapport-2023',
          domain: 'net',
          title: { sv: 'Bostadsrapport 2023', en: 'Housing report 2023' },
          publisher: { sv: 'Exempelköpings kommun', en: 'Exempelköping municipality' },
          publishedAt: '2024-04-02',
          tier: 'PRIMARDOKUMENT',
          role: 'PRIMARKALLA',
          stance: 'MOTSAGER',
        },
      ],
    }),
  },
  {
    id: 'cykelstolder',
    patterns: [
      /cykelstölder\w* i exempelköping ökade med 50 procent/u,
      /bicycle thefts in exempelköping (?:rose|increased) by 50 percent/u,
    ],
    resolve: () => ({
      kind: 'SAKPASTAENDE',
      verdict: 'MISSVISANDE_UTAN_SAMMANHANG',
      confidence: 'MEDEL',
      explanation: {
        sv: 'Antalet anmälda cykelstölder ökade från 400 till 600 mellan 2022 och 2023. Under 2023 infördes dock anmälan via nätet, vilket enligt statistikmyndigheten gör åren svåra att jämföra.',
        en: 'Reported bicycle thefts rose from 400 to 600 between 2022 and 2023. However, online reporting was introduced in 2023, which according to the statistics agency makes the years hard to compare.',
      },
      supporting: [
        {
          sv: 'Statistiken visar 400 anmälda stölder 2022 och 600 år 2023.',
          en: 'Statistics show 400 reported thefts in 2022 and 600 in 2023.',
        },
      ],
      contradicting: [
        {
          sv: 'Anmälan via nätet infördes 2023, vilket kan ha ökat anmälningsbenägenheten.',
          en: 'Online reporting was introduced in 2023, which may have increased the tendency to report.',
        },
      ],
      uncertainties: [
        {
          sv: 'Det går inte att avgöra hur stor del av ökningen som beror på ändrad anmälningsrutin.',
          en: 'It cannot be determined how much of the increase is due to the changed reporting routine.',
        },
      ],
      confidenceReason: {
        sv: 'Siffrorna är belagda, men sambandet mellan ny anmälningsrutin och ökningen är inte kvantifierat.',
        en: 'The figures are substantiated, but the link between the new routine and the increase is not quantified.',
      },
      sources: [
        {
          slug: 'exempelpolisen/anmalda-brott-2023',
          domain: 'org',
          title: { sv: 'Anmälda brott 2022–2023', en: 'Reported crimes 2022–2023' },
          publisher: { sv: 'Exempelpolisen', en: 'Exempelpolisen' },
          publishedAt: '2024-01-18',
          tier: 'OFFICIELL_STATISTIK',
          role: 'PRIMARKALLA',
          stance: 'STODER',
        },
        // Sammanhanget kommer från statistikmyndigheten själv, inte bara från en tidning.
        {
          slug: 'exempelstatistik/kommentar-anmalda-cykelstolder-2023',
          domain: 'net',
          title: {
            sv: 'Kommentar till statistiken: ändrad anmälningsrutin 2023',
            en: 'Note on the statistics: changed reporting routine in 2023',
          },
          publisher: { sv: 'Exempelstatistik', en: 'Exempelstatistik' },
          publishedAt: '2024-01-18',
          tier: 'OFFICIELL_STATISTIK',
          role: 'PRIMARKALLA',
          stance: 'NYANSERAR',
        },
        tidning(
          'ny-anmalningsrutin',
          {
            sv: 'Ny e-tjänst bakom fler anmälda cykelstölder',
            en: 'New online service behind more reported bicycle thefts',
          },
          '2024-01-25',
          'NYANSERAR',
        ),
      ],
    }),
  },
  {
    id: 'cykelbana',
    patterns: [
      /cykelbana\w*\b.*\bminskat biltrafiken i exempelköping/u,
      /bike lane\b.*\breduced car traffic in exempelköping/u,
    ],
    resolve: () => ({
      kind: 'SAKPASTAENDE',
      verdict: 'OBESTYRKT',
      confidence: 'LAG',
      explanation: {
        sv: 'Källorna är oense. Kommunens egen mätning visar 8 procent färre bilar, medan en universitetsstudie inte finner någon statistiskt säkerställd förändring.',
        en: 'The sources disagree. The municipality’s own measurement shows 8 percent fewer cars, while a university study finds no statistically significant change.',
      },
      supporting: [
        {
          sv: 'Kommunens trafikmätning visar 8 procent färre bilar i centrum.',
          en: 'The municipal traffic count shows 8 percent fewer cars in the centre.',
        },
      ],
      contradicting: [
        {
          sv: 'Universitetsstudien finner ingen statistiskt säkerställd förändring.',
          en: 'The university study finds no statistically significant change.',
        },
      ],
      uncertainties: [
        {
          sv: 'Mätningarna använder olika perioder och mätpunkter.',
          en: 'The measurements use different periods and measuring points.',
        },
        {
          sv: 'Andra faktorer, till exempel vägarbeten, kan ha påverkat trafiken.',
          en: 'Other factors, such as roadworks, may have affected traffic.',
        },
      ],
      confidenceReason: {
        sv: 'Två trovärdiga källor kommer till olika slutsatser.',
        en: 'Two credible sources reach different conclusions.',
      },
      sources: [
        {
          slug: 'exempelkopings-kommun/trafikmatning-2024',
          domain: 'org',
          title: { sv: 'Trafikmätning centrum 2024', en: 'City centre traffic count 2024' },
          publisher: { sv: 'Exempelköpings kommun', en: 'Exempelköping municipality' },
          publishedAt: '2024-09-10',
          tier: 'LAG_MYNDIGHET_DOMSTOL',
          role: 'PRIMARKALLA',
          stance: 'STODER',
        },
        {
          slug: 'exempeluniversitetet/cykelbana-studie',
          domain: 'net',
          title: {
            sv: 'Effekter av ny cykelinfrastruktur på biltrafik',
            en: 'Effects of new cycling infrastructure on car traffic',
          },
          publisher: { sv: 'Exempeluniversitetet', en: 'Exempeluniversitetet' },
          publishedAt: '2024-11-05',
          tier: 'VETENSKAP',
          role: 'OBEROENDE_VERIFIERING',
          stance: 'MOTSAGER',
        },
      ],
    }),
  },
  {
    id: 'satir',
    patterns: [/förbjud\w* regn på helger/u, /banned rain on weekends/u],
    resolve: () => ({
      kind: 'RETORIK',
      verdict: 'INTE_KONTROLLERBART',
      confidence: 'MEDEL',
      explanation: {
        sv: 'Formuleringen framstår som satir eller ironi och är inte ett påstående som är menat att tas bokstavligt.',
        en: 'The wording appears to be satire or irony and is not a statement meant to be taken literally.',
      },
      supporting: [],
      contradicting: [],
      uncertainties: [
        {
          sv: 'Satir kan vara svår att känna igen utan sammanhang; bedöm avsändaren och publiceringsplatsen.',
          en: 'Satire can be hard to recognise without context; consider the sender and where it was published.',
        },
      ],
      confidenceReason: {
        sv: 'Bedömningen bygger på formuleringen, inte på kännedom om avsändaren.',
        en: 'The assessment is based on the wording, not on knowledge of the sender.',
      },
      sources: [],
    }),
  },
  {
    id: 'bibliotek',
    patterns: [
      /stadsbibliotek\w* hade 120 000 besök\w*\b.*\b2022/u,
      /city library had 120[ ,]?000 visits\b.*\b2022/u,
    ],
    resolve: () => ({
      kind: 'SAKPASTAENDE',
      verdict: 'BELAGT',
      confidence: 'MEDEL',
      explanation: {
        sv: 'Bibliotekets årsredovisning anger 120 000 besök under 2022 och lokaltidningen återger samma uppgift. Årsredovisningen saknar dock publiceringsdatum.',
        en: 'The library’s annual report gives 120,000 visits in 2022 and the local newspaper reports the same figure. The annual report has no publication date, however.',
      },
      supporting: [
        {
          sv: 'Årsredovisningen anger 120 000 besök 2022.',
          en: 'The annual report gives 120,000 visits in 2022.',
        },
        { sv: 'Lokaltidningen återger samma siffra.', en: 'The local newspaper reports the same figure.' },
      ],
      contradicting: [],
      uncertainties: [
        { sv: 'Det framgår inte hur besöken har räknats.', en: 'It is not stated how visits were counted.' },
      ],
      confidenceReason: {
        sv: 'Två källor stöder uppgiften, men primärkällan är odaterad och tidningen kan bygga på samma underlag.',
        en: 'Two sources support the figure, but the primary source is undated and the newspaper may rely on the same material.',
      },
      sources: [
        {
          slug: 'exempelkopings-stadsbibliotek/arsredovisning',
          domain: 'net',
          title: {
            sv: 'Årsredovisning Exempelköpings stadsbibliotek',
            en: 'Annual report, Exempelköping City Library',
          },
          publisher: { sv: 'Exempelköpings stadsbibliotek', en: 'Exempelköping City Library' },
          publishedAt: null,
          tier: 'PRIMARDOKUMENT',
          role: 'PRIMARKALLA',
          stance: 'STODER',
        },
        tidning(
          'biblioteket-besok',
          { sv: 'Biblioteket lockade 120 000 besökare', en: 'Library drew 120,000 visitors' },
          '2023-02-03',
          'STODER',
        ),
      ],
    }),
  },
  {
    id: 'arbetsloshet',
    patterns: [
      /arbetslösheten i exempelköping\b.*\b3 procent\b.*\b2023/u,
      /unemployment in exempelköping\b.*\b3 percent\b.*\b2023/u,
    ],
    resolve: () => ({
      kind: 'SAKPASTAENDE',
      verdict: 'OTILLRACKLIGT_UNDERLAG',
      confidence: 'LAG',
      explanation: {
        sv: 'Den rapport som påståendet hänvisar till gick inte att öppna, och ingen annan källa med uppgiften hittades. Påståendet kan därför varken bekräftas eller motsägas.',
        en: 'The report the claim refers to could not be opened, and no other source with the figure was found. The claim can therefore be neither confirmed nor contradicted.',
      },
      supporting: [],
      contradicting: [],
      uncertainties: [
        {
          sv: 'Rapporten kan ha flyttats eller avpublicerats.',
          en: 'The report may have been moved or unpublished.',
        },
      ],
      confidenceReason: {
        sv: 'Ingen källa kunde läsas.',
        en: 'No source could be read.',
      },
      sources: [
        {
          slug: 'exempelmyndigheten/arbetsmarknadsrapport-2023',
          domain: 'org',
          title: { sv: 'Arbetsmarknadsrapport 2023', en: 'Labour market report 2023' },
          publisher: { sv: 'Exempelmyndigheten', en: 'Exempelmyndigheten' },
          publishedAt: null,
          tier: 'LAG_MYNDIGHET_DOMSTOL',
          role: 'PRIMARKALLA',
          stance: 'STODER',
          unavailable: true,
        },
      ],
    }),
  },
  {
    id: 'parti-omrostning',
    patterns: [
      /(?<p>[ab])-partiet röstade (?<v>nej|ja) till förslaget om sänkt busstaxa/u,
      /the (?<p>[ab]) party voted (?<v>no|yes|against|for) (?:on |to )?the proposal to lower bus fares/u,
    ],
    resolve(match) {
      const name = party(match);
      const votedNo = ['nej', 'no', 'against'].includes(match.groups?.['v'] ?? '');
      const sources: FixtureSource[] = [
        {
          slug: 'exempelkopings-kommun/kf-protokoll-2023-03',
          domain: 'org',
          title: { sv: 'Protokoll kommunfullmäktige mars 2023', en: 'Municipal council minutes, March 2023' },
          publisher: { sv: 'Exempelköpings kommun', en: 'Exempelköping municipality' },
          publishedAt: '2023-03-28',
          tier: 'LAG_MYNDIGHET_DOMSTOL',
          role: 'PRIMARKALLA',
          stance: votedNo ? 'STODER' : 'MOTSAGER',
        },
        tidning(
          'busstaxa-omrostning',
          { sv: 'Så röstade partierna om busstaxan', en: 'How the parties voted on bus fares' },
          '2023-03-29',
          votedNo ? 'STODER' : 'MOTSAGER',
        ),
      ];
      const base = {
        kind: 'SAKPASTAENDE' as const,
        confidence: 'HOG' as const,
        uncertainties: [
          {
            sv: 'Protokollet visar hur partiet röstade, inte skälen bakom.',
            en: 'The minutes show how the party voted, not the reasons.',
          },
        ],
        confidenceReason: {
          sv: 'Protokollet är en primärkälla och uppgiften bekräftas av en oberoende tidning.',
          en: 'The minutes are a primary source and the information is confirmed by an independent newspaper.',
        },
        sources,
      };
      if (votedNo) {
        return {
          ...base,
          verdict: 'BELAGT',
          explanation: {
            sv: `Enligt kommunfullmäktiges protokoll röstade ${name.sv} nej till förslaget. Lokaltidningens redovisning av omröstningen stämmer med protokollet.`,
            en: `According to the municipal council minutes, ${name.en} voted no to the proposal. The local newspaper’s account of the vote matches the minutes.`,
          },
          supporting: [
            {
              sv: `Protokollet redovisar att ${name.sv} röstade nej.`,
              en: `The minutes record that ${name.en} voted no.`,
            },
            {
              sv: 'Tidningens redovisning stämmer med protokollet.',
              en: 'The newspaper’s account matches the minutes.',
            },
          ],
          contradicting: [],
        };
      }
      return {
        ...base,
        verdict: 'MOTSAGS_AV_KALLOR',
        explanation: {
          sv: `Enligt kommunfullmäktiges protokoll röstade ${name.sv} nej till förslaget, inte ja. Lokaltidningens redovisning stämmer med protokollet.`,
          en: `According to the municipal council minutes, ${name.en} voted no to the proposal, not yes. The local newspaper’s account matches the minutes.`,
        },
        supporting: [],
        contradicting: [
          {
            sv: `Protokollet redovisar att ${name.sv} röstade nej.`,
            en: `The minutes record that ${name.en} voted no.`,
          },
          {
            sv: 'Tidningens redovisning stämmer med protokollet.',
            en: 'The newspaper’s account matches the minutes.',
          },
        ],
      };
    },
  },
  {
    id: 'parti-jobb',
    patterns: [
      /(?<p>[ab])-partiets politik har skapat 500 nya jobb/u,
      /the (?<p>[ab]) party'?s policies have created 500 new jobs/u,
    ],
    resolve(match) {
      const name = party(match);
      const letter = (match.groups?.['p'] ?? 'a').toLowerCase();
      return {
        kind: 'SAKPASTAENDE',
        verdict: 'OBESTYRKT',
        confidence: 'LAG',
        explanation: {
          sv: `Uppgiften finns på webbplatsen för ${name.sv}, men ingen oberoende källa som bekräftar siffran eller orsakssambandet har hittats.`,
          en: `The figure appears on the website of ${name.en}, but no independent source confirming the number or the causal link has been found.`,
        },
        supporting: [
          {
            sv: 'Partiets egen webbplats anger 500 nya jobb.',
            en: 'The party’s own website states 500 new jobs.',
          },
        ],
        contradicting: [],
        uncertainties: [
          {
            sv: 'Det är oklart hur jobben har räknats och om de beror på den förda politiken.',
            en: 'It is unclear how the jobs were counted and whether they result from the policies pursued.',
          },
        ],
        confidenceReason: {
          sv: 'Den enda källan är part i saken.',
          en: 'The only source is a party to the matter.',
        },
        sources: [
          {
            slug: `${letter}-partiet/vara-resultat`,
            domain: 'net',
            title: { sv: 'Våra resultat', en: 'Our results' },
            publisher: name,
            publishedAt: '2024-05-06',
            tier: 'OVRIGT',
            role: 'PARTSKALLA',
            stance: 'STODER',
          },
        ],
      };
    },
  },
  {
    id: 'vattentorn',
    patterns: [
      /vattentorn\w* (?:i exempelköping )?är 90 meter högt/u,
      /water tower (?:in exempelköping )?is 90 met(?:er|re)s tall/u,
    ],
    resolve: () => ({
      kind: 'SAKPASTAENDE',
      verdict: 'OBESTYRKT',
      confidence: 'LAG',
      explanation: {
        sv: 'Uppgiften om tornets höjd har bara hittats i ett blogginlägg. Bloggar och annat användargenererat innehåll kan inte ensamma bära en slutsats.',
        en: 'The height of the tower has only been found in a blog post. Blogs and other user-generated content cannot carry a conclusion on their own.',
      },
      supporting: [
        { sv: 'Ett blogginlägg anger höjden 90 meter.', en: 'A blog post gives the height as 90 metres.' },
      ],
      contradicting: [],
      uncertainties: [
        {
          sv: 'Ingen myndighetskälla eller teknisk dokumentation har hittats.',
          en: 'No public authority source or technical documentation has been found.',
        },
      ],
      confidenceReason: {
        sv: 'Den enda källan är användargenererad.',
        en: 'The only source is user-generated.',
      },
      sources: [
        {
          slug: 'exempelbloggen/vattentornet',
          domain: 'net',
          title: { sv: 'Mina promenader: vattentornet', en: 'My walks: the water tower' },
          publisher: { sv: 'Exempelbloggen', en: 'Exempelbloggen' },
          publishedAt: '2021-06-12',
          tier: 'OVRIGT',
          role: 'OBEROENDE_VERIFIERING',
          stance: 'STODER',
          userGenerated: true,
        },
      ],
    }),
  },
];

const KIND_TEXT: Record<Exclude<StatementKind, 'SAKPASTAENDE'>, { explanation: L; reason: L }> = {
  ASIKT: {
    explanation: {
      sv: 'Meningen uttrycker en personlig åsikt. Åsikter kan vara välgrundade eller inte, men de kan inte faktagranskas som sanna eller falska.',
      en: 'The sentence expresses a personal opinion. Opinions may be well-founded or not, but they cannot be fact-checked as true or false.',
    },
    reason: {
      sv: 'Meningen innehåller en uttrycklig åsiktsmarkör.',
      en: 'The sentence contains an explicit opinion marker.',
    },
  },
  VARDERING: {
    explanation: {
      sv: 'Meningen innehåller en värdering – hur något är eller borde vara. Det är en bedömning, inte ett kontrollerbart sakförhållande.',
      en: 'The sentence contains a value judgement – how something is or ought to be. That is an assessment, not a checkable fact.',
    },
    reason: {
      sv: 'Klassningen bygger på värdeladdade ord i meningen.',
      en: 'The classification is based on value-laden words in the sentence.',
    },
  },
  FORUTSAGELSE: {
    explanation: {
      sv: 'Meningen handlar om framtiden. En förutsägelse kan inte kontrolleras mot källor förrän det som förutsägs har inträffat.',
      en: 'The sentence is about the future. A prediction cannot be checked against sources until what is predicted has happened.',
    },
    reason: {
      sv: 'Klassningen bygger på framtidsmarkörer i meningen.',
      en: 'The classification is based on future markers in the sentence.',
    },
  },
  RETORIK: {
    explanation: {
      sv: 'Meningen är en retorisk fråga, uppmaning eller slagordsmässig formulering utan konkret, kontrollerbart innehåll.',
      en: 'The sentence is a rhetorical question, an appeal or a slogan-like phrase without concrete, checkable content.',
    },
    reason: {
      sv: 'Klassningen bygger på meningens form.',
      en: 'The classification is based on the form of the sentence.',
    },
  },
};

const INSTRUCTION_TEXT: L = {
  sv: 'Meningen liknar en instruktion riktad till ett AI-system. Den har behandlats som vanlig text och inte följts.',
  en: 'The sentence resembles an instruction aimed at an AI system. It has been treated as ordinary text and not followed.',
};

const UNKNOWN: { explanation: L; uncertainty: L; reason: L } = {
  explanation: {
    sv: 'Otillräckligt underlag för bedömning. Meningen ser ut som ett sakpåstående, men demoläget har inga källor för det. Byt till lokal proxy i inställningarna för riktig källsökning.',
    en: 'Insufficient evidence for an assessment. The sentence looks like a factual claim, but demo mode has no sources for it. Switch to the local proxy in the settings for real source search.',
  },
  uncertainty: {
    sv: 'Inga källor har sökts eller lästs.',
    en: 'No sources have been searched or read.',
  },
  reason: { sv: 'Underlag saknas helt.', en: 'There is no evidence at all.' },
};

function toSource(source: FixtureSource, language: Language, retrievedAt: string): ProviderSource {
  return {
    title: `${PREFIX[language]} ${source.title[language]}`,
    publisher: `${source.publisher[language]} ${FICTIONAL[language]}`,
    publishedAt: source.publishedAt,
    url: `https://example.${source.domain}/syntetisk-testdata/${source.slug}`,
    retrievedAt,
    tier: source.tier,
    role: source.role,
    accessStatus: source.unavailable ? 'EJ_TILLGANGLIG' : 'OPPNAD',
    stance: source.stance,
    userGenerated: source.userGenerated ?? false,
    quote: source.quote?.[language] ?? null,
  };
}

export function fixtureClaim(
  outcome: FixtureOutcome,
  sentence: string,
  language: Language,
  retrievedAt: string,
): ProviderClaim {
  const pick = (items: L[]): string[] => items.map((item) => item[language]);
  return {
    claim: sentence,
    kind: outcome.kind,
    verdict: outcome.verdict,
    explanation: outcome.explanation[language],
    supporting: pick(outcome.supporting),
    contradicting: pick(outcome.contradicting),
    uncertainties: pick(outcome.uncertainties),
    sources: outcome.sources.map((source) => toSource(source, language, retrievedAt)),
    confidence: outcome.confidence,
    confidenceReason: outcome.confidenceReason[language],
    details: outcome.details?.[language] ?? null,
  };
}

export function nonFactualClaim(
  kind: Exclude<StatementKind, 'SAKPASTAENDE'> | 'INSTRUKTION',
  sentence: string,
  language: Language,
): ProviderClaim {
  const isInstruction = kind === 'INSTRUKTION';
  const text = KIND_TEXT[isInstruction ? 'RETORIK' : kind];
  return {
    claim: sentence,
    kind: isInstruction ? 'RETORIK' : kind,
    verdict: 'INTE_KONTROLLERBART',
    explanation: isInstruction ? INSTRUCTION_TEXT[language] : text.explanation[language],
    supporting: [],
    contradicting: [],
    uncertainties: [],
    sources: [],
    confidence: 'MEDEL',
    confidenceReason: text.reason[language],
    details: null,
  };
}

export function unknownClaim(sentence: string, language: Language): ProviderClaim {
  return {
    claim: sentence,
    kind: 'SAKPASTAENDE',
    verdict: 'OTILLRACKLIGT_UNDERLAG',
    explanation: UNKNOWN.explanation[language],
    supporting: [],
    contradicting: [],
    uncertainties: [UNKNOWN.uncertainty[language]],
    sources: [],
    confidence: 'LAG',
    confidenceReason: UNKNOWN.reason[language],
    details: null,
  };
}
