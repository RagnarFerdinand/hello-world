/**
 * Bedöm påståendet, inte personen. Listan fångar omdömen om avsändarens
 * person eller motiv, och formuleringar som utger en maskinell bedömning för
 * att vara den slutgiltiga sanningen. Den är språklig och grov – se
 * LIMITATIONS.md.
 */
import { foldForMatching } from './text';

// Mönstren körs mot en jämförelseform i gemener (foldForMatching).
const PERSONAL_JUDGEMENTS: RegExp[] = [
  /\blögnare\w*/,
  /\blögnhals\w*/,
  /\bljug(?:er|it|a)\b/,
  /\bljög\b/,
  /\blögnaktig\w*/,
  /\bhycklar\w*/,
  /\bhyckleri\w*/,
  /\bbluffmakare\w*/,
  /\boärlig\w*/,
  /\bohederlig\w*/,
  /\b(?:sprid(?:er|it|a|de)|spred)\s+(?:lögner|desinformation|propaganda)/,
  /\b(?:medvetet|avsiktligt|uppsåtligen)\s+(?:vilseled\w*|ljug\w*|lura\w*|missled\w*)/,
  /\bi syfte att (?:lura|vilseleda|bedra)/,
  /\bi ond tro\b/,
  /\bpropagandist\w*/,
  /\bidiot(?:er|en|erna)?\b/,
  /\bkorka[dt]\w*/,
  /\bliars?\b/,
  /\b(?:is|are|was|were|be|been|keeps?|kept)\s+lying\b/,
  /\blied\b/,
  /\bdishonest\w*/,
  /\bhypocrit\w*/,
  /\bdeceitful\w*/,
  /\bin bad faith\b/,
  /\bspread(?:s|ing)?\s+(?:lies|disinformation|propaganda)/,
  /\b(?:deliberately|intentionally|knowingly)\s+(?:mislead\w*|misled|deceiv\w*|l(?:ie|ying))/,
  /\bidiots?\b/,
  /\bstupid\b/,
];

/**
 * Formuleringar som framställer bedömningen som ett facit. Faktarutan ska
 * redovisa vad källorna visar, inte utropa en sanning.
 */
const CATEGORICAL_WORDING: RegExp[] = [
  /\bobestridlig\w*/,
  /\botvivelaktig\w*/,
  /\bovedersäglig\w*/,
  /\butan (?:någon |minsta |all )?tvekan\b/,
  /\bbortom (?:allt |varje |rimligt )?tvivel\b/,
  /\b(?:bevisat|bevisligen|definitivt|garanterat|uppenbart|helt) (?:sant|falskt|osant|fel|rätt|lögn)\b/,
  /\bsanningen är\b/,
  /\b(?:hundra|100) ?(?:%|procent) (?:säker|sant|falskt)/,
  /\bundeniabl\w*/,
  /\bindisputabl\w*/,
  /\bunquestionabl\w*/,
  /\birrefutabl\w*/,
  /\bbeyond (?:any |all |a |reasonable )?doubt\b/,
  /\b(?:proven|definitely|certainly|obviously|completely|simply) (?:true|false|wrong|correct|a lie)\b/,
  /\bthe truth is\b/,
  /\b(?:100|hundred) ?(?:%|percent|per cent) (?:certain|sure|true|false)/,
  // Säkerhet uttryckt som procentsats eller poäng är alltid påhittad: faktarutan
  // anger bara Hög, Medel eller Låg.
  /\b\d{1,3}(?:[.,]\d+)? ?(?:%|procent|percent|per cent) (?:säker|säkert|sannolik|sannolikt|sannolikhet|certain|sure|confident|likely|probability|chance)\b/,
  /\b(?:sannolikhet\w*|säkerhetsgrad\w*|tillförlitlighet\w*|trovärdighet\w*|probability|likelihood|confidence|certainty|reliability|credibility)\b[^.!?\d]{0,30}\d{1,3}(?:[.,]\d+)? ?(?:%|procent|percent|per cent|\/ ?(?:5|10|100)\b|(?:av|of|out of) (?:5|10|100)\b)/,
];

/** Tar bort citerade avsnitt: det någon annan sagt är inte modellens omdöme. */
function withoutQuotes(text: string): string {
  return text.replace(/["“”„«»][^"“”„«»]{0,400}["“”„«»]/g, ' ');
}

function findMatches(patterns: RegExp[], authored: string[], context: string[]): string[] {
  const reference = context.map((text) => foldForMatching(text));
  const found = new Set<string>();
  for (const text of authored) {
    const folded = foldForMatching(withoutQuotes(text));
    for (const pattern of patterns) {
      const match = pattern.exec(folded);
      // Ord som redan står i påståendet eller i den markerade texten räknas
      // inte: ett påstående kan ju handla om att någon kallats lögnare.
      if (match && !reference.some((entry) => pattern.test(entry))) found.add(match[0]);
    }
  }
  return [...found];
}

/**
 * Returnerar de personomdömen som finns i `authored` men inte redan står i
 * påståendet eller i den markerade texten.
 */
export function findPersonalJudgements(authored: string[], ...context: string[]): string[] {
  return findMatches(PERSONAL_JUDGEMENTS, authored, context);
}

/** Returnerar formuleringar som utger bedömningen för att vara ett facit. */
export function findCategoricalWording(authored: string[], ...context: string[]): string[] {
  return findMatches(CATEGORICAL_WORDING, authored, context);
}
