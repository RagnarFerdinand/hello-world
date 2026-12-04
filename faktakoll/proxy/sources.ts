/**
 * Deterministisk källklassning. Språkmodellen föreslår källtyp, men vissa
 * frågor avgörs här av domännamnet så att modellen inte kan uppvärdera en källa:
 *  - bara kända myndighets-/statistikdomäner får de två högsta källtyperna
 *  - kända plattformar för användargenererat innehåll räknas alltid som sådant
 *  - plattformar som kräver inloggning hämtas aldrig
 */
import type { SourceTier } from '../src/core/types';

function matches(hostname: string, domain: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  return host === domain || host.endsWith(`.${domain}`);
}

const AUTHORITY_SUFFIX =
  /(?:^|\.)(?:gov|gov\.[a-z]{2}|gouv\.fr|gc\.ca|govt\.nz|go\.jp|admin\.ch|bund\.de|europa\.eu)$/;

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

/** Plattformar där innehållet i huvudsak är användargenererat. */
const UGC_DOMAINS = [
  'facebook.com',
  'fb.com',
  'instagram.com',
  'threads.net',
  'x.com',
  'twitter.com',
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
  if (AUTHORITY_SUFFIX.test(host)) return true;
  return [...AUTHORITY_DOMAINS, ...extra].some((domain) => matches(host, domain));
}

export function isUgcPlatform(hostname: string): boolean {
  return UGC_DOMAINS.some((domain) => matches(hostname, domain));
}

export function isLoginPlatform(hostname: string): boolean {
  return LOGIN_PLATFORMS.some((domain) => matches(hostname, domain));
}

/** Tillåter de två högsta källtyperna endast för kända myndighetsdomäner. */
export function confirmTier(tier: SourceTier, hostname: string, extra: readonly string[] = []): SourceTier {
  if (
    (tier === 'LAG_MYNDIGHET_DOMSTOL' || tier === 'OFFICIELL_STATISTIK') &&
    !isAuthorityDomain(hostname, extra)
  ) {
    return 'OVRIGT';
  }
  return tier;
}
