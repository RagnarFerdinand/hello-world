const ABBREVIATIONS = [
  't.ex.',
  'bl.a.',
  'd.v.s.',
  'dvs.',
  'o.s.v.',
  'osv.',
  'm.m.',
  'm.fl.',
  'ca.',
  'kl.',
  'nr.',
  'e.g.',
  'i.e.',
  'etc.',
  'mr.',
  'mrs.',
  'dr.',
  'vs.',
  'approx.',
];
const PLACEHOLDER = '\uE000';

/** Enkel meningsdelning för demoläget. Inte språkvetenskapligt fullständig. */
export function splitSentences(text: string): string[] {
  let protectedText = text;
  for (const abbreviation of ABBREVIATIONS) {
    const escaped = abbreviation.replace(/\./g, '\\.');
    protectedText = protectedText.replace(new RegExp(`(?<![\\p{L}])${escaped}`, 'giu'), (m) =>
      m.replace(/\./g, PLACEHOLDER),
    );
  }
  return protectedText
    .split(/\n+|(?<=[.!?…]["”»)\]]?)\s+(?=["“«([]?[\p{Lu}\d])/u)
    .map((part) => part.replaceAll(PLACEHOLDER, '.').trim())
    .filter((part) => /[\p{L}\p{N}]/u.test(part));
}

/** Gemener, enkla blanksteg, utan avslutande skiljetecken – för mönstermatchning. */
export function normalizeForMatch(sentence: string): string {
  return sentence
    .normalize('NFC')
    .toLowerCase()
    .replace(/[\s\u00A0\u2009\u202F]+/g, ' ')
    .replace(/[.!?…"”»)\]]+$/u, '')
    .trim();
}
