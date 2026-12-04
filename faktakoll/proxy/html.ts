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
  const fromMeta = /<meta[^>]{0,300}charset\s{0,5}=\s{0,5}["']?([\w-]{1,40})/i.exec(sniff)?.[1];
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

// ---------------------------------------------------------------------------
// HTML-läsning i ett enda svep.
//
// Sidan är opålitlig och kan vara skriven för att få en tolkare att fastna.
// Därför används inga reguljära uttryck som spänner över hela dokumentet:
// taggar hittas med indexOf, varje position läses högst ett par gånger, och
// tidsåtgången växer linjärt med sidans storlek.
// ---------------------------------------------------------------------------

const MAX_TAG_LENGTH = 4000;

/** Element vars innehåll aldrig är löpande text. */
const DROPPED_ELEMENTS = new Set([
  'script',
  'style',
  'noscript',
  'template',
  'svg',
  'iframe',
  'object',
  'select',
  'textarea',
  'head',
]);
const VOID_ELEMENTS = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'source',
  'track',
  'wbr',
]);
const BLOCK_ELEMENTS = new Set([
  'p',
  'div',
  'section',
  'article',
  'li',
  'ul',
  'ol',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'tr',
  'table',
  'blockquote',
  'header',
  'footer',
  'main',
  'aside',
  'nav',
  'figure',
  'figcaption',
  'dd',
  'dt',
]);

function isSpace(char: string | undefined): boolean {
  return char === ' ' || char === '\n' || char === '\t' || char === '\r' || char === '\f';
}

/** Gemener för A–Z utan att strängens längd ändras (till skillnad från toLowerCase). */
function asciiLower(text: string): string {
  return text.replace(/[A-Z]+/g, (run) => run.toLowerCase());
}

/** Läser attributen i en tagg (texten mellan < och >). Linjär; första förekomsten gäller. */
export function parseAttributes(tag: string): Map<string, string> {
  const attrs = new Map<string, string>();
  const n = tag.length;
  let i = 0;
  while (i < n && !isSpace(tag[i])) i += 1;
  while (i < n) {
    while (i < n && (isSpace(tag[i]) || tag[i] === '/')) i += 1;
    const nameStart = i;
    while (i < n && !isSpace(tag[i]) && tag[i] !== '=' && tag[i] !== '/') i += 1;
    const name = asciiLower(tag.slice(nameStart, i));
    while (i < n && isSpace(tag[i])) i += 1;
    let value = '';
    if (tag[i] === '=') {
      i += 1;
      while (i < n && isSpace(tag[i])) i += 1;
      const quote = tag[i];
      if (quote === '"' || quote === "'") {
        const end = tag.indexOf(quote, i + 1);
        value = tag.slice(i + 1, end === -1 ? n : end);
        i = end === -1 ? n : end + 1;
      } else {
        const valueStart = i;
        while (i < n && !isSpace(tag[i])) i += 1;
        value = tag.slice(valueStart, i);
      }
    }
    if (name !== '' && !attrs.has(name)) attrs.set(name, value);
    else if (i === nameStart) i += 1;
  }
  return attrs;
}

// Vanliga sätt att dölja text med en inline-stil: inte visad, osynlig,
// nollstor, genomskinlig, bortklippt eller flyttad långt utanför sidan.
const HIDING_STYLE =
  /(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*(?:hidden|collapse)|font-size\s*:\s*0(?:px|em|rem|pt|%)?|opacity\s*:\s*0(?:\.0+)?|(?:max-)?(?:height|width)\s*:\s*0(?:px|em|rem|%)?|color\s*:\s*transparent|clip(?:-path)?\s*:\s*(?:rect\(\s*0[^)]{0,40}\)|inset\(\s*(?:50|100)%[^)]{0,40}\))|(?:left|top|text-indent|margin-left|margin-top)\s*:\s*-\d{3,}(?:\.\d+)?(?:px|em|rem|%)?)\s*(?:!important\s*)?(?:;|$)/i;

/** Sant om taggen själv säger att elementet inte visas för en läsare. */
function hidesContent(attrs: Map<string, string>): boolean {
  if (attrs.has('hidden') && attrs.get('hidden')?.toLowerCase() !== 'until-found') return true;
  if (attrs.get('aria-hidden')?.trim().toLowerCase() === 'true') return true;
  const style = attrs.get('style');
  return style !== undefined && style.length <= 2000 && HIDING_STYLE.test(style);
}

interface Tag {
  name: string;
  closing: boolean;
  selfClosing: boolean;
  /** Texten mellan < och >, högst MAX_TAG_LENGTH tecken. */
  body: string;
  end: number;
}

/**
 * Går igenom dokumentet tagg för tagg. `onText` får texten mellan taggar,
 * `onTag` varje tagg och returnerar den position läsningen ska fortsätta från.
 */
