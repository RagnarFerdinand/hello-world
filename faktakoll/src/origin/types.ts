export const ORIGIN_VERDICTS = [
  'VERIFIERAD_URSPRUNGSINFORMATION',
  'INDIKATIONER_AI_BEARBETNING',
  'MOJLIGEN_AI_GENERERAT',
  'INGEN_TILLFORLITLIG_BEDOMNING',
] as const;
export type OriginVerdict = (typeof ORIGIN_VERDICTS)[number];

/** Vad en enskild iakttagelse tyder på. */
export type OriginIndication = 'ai-generated' | 'ai-edited' | 'camera' | 'provenance' | 'none';

/**
 * En iakttagelse från EN metod.
 * - 'declaration': uppgift som skaparen, verktyget eller plattformen själv lämnat (metadata)
 * - 'detector': statistisk eller teknisk gissning – räcker aldrig ensam
 */
export interface OriginSignal {
  /** Meddelandenyckel i språkfilerna (originSignal). */
  code:
    | 'C2PA_PRESENT'
    | 'C2PA_VERIFIED'
    | 'C2PA_INVALID'
    | 'DECLARED_AI_GENERATED'
    | 'DECLARED_AI_EDITED'
    | 'DECLARED_CAMERA'
    | 'GENERATION_PARAMETERS'
    | 'EXIF_PRESENT'
    | 'XMP_PRESENT'
    | 'DETECTOR'
    | 'CREATOR_STATEMENT';
  /** Unik identitet för metoden, t.ex. 'xmp', 'c2pa', 'detector:namn'. */
  method: string;
  kind: 'declaration' | 'detector' | 'info';
  indicates: OriginIndication;
  /** Sant endast om en ProvenanceVerifier har verifierat signaturen kryptografiskt. */
  verified: boolean;
  /** Kort, rensad detalj (t.ex. var uppgiften hittades). Opålitlig data – visas som text. */
  where: string;
}

export interface OriginAssessment {
  verdict: OriginVerdict;
  signals: OriginSignal[];
  /** Funktionen är experimentell och påverkar aldrig faktabedömningen. */
  experimental: true;
}

export interface ProvenanceVerification {
  status: 'verified' | 'invalid' | 'unavailable';
  issuer?: string;
}

/**
 * Kryptografisk verifiering av Content Credentials (C2PA).
 * Version 1 saknar en riktig implementation – se LIMITATIONS.md.
 */
export interface ProvenanceVerifier {
  verify(bytes: Uint8Array): Promise<ProvenanceVerification>;
}
