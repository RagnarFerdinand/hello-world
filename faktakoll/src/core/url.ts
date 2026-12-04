import { LIMITS } from './limits';

export interface SafeUrl {
  /** Normaliserad adress som är säker att använda i href. */
  href: string;
  /** Värdnamn i ASCII-form (punycode) – visas bredvid länken så att målet syns. */
  hostname: string;
}

/**
 * Godkänner endast http(s)-adresser utan inbäddade inloggningsuppgifter.
 * Allt annat (javascript:, data:, file:, blob:, chrome: …) avvisas.
 */
export function parseHttpUrl(raw: unknown): SafeUrl | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (trimmed === '' || trimmed.length > LIMITS.maxUrlLength) return null;
  // Blanksteg och styrtecken tas tyst bort av URL-tolken; avvisa i stället.
  if (/[\s\p{Cc}]/u.test(trimmed)) return null;
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (url.username !== '' || url.password !== '') return null;
  if (url.hostname === '') return null;
  return { href: url.href, hostname: url.hostname };
}

/** Sant endast för http://127.0.0.1[:port] och http://localhost[:port] utan sökväg. */
export function parseLoopbackOrigin(raw: unknown): string | null {
  const parsed = parseHttpUrl(raw);
  if (!parsed) return null;
  const url = new URL(parsed.href);
  if (url.protocol !== 'http:') return null;
  if (url.hostname !== '127.0.0.1' && url.hostname !== 'localhost') return null;
  if (url.pathname !== '/' || url.search !== '' || url.hash !== '') return null;
  return url.origin;
}

const SECOND_LEVEL = new Set(['co', 'com', 'org', 'net', 'gov', 'ac', 'edu']);

/**
 * Grov uppskattning av registrerbar domän (utan fullständig Public Suffix List).
 * Används bara för att avgöra om två källor rimligen är oberoende av varandra.
 */
export function registrableDomain(hostname: string): string {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  const labels = host.split('.');
  if (labels.length <= 2) return host;
  const tld = labels[labels.length - 1] ?? '';
  const second = labels[labels.length - 2] ?? '';
  const take = tld.length === 2 && SECOND_LEVEL.has(second) ? 3 : 2;
  return labels.slice(-take).join('.');
}
