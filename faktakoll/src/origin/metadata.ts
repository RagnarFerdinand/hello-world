/**
 * Läser inbäddad ursprungsinformation ur JPEG, PNG och WebP – helt lokalt.
 * Tolkningen är defensiv: alla längder kontrolleras mot buffertens storlek
 * och en trasig eller fientlig fil kan inte ge mer än "inget hittades".
 */
import { capLength, cleanInline } from '../core/text';
import { assessOrigin } from './assess';
import type { OriginAssessment, OriginSignal, ProvenanceVerifier } from './types';

export const MAX_IMAGE_BYTES = 25 * 1024 * 1024;
const MAX_SEGMENTS = 5000;

export type ImageFormat = 'jpeg' | 'png' | 'webp';

export function detectFormat(bytes: Uint8Array): ImageFormat | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpeg';
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (bytes.length >= 8 && png.every((b, i) => bytes[i] === b)) return 'png';
  if (bytes.length >= 12 && ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WEBP') return 'webp';
  return null;
}

function ascii(bytes: Uint8Array, start: number, length: number): string {
  let out = '';
  const end = Math.min(bytes.length, start + length);
  for (let i = start; i < end; i += 1) out += String.fromCharCode(bytes[i] ?? 0);
  return out;
}

function utf8(bytes: Uint8Array): string {
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
}

function indexOfAscii(bytes: Uint8Array, needle: string): number {
  const first = needle.charCodeAt(0);
  outer: for (let i = 0; i <= bytes.length - needle.length; i += 1) {
    if (bytes[i] !== first) continue;
    for (let j = 1; j < needle.length; j += 1) {
      if (bytes[i + j] !== needle.charCodeAt(j)) continue outer;
    }
    return i;
  }
  return -1;
}

interface RawFindings {
  c2pa: Uint8Array[];
  xmp: string[];
  exif: Uint8Array[];
  textKeys: string[];
}

function readJpeg(bytes: Uint8Array, found: RawFindings): void {
  let offset = 2;
  for (let n = 0; n < MAX_SEGMENTS && offset + 4 <= bytes.length; n += 1) {
    if (bytes[offset] !== 0xff) break;
    const marker = bytes[offset + 1] ?? 0;
    if (marker === 0xda || marker === 0xd9) break; // bilddata börjar / slut
    const length = ((bytes[offset + 2] ?? 0) << 8) | (bytes[offset + 3] ?? 0);
    if (length < 2 || offset + 2 + length > bytes.length) break;
    const payload = bytes.subarray(offset + 4, offset + 2 + length);
    if (marker === 0xe1) {
      if (ascii(payload, 0, 6) === 'Exif\0\0') found.exif.push(payload.subarray(6));
      else if (ascii(payload, 0, 29) === 'http://ns.adobe.com/xap/1.0/\0')
        found.xmp.push(utf8(payload.subarray(29)));
    } else if (marker === 0xeb && ascii(payload, 0, 2) === 'JP') {
      // APP11 med JUMBF – C2PA om lådan är märkt c2pa.
      if (indexOfAscii(payload, 'c2pa') !== -1 || indexOfAscii(payload, 'jumb') !== -1)
        found.c2pa.push(payload);
    }
    offset += 2 + length;
  }
}

function readPng(bytes: Uint8Array, found: RawFindings): void {
  let offset = 8;
  for (let n = 0; n < MAX_SEGMENTS && offset + 12 <= bytes.length; n += 1) {
    const length =
      ((bytes[offset] ?? 0) * 0x1000000 +
        ((bytes[offset + 1] ?? 0) << 16) +
        ((bytes[offset + 2] ?? 0) << 8) +
        (bytes[offset + 3] ?? 0)) >>>
      0;
    const type = ascii(bytes, offset + 4, 4);
    const start = offset + 8;
    if (length > bytes.length || start + length + 4 > bytes.length) break;
    const payload = bytes.subarray(start, start + length);
    if (type === 'caBX') found.c2pa.push(payload);
    else if (type === 'eXIf') found.exif.push(payload);
    else if (type === 'tEXt' || type === 'iTXt' || type === 'zTXt') {
      const zero = payload.indexOf(0);
      const key = ascii(payload, 0, zero === -1 ? Math.min(payload.length, 79) : Math.min(zero, 79));
      if (key === 'XML:com.adobe.xmp')
        found.xmp.push(utf8(payload.subarray(Math.min(payload.length, key.length + 5))));
      else found.textKeys.push(key);
    } else if (type === 'IEND') break;
    offset = start + length + 4;
  }
}

