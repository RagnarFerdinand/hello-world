/**
 * Deterministisk källklassning. Språkmodellen föreslår källtyp, men vissa
 * frågor avgörs här av domännamnet så att modellen inte kan uppvärdera en källa:
 *  - bara kända myndighets-/statistikdomäner får de två högsta källtyperna
 *  - bara fristående faktagranskare på en fast lista får den källtypen
 *  - riksdagspartiernas egna webbplatser är alltid partskällor
 *  - kända plattformar för användargenererat innehåll räknas alltid som sådant
 *  - plattformar som kräver inloggning hämtas aldrig
 */
import type { SourceRole, SourceTier } from '../src/core/types';

function matches(hostname: string, domain: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  return host === domain || host.endsWith(`.${domain}`);
}

/**
 * Domänsuffix som är förbehållna offentliga organ. Listan är uttrycklig: ett
 * mönster som "gov.<landskod>" vore fel, eftersom "gov" under de flesta
 * landsdomäner kan registreras av vem som helst.
 */
const AUTHORITY_SUFFIXES = [
  'gov.uk',
  'gov.scot',
  'gov.wales',
  'gov.ie',
  'gov.au',
  'govt.nz',
  'gc.ca',
  'canada.ca',
  'gov.in',
  'gov.sg',
  'gov.za',
  'gov.br',
  'gouv.fr',
  'go.jp',
  'admin.ch',
  'bund.de',
  'europa.eu',
];

/** Svenska och internationella myndigheter, domstolar och statistikorgan. */
const AUTHORITY_DOMAINS = [
  'riksdagen.se',
  'regeringen.se',
  'government.se',
  'lagrummet.se',
  'domstol.se',
  'scb.se',
  'skatteverket.se',
  'forsakringskassan.se',
  'pensionsmyndigheten.se',
  'arbetsformedlingen.se',
  'migrationsverket.se',
  'polisen.se',
  'bra.se',
  'aklagare.se',
  'kriminalvarden.se',
  'folkhalsomyndigheten.se',
  'socialstyrelsen.se',
  'lakemedelsverket.se',
  'livsmedelsverket.se',
  'jordbruksverket.se',
  'naturvardsverket.se',
  'energimyndigheten.se',
  'trafikverket.se',
  'transportstyrelsen.se',
  'trafa.se',
  'skolverket.se',
  'uka.se',
  'riksbank.se',
  'konj.se',
  'esv.se',
  'riksrevisionen.se',
  'riksgalden.se',
  'fi.se',
  'val.se',
  'msb.se',
  'smhi.se',
  'boverket.se',
  'kronofogden.se',
  'imy.se',
  'do.se',
  'jo.se',
  'jk.se',
  'tillvaxtverket.se',
  'tillvaxtanalys.se',
  'konkurrensverket.se',
  'kolada.se',
  'av.se',
  'kemi.se',
  'havochvatten.se',
  'skogsstyrelsen.se',
  'sgu.se',
  'lantmateriet.se',
  'bolagsverket.se',
  'tullverket.se',
  'forsvarsmakten.se',
  'ekobrottsmyndigheten.se',
  'statskontoret.se',
  'vr.se',
  'sbu.se',
  'tlv.se',
  'ivo.se',
  'pts.se',
  'csn.se',
  'ei.se',
  'svk.se',
  'stralsakerhetsmyndigheten.se',
  'sida.se',
  'mi.se',
  'regjeringen.no',
  'stortinget.no',
  'fhi.no',
  'ft.dk',
  'sst.dk',
  'thl.fi',
  'finlex.fi',
  'eduskunta.fi',
  'bundestag.de',
  'bundesregierung.de',
  'ipcc.ch',
  'wto.org',
  'bis.org',
  'iea.org',
  'unhcr.org',
  'fao.org',
  'nato.int',
  'icj-cij.org',
  'un.org',
  'who.int',
  'oecd.org',
  'worldbank.org',
  'imf.org',
  'ilo.org',
  'coe.int',
  'ssb.no',
  'dst.dk',
  'stat.fi',
  'destatis.de',
  'insee.fr',
];

/**
 * Etablerade, fristående faktagranskare. Källtypen "oberoende faktagranskare"
 * ges bara till dessa – vem som helst kan kalla sin webbplats faktagranskning.
 */
