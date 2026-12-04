/**
 * Bedöm påståendet, inte personen. Listan fångar omdömen om avsändarens
 * person eller motiv. Den är språklig och grov – se LIMITATIONS.md.
 */
const PERSONAL_JUDGEMENTS: RegExp[] = [
  /\blögnare\b/i,
  /\bljuger\b/i,
  /\bljög\b/i,
  /\blögnaktig\w*/i,
  /\bbedragare\b/i,
  /\bbluffmakare\b/i,
  /\boärlig\w*/i,
  /\bohederlig\w*/i,
  /\b(?:medvetet|avsiktligt|uppsåtligen)\s+(?:vilseled\w*|ljug\w*|lura\w*|missled\w*)/i,
  /\bi syfte att (?:lura|vilseleda|bedra)/i,
  /\bpropagandist\w*/i,
  /\bidiot\w*/i,
  /\bkorkad\w*/i,
  /\bliars?\b/i,
  /\blying\b/i,
  /\blied\b/i,
  /\bdishonest\w*/i,
  /\bfraudsters?\b/i,
  /\b(?:deliberately|intentionally|knowingly)\s+(?:mislead\w*|misled|deceiv\w*|l(?:ie|ying))/i,
  /\bstupid\b/i,
];

/**
 * Returnerar de personomdömen som finns i `authored` men inte redan står i
 * själva påståendet (ett påstående kan ju handla om att någon kallats lögnare).
 */
export function findPersonalJudgements(authored: string[], claimText: string): string[] {
  const found = new Set<string>();
  for (const text of authored) {
    for (const pattern of PERSONAL_JUDGEMENTS) {
      const match = pattern.exec(text);
      if (match && !pattern.test(claimText)) found.add(match[0].toLowerCase());
    }
  }
  return [...found];
}