function readWebp(bytes: Uint8Array, found: RawFindings): void {
  let offset = 12;
  for (let n = 0; n < MAX_SEGMENTS && offset + 8 <= bytes.length; n += 1) {
    const type = ascii(bytes, offset, 4);
    const length =
      ((bytes[offset + 4] ?? 0) |
        ((bytes[offset + 5] ?? 0) << 8) |
        ((bytes[offset + 6] ?? 0) << 16) |
        ((bytes[offset + 7] ?? 0) << 24)) >>>
      0;
    const start = offset + 8;
    if (start + length > bytes.length) break;
    const payload = bytes.subarray(start, start + length);
    if (type === 'EXIF') found.exif.push(payload);
    else if (type === 'XMP ') found.xmp.push(utf8(payload));
    else if (type === 'C2PA') found.c2pa.push(payload);
    offset = start + length + (length % 2);
  }
}

/** Läser Make, Model och Software ur EXIF (TIFF IFD0). */
function readExifTags(tiff: Uint8Array): { make: string; model: string; software: string } {
  const out = { make: '', model: '', software: '' };
  if (tiff.length < 8) return out;
  const little = ascii(tiff, 0, 2) === 'II';
  if (!little && ascii(tiff, 0, 2) !== 'MM') return out;
  const u16 = (o: number): number =>
    little ? (tiff[o] ?? 0) | ((tiff[o + 1] ?? 0) << 8) : ((tiff[o] ?? 0) << 8) | (tiff[o + 1] ?? 0);
  const u32 = (o: number): number =>
    (little
      ? (tiff[o] ?? 0) | ((tiff[o + 1] ?? 0) << 8) | ((tiff[o + 2] ?? 0) << 16) | ((tiff[o + 3] ?? 0) << 24)
      : ((tiff[o] ?? 0) << 24) |
        ((tiff[o + 1] ?? 0) << 16) |
        ((tiff[o + 2] ?? 0) << 8) |
        (tiff[o + 3] ?? 0)) >>> 0;
  const ifd = u32(4);
  if (ifd + 2 > tiff.length) return out;
  const count = Math.min(u16(ifd), 200);
  for (let i = 0; i < count; i += 1) {
    const entry = ifd + 2 + i * 12;
    if (entry + 12 > tiff.length) break;
    const tag = u16(entry);
    const type = u16(entry + 2);
    const size = u32(entry + 4);
    if (type !== 2 || size === 0 || size > 200) continue;
    const valueOffset = size <= 4 ? entry + 8 : u32(entry + 8);
    if (valueOffset + size > tiff.length) continue;
    const value = capLength(cleanInline(ascii(tiff, valueOffset, size).replace(/\0+$/, '')), 60);
    if (tag === 0x010f) out.make = value;
    else if (tag === 0x0110) out.model = value;
    else if (tag === 0x0131) out.software = value;
  }
  return out;
}

const AI_GENERATED_TYPES = ['trainedAlgorithmicMedia'];
const AI_EDITED_TYPES = ['compositeWithTrainedAlgorithmicMedia'];
const CAMERA_TYPES = ['digitalCapture'];
const GENERATION_KEYS = ['parameters', 'prompt', 'workflow', 'sd-metadata', 'invokeai_metadata'];

function sourceTypeSignals(text: string, method: string, where: string): OriginSignal[] {
  const signals: OriginSignal[] = [];
  const has = (names: string[]): boolean =>
    names.some((name) => new RegExp(`digitalsourcetype/${name}\\b`, 'i').test(text));
  // Kontrollera "composite…" först: namnet innehåller "trainedAlgorithmicMedia".
  if (has(AI_EDITED_TYPES)) {
    signals.push({
      code: 'DECLARED_AI_EDITED',
      method,
      kind: 'declaration',
      indicates: 'ai-edited',
      verified: false,
      where,
    });
  } else if (has(AI_GENERATED_TYPES)) {
    signals.push({
      code: 'DECLARED_AI_GENERATED',
      method,
      kind: 'declaration',
      indicates: 'ai-generated',
      verified: false,
      where,
    });
  } else if (has(CAMERA_TYPES)) {
    signals.push({
      code: 'DECLARED_CAMERA',
      method,
      kind: 'info',
      indicates: 'camera',
      verified: false,
      where,
    });
  }
  return signals;
}