const FACT_CHECKER_DOMAINS = [
  'kallkritikbyran.se',
  'faktisk.no',
  'tjekdet.dk',
  'faktabaari.fi',
  'factcheck.org',
  'politifact.com',
  'snopes.com',
  'fullfact.org',
  'correctiv.org',
  'africacheck.org',
  'chequeado.com',
  'maldita.es',
  'newtral.es',
  'pagellapolitica.it',
  'leadstories.com',
  'factcheck.afp.com',
];

/**
 * Riksdagspartiernas egna webbplatser – samtliga åtta, behandlade exakt lika.
 * De är alltid partskällor: de kan visa vad partiet sagt eller beslutat men
 * inte ensamma belägga partiets beskrivning av verkligheten.
 */
const PARTY_DOMAINS = [
  'socialdemokraterna.se',
  'moderaterna.se',
  'sd.se',
  'centerpartiet.se',
  'vansterpartiet.se',
  'kristdemokraterna.se',
  'liberalerna.se',
  'mp.se',
];

/** Plattformar där innehållet i huvudsak är användargenererat. */
const UGC_DOMAINS = [
  'facebook.com',
  'fb.com',
  'instagram.com',
  'threads.net',
  'threads.com',
  'x.com',
  'twitter.com',
  'truthsocial.com',
  'gab.com',
  'rumble.com',
  'tiktok.com',
  'youtube.com',
  'youtu.be',
  'reddit.com',
  'linkedin.com',
  'tumblr.com',
  'quora.com',
  'medium.com',
  'substack.com',
  'blogspot.com',
  'wordpress.com',
  'blogg.se',
  'github.io',
  'sites.google.com',
  'weebly.com',
  'wixsite.com',
  'fandom.com',
  'flashback.org',
  'familjeliv.se',
  'wikipedia.org',
  'bsky.app',
  'mastodon.social',
  'telegram.org',
  't.me',
  'vk.com',
  'pinterest.com',
  'discord.com',
];

/**
 * Plattformar som normalt kräver inloggning. Proxyn loggar aldrig in och
 * kringgår inga spärrar, så dessa hämtas inte alls.
 */
const LOGIN_PLATFORMS = [
  'facebook.com',
  'fb.com',
  'instagram.com',
  'threads.net',
  'threads.com',
  'x.com',
  'twitter.com',
  'tiktok.com',
  'linkedin.com',
  'discord.com',
  't.me',
  'vk.com',
];

export function isAuthorityDomain(hostname: string, extra: readonly string[] = []): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  // Toppdomänen .gov är förbehållen amerikanska myndigheter.
  if (host.endsWith('.gov')) return true;
  return [...AUTHORITY_SUFFIXES, ...AUTHORITY_DOMAINS, ...extra].some((domain) => matches(host, domain));
}

export function isFactChecker(hostname: string): boolean {
  return FACT_CHECKER_DOMAINS.some((domain) => matches(hostname, domain));
}

export function isPartyDomain(hostname: string): boolean {
  return PARTY_DOMAINS.some((domain) => matches(hostname, domain));
}

export function isUgcPlatform(hostname: string): boolean {
  return UGC_DOMAINS.some((domain) => matches(hostname, domain));
}

export function isLoginPlatform(hostname: string): boolean {
  return LOGIN_PLATFORMS.some((domain) => matches(hostname, domain));
}

/**
 * Källtyper som går att avgöra av domännamnet avgörs här, inte av modellen:
 * de två högsta källtyperna ges bara till kända myndighetsdomäner, och
 * "oberoende faktagranskare" bara till de fristående faktagranskarna i listan.
 * Övriga källtyper (vetenskap, primärdokument, journalistik) är modellens
 * klassning och ger aldrig ensamma hög säkerhet.
 */
export function confirmTier(tier: SourceTier, hostname: string, extra: readonly string[] = []): SourceTier {
  if (
    (tier === 'LAG_MYNDIGHET_DOMSTOL' || tier === 'OFFICIELL_STATISTIK') &&
    !isAuthorityDomain(hostname, extra)
  ) {
    return 'OVRIGT';
  }
  if (tier === 'FAKTAGRANSKARE' && !isFactChecker(hostname)) return 'JOURNALISTIK';
  return tier;
}

/** Ett partis egen webbplats är alltid en partskälla, vad modellen än föreslår. */
export function confirmRole(role: SourceRole, hostname: string): SourceRole {
  return isPartyDomain(hostname) ? 'PARTSKALLA' : role;
}