function scan(
  html: string,
  onText: (text: string) => void,
  onTag: (tag: Tag, lower: string) => number,
): void {
  const lower = asciiLower(html);
  const n = html.length;
  let i = 0;
  let nextGt = -2;
  while (i < n) {
    const lt = html.indexOf('<', i);
    if (lt === -1) {
      onText(html.slice(i));
      return;
    }
    if (lt > i) onText(html.slice(i, lt));
    if (html.startsWith('<!--', lt)) {
      const end = html.indexOf('-->', lt + 4);
      onText(' ');
      if (end === -1) return;
      i = end + 3;
      continue;
    }
    const next = html[lt + 1];
    const startsTag = next !== undefined && /[a-zA-Z/!?]/.test(next);
    if (!startsTag) {
      onText('<');
      i = lt + 1;
      continue;
    }
    // Positionen för nästa ">" återanvänds så att samma sträcka inte söks igenom flera gånger.
    if (nextGt !== -1 && nextGt < lt) nextGt = html.indexOf('>', lt + 1);
    if (nextGt === -1) {
      // Ingen tagg avslutas längre fram: resten är inte uppmärkning som går att tolka.
      return;
    }
    const body = html.slice(lt + 1, Math.min(nextGt, lt + 1 + MAX_TAG_LENGTH));
    const closing = body.startsWith('/');
    let nameEnd = closing ? 1 : 0;
    while (nameEnd < body.length && /[a-zA-Z0-9]/.test(body[nameEnd] ?? '')) nameEnd += 1;
    const tag: Tag = {
      name: asciiLower(body.slice(closing ? 1 : 0, nameEnd)),
      closing,
      selfClosing: body.endsWith('/'),
      body,
      end: nextGt + 1,
    };
    i = Math.max(onTag(tag, lower), nextGt + 1);
  }
}

/** Positionen direkt efter sluttaggen `</name>`, eller -1 om den saknas. */
function afterClosingTag(lower: string, name: string, from: number): number {
  const close = lower.indexOf(`</${name}`, from);
  if (close === -1) return -1;
  const gt = lower.indexOf('>', close);
  return gt === -1 ? -1 : gt + 1;
}

interface HeadData {
  title: string;
  meta: Map<string, string>;
}

/** Läser <title> och <meta>-uppgifter ur dokumentets början. */
function readHead(head: string): HeadData {
  const meta = new Map<string, string>();
  let title = '';
  scan(
    head,
    () => undefined,
    (tag, lower) => {
      if (tag.closing) return tag.end;
      if (tag.name === 'meta') {
        const attrs = parseAttributes(tag.body);
        const key = attrs.get('property') ?? attrs.get('name') ?? attrs.get('itemprop');
        const content = attrs.get('content');
        if (key && content && content.length <= 500) {
          const normalized = key.trim().toLowerCase();
          if (!meta.has(normalized)) meta.set(normalized, decodeEntities(content));
        }
      } else if (tag.name === 'title' && title === '') {
        const close = lower.indexOf('</title', tag.end);
        if (close !== -1) title = head.slice(tag.end, Math.min(close, tag.end + 500));
      } else if (tag.name === 'script' || tag.name === 'style') {
        const after = afterClosingTag(lower, tag.name, tag.end);
        return after === -1 ? head.length : after;
      }
      return tag.end;
    },
  );
  return { title, meta };
}

/**
 * Gör om sidan till löpande text. Skript, stilmallar och liknande tas bort,
 * och även element som sidan själv markerar som dolda (hidden, aria-hidden,
 * display:none m.m.): text som en läsare inte ser ska inte kunna användas som
 * belägg. Döljs texten på annat sätt – till exempel via en extern stilmall –
 * upptäcks det inte; se LIMITATIONS.md.
 */
export function htmlToText(html: string): string {
  const out: string[] = [];
  let hidden: { name: string; depth: number } | null = null;
  scan(
    html,
    (text) => {
      if (hidden === null) out.push(text);
    },
    (tag, lower) => {
      if (hidden !== null) {
        if (tag.name === hidden.name) {
          if (tag.closing) hidden.depth -= 1;
          else if (!tag.selfClosing) hidden.depth += 1;
          if (hidden.depth <= 0) hidden = null;
        }
        return tag.end;
      }
      if (tag.closing) {
        out.push(BLOCK_ELEMENTS.has(tag.name) ? '\n' : ' ');
        return tag.end;
      }
      if (DROPPED_ELEMENTS.has(tag.name)) {
        out.push(' ');
        const after = afterClosingTag(lower, tag.name, tag.end);
        // Ett <head> utan sluttagg hoppas över som en vanlig tagg; för övriga
        // gäller som i en webbläsare att resten av dokumentet hör till elementet.
        if (after === -1) return tag.name === 'head' ? tag.end : html.length;
        return after;
      }
      if (tag.name === 'br' || tag.name === 'hr') {
        out.push('\n');
        return tag.end;
      }
      out.push(' ');
      if (!VOID_ELEMENTS.has(tag.name) && !tag.selfClosing && tag.name !== '') {
        if (hidesContent(parseAttributes(tag.body))) hidden = { name: tag.name, depth: 1 };
      }
      return tag.end;
    },
  );
  return cleanText(decodeEntities(out.join('')));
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
  const { title: rawTitle, meta } = readHead(head);
  const metaContent = (key: string): string | null => meta.get(key.toLowerCase()) ?? null;
  const jsonLd = (key: string): string | null =>
    new RegExp(`"${key}"\\s{0,20}:\\s{0,20}"([^"]{4,40})"`).exec(head)?.[1] ?? null;
  const title = metaContent('og:title') ?? rawTitle;
  const siteName = metaContent('og:site_name') ?? metaContent('application-name') ?? hostname;
  const published =
    metaContent('article:published_time') ??
    metaContent('datePublished') ??
    metaContent('date') ??
    metaContent('dc.date') ??
    jsonLd('datePublished');
  const updated =
    metaContent('article:modified_time') ?? metaContent('dateModified') ?? jsonLd('dateModified');

  return {
    title: capLength(cleanInline(decodeEntities(title)), 300) || hostname,
    siteName: capLength(cleanInline(siteName), 200) || hostname,
    publishedAt: normalizeDate(published, now),
    updatedAt: normalizeDate(updated, now),
    text: htmlToText(html),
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