/** Samlar iakttagelser ur filens metadata. Ingen nätverksåtkomst. */
export function extractSignals(bytes: Uint8Array): {
  format: ImageFormat | null;
  signals: OriginSignal[];
  hasC2pa: boolean;
} {
  const format = detectFormat(bytes);
  const found: RawFindings = { c2pa: [], xmp: [], exif: [], textKeys: [] };
  if (format === 'jpeg') readJpeg(bytes, found);
  else if (format === 'png') readPng(bytes, found);
  else if (format === 'webp') readWebp(bytes, found);

  const signals: OriginSignal[] = [];

  for (const manifest of found.c2pa.slice(0, 1)) {
    signals.push({
      code: 'C2PA_PRESENT',
      method: 'c2pa',
      kind: 'info',
      indicates: 'provenance',
      verified: false,
      where: 'C2PA',
    });
    // Manifestets textsträngar ligger okomprimerade; leta efter deklarerad källtyp.
    signals.push(...sourceTypeSignals(utf8(manifest.subarray(0, 2_000_000)), 'c2pa', 'C2PA'));
  }
  for (const xmp of found.xmp.slice(0, 2)) {
    const declared = sourceTypeSignals(xmp, 'xmp', 'XMP/IPTC');
    if (declared.length > 0) signals.push(...declared);
    else if (!signals.some((s) => s.code === 'XMP_PRESENT')) {
      signals.push({
        code: 'XMP_PRESENT',
        method: 'xmp',
        kind: 'info',
        indicates: 'none',
        verified: false,
        where: 'XMP',
      });
    }
  }
  for (const exif of found.exif.slice(0, 1)) {
    const tags = readExifTags(exif);
    const parts = [tags.make, tags.model, tags.software].filter((part) => part !== '');
    signals.push({
      code: 'EXIF_PRESENT',
      method: 'exif',
      kind: 'info',
      indicates: tags.make !== '' || tags.model !== '' ? 'camera' : 'none',
      verified: false,
      where: parts.length > 0 ? parts.join(', ') : 'EXIF',
    });
  }
  const generationKey = found.textKeys.find((key) => GENERATION_KEYS.includes(key.toLowerCase()));
  if (generationKey) {
    signals.push({
      code: 'GENERATION_PARAMETERS',
      method: 'png-text',
      kind: 'declaration',
      indicates: 'ai-generated',
      verified: false,
      where: capLength(cleanInline(generationKey), 40),
    });
  }
  return { format, signals, hasC2pa: found.c2pa.length > 0 };
}

/** Standardverifierare i version 1: kan inte verifiera något, och säger det. */
export const unavailableVerifier: ProvenanceVerifier = {
  verify: () => Promise.resolve({ status: 'unavailable' }),
};

export async function assessImage(
  bytes: Uint8Array,
  verifier: ProvenanceVerifier = unavailableVerifier,
): Promise<{ format: ImageFormat | null; assessment: OriginAssessment }> {
  const { format, signals, hasC2pa } = extractSignals(bytes);
  if (hasC2pa) {
    // En verifierare som kraschar räknas som att ingen verifiering kunde göras.
    const verification = await verifier
      .verify(bytes)
      .catch((): Awaited<ReturnType<ProvenanceVerifier['verify']>> => ({ status: 'unavailable' }));
    const index = signals.findIndex((s) => s.code === 'C2PA_PRESENT');
    if (verification.status === 'verified' && index !== -1) {
      signals[index] = {
        code: 'C2PA_VERIFIED',
        method: 'c2pa',
        kind: 'info',
        indicates: 'provenance',
        verified: true,
        where: capLength(cleanInline(verification.issuer ?? ''), 80),
      };
    } else if (verification.status === 'invalid' && index !== -1) {
      signals[index] = {
        code: 'C2PA_INVALID',
        method: 'c2pa',
        kind: 'info',
        indicates: 'none',
        verified: false,
        where: 'C2PA',
      };
    }
  }
  return { format, assessment: assessOrigin(signals) };
}
