/**
 * Skydd mot SSRF: proxyn hämtar adresser som en språkmodell har föreslagit och
 * får därför aldrig nå den egna datorn, det lokala nätverket eller molntjänsters
 * metadata-adresser. Endast publika adresser godkänns.
 */
import net from 'node:net';

function parseIPv4(address: string): number[] | null {
  const parts = address.split('.');
  if (parts.length !== 4) return null;
  const bytes = parts.map((part) => (/^\d{1,3}$/.test(part) ? Number(part) : NaN));
  return bytes.every((b) => Number.isInteger(b) && b >= 0 && b <= 255) ? bytes : null;
}

function isPublicIPv4(bytes: number[]): boolean {
  const [a = 0, b = 0, c = 0] = bytes;
  if (a === 0 || a === 10 || a === 127) return false; // "detta nät", privat, loopback
  if (a === 100 && b >= 64 && b <= 127) return false; // CGNAT
  if (a === 169 && b === 254) return false; // link-local, molnmetadata
  if (a === 168 && b === 63 && c === 129) return false; // Azures interna plattformsadress
  if (a === 172 && b >= 16 && b <= 31) return false; // privat
  if (a === 192 && b === 168) return false; // privat
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return false; // IETF, dokumentation
  if (a === 198 && (b === 18 || b === 19)) return false; // benchmark
  if (a === 198 && b === 51 && c === 100) return false; // dokumentation
  if (a === 203 && b === 0 && c === 113) return false; // dokumentation
  if (a >= 224) return false; // multicast, reserverat, broadcast
  return true;
}

/** Expanderar en IPv6-adress till åtta 16-bitarsgrupper. */
function parseIPv6(address: string): number[] | null {
  let text = address.toLowerCase();
  const zone = text.indexOf('%');
  if (zone !== -1) text = text.slice(0, zone);
  // Inbäddad IPv4 i slutet (t.ex. ::ffff:192.0.2.1).
  const lastColon = text.lastIndexOf(':');
  const tail = text.slice(lastColon + 1);
  if (tail.includes('.')) {
    const v4 = parseIPv4(tail);
    if (!v4) return null;
    const [a = 0, b = 0, c = 0, d = 0] = v4;
    text = `${text.slice(0, lastColon + 1)}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const halves = text.split('::');
  if (halves.length > 2) return null;
  const parse = (part: string): number[] | null => {
    if (part === '') return [];
    const groups = part.split(':').map((g) => (/^[0-9a-f]{1,4}$/.test(g) ? parseInt(g, 16) : NaN));
    return groups.every((g) => !Number.isNaN(g)) ? groups : null;
  };
  const head = parse(halves[0] ?? '');
  const rest = halves.length === 2 ? parse(halves[1] ?? '') : [];
  if (!head || !rest) return null;
  if (halves.length === 1) return head.length === 8 ? head : null;
  const missing = 8 - head.length - rest.length;
  if (missing < 1) return null;
  return [...head, ...new Array<number>(missing).fill(0), ...rest];
}

function embeddedIPv4(groups: number[], index: number): number[] {
  const high = groups[index] ?? 0;
  const low = groups[index + 1] ?? 0;
  return [high >> 8, high & 0xff, low >> 8, low & 0xff];
}

function isPublicIPv6(groups: number[]): boolean {
  const [g0 = 0, g1 = 0, g2 = 0, g3 = 0, g4 = 0, g5 = 0] = groups;
  const firstSixZero = g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0;
  if (groups.every((g) => g === 0)) return false; // ::
  if (firstSixZero && g5 === 0 && groups[6] === 0 && groups[7] === 1) return false; // ::1
  if (firstSixZero && (g5 === 0xffff || g5 === 0)) return isPublicIPv4(embeddedIPv4(groups, 6)); // mappad/kompatibel
  if (g0 === 0x64 && g1 === 0xff9b) return isPublicIPv4(embeddedIPv4(groups, 6)); // NAT64
  if (g0 === 0x2002) return isPublicIPv4(embeddedIPv4(groups, 1)); // 6to4
  if ((g0 & 0xfe00) === 0xfc00) return false; // unik lokal fc00::/7
  if ((g0 & 0xffc0) === 0xfe80) return false; // link-local fe80::/10
  if ((g0 & 0xffc0) === 0xfec0) return false; // utgången site-local fec0::/10
  if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0xffff && g5 === 0) {
    return isPublicIPv4(embeddedIPv4(groups, 6)); // IPv4-översatt ::ffff:0:0/96
  }
  if ((g0 & 0xff00) === 0xff00) return false; // multicast
  if (g0 === 0x2001 && g1 === 0x0db8) return false; // dokumentation
  if (g0 === 0x2001 && g1 === 0) return false; // Teredo
  return true;
}

/** Sant endast för adresser som går att nå på det publika internet. */
export function isPublicAddress(address: string): boolean {
  const family = net.isIP(address.includes('%') ? address.slice(0, address.indexOf('%')) : address);
  if (family === 4) {
    const bytes = parseIPv4(address);
    return bytes !== null && isPublicIPv4(bytes);
  }
  if (family === 6) {
    const groups = parseIPv6(address);
    return groups !== null && isPublicIPv6(groups);
  }
  return false;
}

/** Värdnamn som aldrig ska slås upp, oavsett vad DNS svarar. */
export function isForbiddenHostname(hostname: string): boolean {
  const host = hostname
    .toLowerCase()
    .replace(/\.$/, '')
    .replace(/^\[|\]$/g, '');
  if (host === '' || host === 'localhost') return true;
  if (/\.(?:localhost|local|internal|lan|home|intranet|corp|test|invalid|example|onion)$/.test(host))
    return true;
  if (!host.includes('.') && net.isIP(host) === 0) return true; // enledat namn
  if (net.isIP(host) !== 0) return !isPublicAddress(host);
  // Värdnamn som bara består av siffror och punkter tolkas på olika sätt av olika klienter.
  if (/^[\d.]+$/.test(host) || /^0x[0-9a-f]+$/i.test(host)) return true;
  return false;
}
