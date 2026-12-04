import { detectInjection } from '../../core/injection';
import type { StatementKind } from '../../core/types';

export type MockClass = StatementKind | 'INSTRUKTION';

const OPINION =
  /\b(?:jag|vi) (?:tycker|anser|tror|känner|menar)\b|\benligt min (?:mening|uppfattning)\b|\bi mitt tycke\b|\b(?:i|we) (?:think|believe|feel|reckon)\b|\bin my (?:opinion|view)\b|\bimo\b/;
const PREDICTION =
  /\bkommer (?:att|aldrig|snart|inte att)\b|\binom (?:\d+|några|ett par) år\b|\bår 20[3-9]\d\b|\bförväntas\b|\bwill (?:be|have|never|soon|not)\b|\b(?:is|are) going to\b|\bby 20[3-9]\d\b|\bis expected to\b/;
const VALUE =
  /\b(?:bäst\w*|sämst\w*|vackrast\w*|fulast\w*|orättvis\w*|skandal\w*|oacceptab\w*|fantastisk\w*|hemsk\w*|underbar\w*|borde|bör|skamlig\w*|katastrofal\w*)\b|\b(?:best|worst|most beautiful|unfair|disgrace\w*|unacceptable|terrible|wonderful|awful|should|ought to|shameful)\b/;
const FACTUAL_SIGNAL =
  /\d|\b(?:är|var|har|hade|blev|ökade|minskade|sjönk|steg|röstade|byggde|beslutade|ligger|finns|uppgick|is|are|was|were|has|had|rose|fell|increased|decreased|voted|built|decided)\b/;

/** Grov språklig klassning för demoläget. En riktig provider gör detta med en språkmodell. */
export function classifySentence(normalized: string, original: string): MockClass {
  if (detectInjection(original)) return 'INSTRUKTION';
  if (/\?\s*["”»)]?$/.test(original.trim())) return 'RETORIK';
  if (OPINION.test(normalized)) return 'ASIKT';
  if (PREDICTION.test(normalized)) return 'FORUTSAGELSE';
  if (VALUE.test(normalized)) return 'VARDERING';
  const words = normalized.split(' ').length;
  if (words >= 4 && FACTUAL_SIGNAL.test(normalized)) return 'SAKPASTAENDE';
  return 'RETORIK';
}
