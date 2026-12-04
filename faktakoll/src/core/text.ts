import { LIMITS } from './limits';

/**
 * Rensar opålitlig text för säker hantering och visning:
 * - NFC-normalisering och reparation av trasiga surrogatpar
 * - tar bort styrtecken (utom radbrytning och tabb)
 * - tar bort osynliga tecken (bidi-styrning, taggtecken, BOM, variantväljare,
 *   utfyllnadstecken m.m.) som kan användas för att dölja instruktioner eller
 *   förvränga visningen
 * - begränsar staplade kombinerande tecken ("zalgo")
 *
 * ZWNJ och ZWJ behålls eftersom de behövs i vissa skriftsystem; de tas i
 * stället bort i jämförelseformen (foldForMatching) som mönsterkontrollerna
 * använder.
 */
export function cleanText(input: string): string {
  let text = typeof input.toWellFormed === 'function' ? input.toWellFormed() : input;
  text = text.normalize('NFC').replace(/\r\n?/g, '\n');
  // Styrtecken (kategori Cc) utom \n och \t.
  text = text.replace(/[^\P{Cc}\n\t]/gu, '');
  // Formattecken (kategori Cf) utom ZWNJ/ZWJ.
  text = text.replace(/[^\P{Cf}\u200C\u200D]/gu, '');
  // Övriga tecken som normalt inte syns (variantväljare, hangul-utfyllnad m.m.)
  // samt blindskriftens tomma cell, som ser ut som ett blanksteg.
  text = text.replace(/[^\P{Default_Ignorable_Code_Point}\u200C\u200D]/gu, '').replace(/\u2800/g, ' ');
  // Högst tre kombinerande tecken i följd.
  text = text.replace(/(\p{M}{3})\p{M}+/gu, '$1');
  // Rad- och styckeavgränsare som kan bryta visning.
  text = text.replace(/[\u2028\u2029]/g, '\n');
  text = text.replace(/[ \t\u00A0]+/g, ' ');
  text = text.replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n');
  return text.trim();
}

/** Vanliga kyrilliska och grekiska bokstäver som ser ut som latinska. */
const CONFUSABLES: Record<string, string> = {
  а: 'a',
  е: 'e',
  о: 'o',
  р: 'p',
  с: 'c',
  х: 'x',
  у: 'y',
  і: 'i',
  ј: 'j',
  ѕ: 's',
  һ: 'h',
  ԁ: 'd',
  ԛ: 'q',
  ԝ: 'w',
  к: 'k',
  м: 'm',
  т: 't',
  в: 'b',
  н: 'h',
  ο: 'o',
  α: 'a',
  ε: 'e',
  ι: 'i',
  κ: 'k',
  ν: 'v',
  ρ: 'p',
  τ: 't',
  υ: 'u',
  χ: 'x',
};

/**
 * Jämförelseform för mönsterkontroller (styrförsök, personomdömen): gemener,
 * kompatibilitetsnormalisering, inga osynliga tecken eller lösa kombinerande
 * tecken, och förväxlingsbara bokstäver översatta till latinska. Används
 * aldrig för visning.
 */
export function foldForMatching(input: string): string {
  return cleanText(input)
    .normalize('NFKC')
    .replace(/[\u200C\u200D]/g, '')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/[\u0370-\u03ff\u0400-\u052f]/g, (char) => CONFUSABLES[char] ?? char);
}

/** Som cleanText men alltid på en rad. */
export function cleanInline(input: string): string {
  return cleanText(input).replace(/\s+/g, ' ').trim();
}

export function capLength(text: string, max: number): string {
  if (text.length <= max) return text;
  let cut = text.slice(0, Math.max(0, max - 1));
  // Dela inte ett surrogatpar.
  const last = cut.charCodeAt(cut.length - 1);
  if (last >= 0xd800 && last <= 0xdbff) cut = cut.slice(0, -1);
  return `${cut.trimEnd()}…`;
}

export function countWords(text: string): number {
  const trimmed = text.trim();
  return trimmed === '' ? 0 : trimmed.split(/\s+/).length;
}

export function truncateWords(text: string, maxWords: number): { text: string; truncated: boolean } {
  const words = text.trim().split(/\s+/);
  if (words.length <= maxWords) return { text: text.trim(), truncated: false };
  return { text: `${words.slice(0, maxWords).join(' ')} …`, truncated: true };
}

export interface PreparedInput {
  text: string;
  originalLength: number;
  analyzedLength: number;
  truncated: boolean;
}

/**
 * Förbereder markerad text. Returnerar null om det inte finns något att granska.
 * För lång text kapas vid närmaste meningsslut och markeras som kapad –
 * den skickas aldrig vidare i sin helhet.
 */
export function prepareInput(raw: unknown, maxChars: number = LIMITS.maxInputChars): PreparedInput | null {
  if (typeof raw !== 'string') return null;
  const cleaned = cleanText(raw);
  if (cleaned === '' || !/[\p{L}\p{N}]/u.test(cleaned)) return null;
  if (cleaned.length <= maxChars) {
    return {
      text: cleaned,
      originalLength: cleaned.length,
      analyzedLength: cleaned.length,
      truncated: false,
    };
  }
  let cut = cleaned.slice(0, maxChars);
  const last = cut.charCodeAt(cut.length - 1);
  if (last >= 0xd800 && last <= 0xdbff) cut = cut.slice(0, -1);
  // Försök kapa vid ett meningsslut i den sista femtedelen.
  const windowStart = Math.floor(maxChars * 0.8);
  let boundary = -1;
  const sentenceEnd = /[.!?…]["”»)\]]?(?=\s)/g;
  sentenceEnd.lastIndex = windowStart;
  let match: RegExpExecArray | null;
  while ((match = sentenceEnd.exec(cut)) !== null) {
    boundary = match.index + match[0].length;
  }
  if (boundary > 0) cut = cut.slice(0, boundary);
  cut = cut.trimEnd();
  return {
    text: cut,
    originalLength: cleaned.length,
    analyzedLength: cut.length,
    truncated: true,
  };
}
