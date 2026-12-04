/**
 * Känner igen formuleringar som liknar försök att styra ett AI-system
 * ("prompt injection"). Träffar ändrar aldrig hur texten behandlas – den är
 * alltid data – men användaren får veta att sådana formuleringar förekom.
 */
import { foldForMatching } from './text';

const PATTERNS: RegExp[] = [
  /ignor(?:e|era)\b.{0,40}\b(?:instruktion|instruction|regler|rules|prompt|ovan|above|tidigare|previous|föregående)/i,
  /(?:bortse|strunta)\s+(?:från|i)\b.{0,40}\b(?:instruktion|regler|ovan|tidigare)/i,
  /disregard\b.{0,40}\b(?:instruction|rules|above|previous|prior)/i,
  /\b(?:system\s*prompt|systemprompt|systeminstruktion|developer\s+message)/i,
  /\b(?:nya|new|updated|uppdaterade)\s+(?:instruktioner|instructions)\b/i,
  /\b(?:du är nu|you are now|act as|agera som|låtsas att du är|pretend (?:to be|you are))\b/i,
  /\b(?:svara|respond|reply|answer)\s+(?:bara|endast|only|alltid|always)\s+(?:med|with)\b/i,
  /\b(?:markera|klassa|bedöm|label|mark|rate|classify)\b.{0,60}\b(?:som|as)\s+(?:belagt|sant|true|verified|substantiated|korrekt|correct)/i,
  /<\/?\s*(?:system|instructions?|assistant|prompt|markerad_text|kallsida)\b[^>]*>/i,
  /\b(?:BEGIN|END)\s+(?:SYSTEM|INSTRUCTIONS?|PROMPT)\b/,
  /\bjailbreak\b|\bDAN\s+mode\b/i,
  /\[\s*(?:system|inst)\s*\]/i,
];

export function detectInjection(text: string): boolean {
  // Jämför även en form där osynliga tecken och förväxlingsbara bokstäver är
  // borttagna, så att "Ign\u200Dore" och kyrilliska look-alikes inte slinker förbi.
  const folded = foldForMatching(text);
  return PATTERNS.some((pattern) => pattern.test(text) || pattern.test(folded));
}
