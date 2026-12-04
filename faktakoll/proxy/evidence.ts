/**
 * Mekaniska kontroller av om en sida verkligen kan räknas som stöd.
 *
 * Citatkontrollen visar bara att ett utdrag står på sidan. Den säger inget om
 * sidan står för uppgiften eller bara återger vad någon sagt, om siffrorna är
 * desamma eller om texten i själva verket avfärdar påståendet. Funktionerna
 * här fångar de vanligaste fallen. De är avsiktligt försiktiga: vid träff
 * räknas källan som "nyanserar" i stället för "stöder" – aldrig tvärtom.
 * De är språkliga och grova; se LIMITATIONS.md.
 */
import { cleanInline, foldForMatching } from '../src/core/text';

/** Jämförelseform där citattecken och apostrofer hålls isär. */
function normalize(text: string): string {
  return cleanInline(text)
    .toLowerCase()
    .replace(/[“”„«»″]/g, '"')
    .replace(/[‘’‚′]/g, "'")
    .replace(/[‐‑‒–—−]/g, '-');
}

function locate(quote: string, pageText: string): { page: string; start: number; end: number } | null {
  const page = normalize(pageText);
  const needle = normalize(quote).replace(/^["\s…-]+|["\s…]+$/g, '');
  if (needle.length < 20) return null;
  const start = page.indexOf(needle);
  return start === -1 ? null : { page, start, end: start + needle.length };
}

const SPEECH_VERB =
  '(?:sa|säger|sade|hävdar|hävdade|påstår|påstod|menar|menade|anser|ansåg|lovar|lovade|twittrade|said|says|claimed|claims|told|tweeted|argued|argues|alleged|alleges|asserted|asserts|insisted|insists)';
const VERB_BEFORE = new RegExp(`\\b${SPEECH_VERB}\\b[^.!?"]{0,30}?(?:\\batt\\b|\\bthat\\b|:)?[\\s"-]*$`);
const VERB_AFTER = new RegExp(`^["',\\s-]{0,6}${SPEECH_VERB}\\b`);
const ABOUT_SPEECH = new RegExp(`\\b${SPEECH_VERB}\\b|\\b(?:uttalade|uttalat|sagt|stated|statement)\\b`);

/**
 * Sant om utdraget på sidan står som något någon säger – inom citattecken,
 * efter pratminus eller i anslutning till "sa", "hävdar", "claimed" – och
 * påståendet självt inte handlar om vad någon sagt. Att en sida återger ett
 * uttalande visar att det har sagts, inte att det stämmer.
 */
export function isReportedSpeech(quote: string, pageText: string, claim: string): boolean {
  if (ABOUT_SPEECH.test(normalize(claim))) return false;
  const found = locate(quote, pageText);
  if (!found) return false;
  const before = found.page.slice(Math.max(0, found.start - 300), found.start);
  const after = found.page.slice(found.end, found.end + 60);
  // Udda antal citattecken före utdraget: det står inne i ett citat.
  const sentence = before.slice(Math.max(before.lastIndexOf('. '), before.lastIndexOf('? '), 0));
  if (((sentence.match(/"/g) ?? []).length & 1) === 1) return true;
  // Pratminus: meningen börjar med ett tankstreck.
  if (/(?:^|[.!?:]\s)-\s[^.!?]{0,200}$/.test(before)) return true;
  if (VERB_BEFORE.test(before.slice(-70))) return true;
  return VERB_AFTER.test(after);
}

const DISMISSAL =
  /\b(?:myt(?:en|er)?|falskt|felaktig\w*|osant|stämmer inte|inte sant|inte korrekt|saknar stöd|inget stöd|inga belägg|vilseledande|missvisande|false|myth|untrue|not true|incorrect|no evidence|debunk\w*|misleading)\b/;

/**
 * Sant om texten närmast före utdraget, utdraget självt eller resten av samma
 * mening avfärdar det som sägs ("det är en myt att …", "false claim: …",
 * "… stämmer inte") och påståendet självt inte är formulerat så.
 */
export function isDismissedOnPage(quote: string, pageText: string, claim: string): boolean {
  if (DISMISSAL.test(normalize(claim))) return false;
  const found = locate(quote, pageText);
  if (!found) return false;
  // Efter utdraget räknas bara resten av meningen: nästa mening kan handla om något annat.
  const rest = found.page.slice(found.end, found.end + 80);
  const sentenceEnd = rest.search(/[.!?](?:\s|$)/);
  const after = sentenceEnd === -1 ? rest : rest.slice(0, sentenceEnd);
  return DISMISSAL.test(found.page.slice(Math.max(0, found.start - 100), found.end) + after);
}

/** Tal i texten i jämförbar form: "52 300" → "52300", "1,2" → "1.2". Ensiffriga heltal hoppas över. */
export function numbersIn(text: string): Set<string> {
  const numbers = new Set<string>();
  const flat = foldForMatching(text).replace(/\u00A0/g, ' ');
  for (const match of flat.matchAll(/\d{1,3}(?:[ .,]\d{3})+(?![\d])|\d+(?:[.,]\d+)?/g)) {
    const raw = match[0];
    const grouped = /^\d{1,3}(?:[ .,]\d{3})+$/.test(raw);
    const value = grouped ? raw.replace(/[ .,]/g, '') : raw.replace(',', '.');
    if (/^\d$/.test(value)) continue;
    numbers.add(value.replace(/^0+(?=\d)/, ''));
  }
  return numbers;
}

/** Sant om något tal i påståendet inte står någonstans på sidan. */
export function hasNumbersMissingFrom(claim: string, pageText: string): boolean {
  const wanted = numbersIn(claim);
  if (wanted.size === 0) return false;
  const present = numbersIn(pageText);
  for (const number of wanted) if (!present.has(number)) return true;
  return false;
}

/**
 * Sant om sidan innehåller hela den markerade texten ordagrant (minst 120
 * tecken). Då är sidan med stor sannolikhet samma text som granskas, eller en
 * kopia av den, och kan inte bekräfta sig själv.
 */
export function containsSelection(selection: string, pageText: string): boolean {
  const needle = normalize(selection);
  if (needle.length < 120) return false;
  return normalize(pageText).includes(needle.slice(0, 600));
}
