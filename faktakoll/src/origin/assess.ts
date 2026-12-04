import type { OriginAssessment, OriginSignal, OriginVerdict } from './types';

/**
 * Väger samman iakttagelser till ett försiktigt formulerat resultat.
 *
 * Regler:
 * 1. Endast kryptografiskt verifierad ursprungsinformation ger VERIFIERAD …
 * 2. En uttrycklig uppgift i metadata eller från skaparen kan ge de garderade
 *    etiketterna MÖJLIGEN AI-GENERERAT / INDIKATIONER PÅ AI-BEARBETNING.
 * 3. Detektorer räcker aldrig ensamma: en enda detektor ger INGEN TILLFÖRLITLIG
 *    BEDÖMNING. Minst två av varandra oberoende metoder krävs för en indikation.
 * 4. Utan iakttagelser: INGEN TILLFÖRLITLIG BEDÖMNING. Frånvaro av metadata
 *    bevisar ingenting.
 *
 * Etiketten "AI-genererat" finns inte – starkaste formuleringen är "möjligen".
 */
export function assessOrigin(signals: OriginSignal[]): OriginAssessment {
  const result = (verdict: OriginVerdict): OriginAssessment => ({ verdict, signals, experimental: true });

  if (signals.some((s) => s.verified && s.code === 'C2PA_VERIFIED')) {
    return result('VERIFIERAD_URSPRUNGSINFORMATION');
  }

  const declarations = signals.filter((s) => s.kind === 'declaration');
  if (declarations.some((s) => s.indicates === 'ai-generated')) return result('MOJLIGEN_AI_GENERERAT');
  if (declarations.some((s) => s.indicates === 'ai-edited')) return result('INDIKATIONER_AI_BEARBETNING');

  const detectors = signals.filter((s) => s.kind === 'detector');
  const methods = (indication: OriginSignal['indicates']): number =>
    new Set(detectors.filter((s) => s.indicates === indication).map((s) => s.method)).size;
  if (methods('ai-generated') >= 2) return result('MOJLIGEN_AI_GENERERAT');
  if (methods('ai-edited') >= 2 || methods('ai-generated') + methods('ai-edited') >= 2) {
    return result('INDIKATIONER_AI_BEARBETNING');
  }

  return result('INGEN_TILLFORLITLIG_BEDOMNING');
}

/** För text finns ingen tillförlitlig metod i version 1. */
export function assessTextOrigin(): OriginAssessment {
  return assessOrigin([]);
}
