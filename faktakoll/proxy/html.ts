/**
 * Gör om en hämtad webbsida till ren text och läser ut titel, utgivare och
 * datum ur sidans egna metadata. Allt som returneras härifrån är opålitlig
 * data: det visas som text och ges till språkmodellen som data, aldrig som
 * instruktioner.
 */
import { parseIso } from '../src/core/dates';
import { capLength, cleanInline, cleanText } from '../src/core/text';

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '–',
  mdash: '—',
  hellip: '…',
  laquo: '«',
  raquo: '»',
  aring: 'å',
  auml: 'ä',
  ouml: 'ö',
  Aring: 'Å',
  Auml: 'Ä',
  Ouml: 'Ö',
  eacute: 'é',
  Eacute: 'É',
  uuml: 'ü',
  Uuml: 'Ü',
  oslash: 'ø',
  Oslash: 'Ø',
  aelig: 'æ',
  AElig: 'Æ',
  rsquo: '’',
  lsquo: '‘',
  rdquo: '”',
  ldquo: '“',
  copy: '©',
  shy: '',
};

export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z][a-z0-9]{1,10});/gi, (whole, body: string) => {
    if (body.startsWith('#')) {
      const code = body[1]?.toLowerCase() === 'x' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff))
        return ' ';
      return String.fromCodePoint(code);
    }
    return ENTITIES[body] ?? whole;
  });
}

export function decodeBody(bytes: Uint8Array, contentType: string): string {
  const fromHeader = /charset\s*=\s*["']?([\w-]+)/i.exec(contentType)?.[1];
  const sniff = new TextDecoder('latin1').decode(bytes.subarray(0, 2048));
  const fromMeta = /<meta[^>]+charset\s*=\s*["']?([\w-]+)/i.exec(sniff)?.[1];
  for (const label of [fromHeader, fromMeta, 'utf-8']) {
    if (!label) continue;
    try {
      return new TextDecoder(label, { fatal: false }).decode(bytes);
    } catch {
      // okänd teckenkodning – pröva nästa
    }
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
}

function metaContent(html: string, key: string): string | null {
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const patterns = [
    new RegExp(
      `<meta[^>]+(?:property|name|itemprop)\\s*=\\s*["']${escaped}["'][^>]*content\\s*=\\s*["']([^"']{1,500})["']`,
      'i',
    ),
    new RegExp(
      `<meta[^>]+content\\s*=\\s*["']([^"']{1,500})["'][^>]*(?:property|name|itemprop)\\s*=\\s*["']${escaped}["']`,
      'i',
    ),
  ];
  for (const pattern of patterns) {
    const match = pattern.exec(html);
    if (match?.[1]) return decodeEntities(match[1]);
  }
  return null;
}

/** Normaliserar ett datum från sidans metadata till ISO-format, eller null. */
export function normalizeDate(raw: string | null | undefined, now: Date): string | null {
  if (!raw) return null;
  const value = raw.trim();
  const dateOnly = /^(\d{4}-\d{2}-\d{2})(?:$|[T\s])/.exec(value)?.[1];
  const time = Date.parse(value);
  if (!dateOnly || Number.isNaN(time) || !parseIso(dateOnly)) return null;
  const year = Number(dateOnly.slice(0, 4));
  if (year < 1990 || time > now.getTime() + 24 * 60 * 60 * 1000) return null;
  return dateOnly;
}

export interface PageContent {
  title: string;
  siteName: string;
  publishedAt: string | null;
  updatedAt: string | null;
  text: string;
}

export function extractPage(html: string, hostname: string, now: Date): PageContent {
  const head = html.slice(0, 200_000);
  const jsonLd = (key: string): string | null =>
    new RegExp(`"${key}"\\s*:\\s*"([^"]{4,40})"`).exec(head)?.[1] ?? null;
  const rawTitle =
    metaContent(head, 'og:title') ?? /<title[^>]*>([^<]{1,500})<\/title>/i.exec(head)?.[1] ?? '';
  const siteName = metaContent(head, 'og:site_name') ?? metaContent(head, 'application-name') ?? hostname;
  const published =
    metaContent(head, 'article:published_time') ??
    metaContent(head, 'datePublished') ??
    metaContent(head, 'date') ??
    metaContent(head, 'dc.date') ??
    jsonLd('datePublished');
  const updated =
    metaContent(head, 'article:modified_time') ?? metaContent(head, 'dateModified') ?? jsonLd('dateModified');

  const body = html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|template|svg|head|iframe|object|select)\b[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<(?:br|hr)\b[^>]*>/gi, '\n')
    .replace(
      /<\/(?:p|div|section|article|li|ul|ol|h[1-6]|tr|table|blockquote|header|footer|main|aside|nav|figure|figcaption|dd|dt)\s*>/gi,
      '\n',
    )
    .replace(/<[^>]{0,2000}>/g, ' ');

  return {
    title: capLength(cleanInline(decodeEntities(rawTitle)), 300) || hostname,
    siteName: capLength(cleanInline(siteName), 200) || hostname,
    publishedAt: normalizeDate(published, now),
    updatedAt: normalizeDate(updated, now),
    text: cleanText(decodeEntities(body)),
  };
}

/** Jämförelseform för citatkontroll: gemener, enkla blanksteg, enhetliga citattecken och streck. */
export function normalizeForQuote(text: string): string {
  return cleanInline(text)
    .toLowerCase()
    .replace(/[“”„«»‘’‚′″]/g, '"')
    .replace(/'/g, '"')
    .replace(/[‐‑‒–—−]/g, '-')
    .replace(/\s+/g, ' ');
}

/** Sant om utdraget verkligen står på sidan (ordagrant efter normalisering). */
export function quoteAppearsIn(quote: string, pageText: string): boolean {
  const needle = normalizeForQuote(quote).replace(/^["\s…]+|["\s…]+$/g, '');
  if (needle.length < 20) return false;
  return normalizeForQuote(pageText).includes(needle);
}

/**
 * Väljer de stycken som mest liknar påståendet så att sidan ryms i modellens
 * indata. Ordningen på sidan behålls.
 */
export function selectRelevant(pageText: string, claim: string, budget: number): string {
  if (pageText.length <= budget) return pageText;
  const words = new Set(
    normalizeForQuote(claim)
      .split(/[^\p{L}\p{N}]+/u)
      .filter((word) => word.length >= 4 || /\d/.test(word)),
  );
  const paragraphs = pageText.split(/\n+/).filter((p) => p.trim() !== '');
  const scored = paragraphs.map((paragraph, index) => {
    const tokens = normalizeForQuote(paragraph).split(/[^\p{L}\p{N}]+/u);
    let score = 0;
    for (const token of tokens) if (words.has(token)) score += 1;
    return { index, paragraph, score: score + (index < 3 ? 0.5 : 0) };
  });
  const chosen = new Set<number>();
  let used = 0;
  for (const item of [...scored].sort((a, b) => b.score - a.score || a.index - b.index)) {
    if (used + item.paragraph.length + 1 > budget) continue;
    chosen.add(item.index);
    used += item.paragraph.length + 1;
    if (used >= budget * 0.95) break;
  }
  if (chosen.size === 0) return pageText.slice(0, budget);
  return scored
    .filter((item) => chosen.has(item.index))
    .map((item) => item.paragraph)
    .join('\n');
}
