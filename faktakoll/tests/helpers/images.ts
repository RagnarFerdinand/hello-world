/**
 * SYNTETISKA bildfiler för test av ursprungsfunktionen. Filerna innehåller
 * giltiga behållarstrukturer (JPEG-segment, PNG-chunkar, RIFF) men ingen
 * riktig bild – funktionen läser bara metadata.
 */
import zlib from 'node:zlib';

const enc = (text: string): Uint8Array => new TextEncoder().encode(text);
const latin = (text: string): Uint8Array => Uint8Array.from(text, (c) => c.charCodeAt(0));

export function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

const IPTC = 'http://cv.iptc.org/newscodes/digitalsourcetype/';

export function xmp(digitalSourceType?: string): string {
  const attribute = digitalSourceType ? ` Iptc4xmpExt:DigitalSourceType="${IPTC}${digitalSourceType}"` : '';
  return `<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" xmlns:Iptc4xmpExt="http://iptc.org/std/Iptc4xmpExt/2008-02-29/"${attribute}/></rdf:RDF></x:xmpmeta><?xpacket end="w"?>`;
}

/** Minimal TIFF med Make och Model i IFD0 (little endian). */
export function exifTiff(make: string, model: string): Uint8Array {
  const entries: Array<[number, string]> = [
    [0x010f, `${make}\0`],
    [0x0110, `${model}\0`],
  ];
  const header = 8;
  const ifdSize = 2 + entries.length * 12 + 4;
  let dataOffset = header + ifdSize;
  const out = new Uint8Array(dataOffset + entries.reduce((sum, [, value]) => sum + value.length, 0));
  const view = new DataView(out.buffer);
  out.set(latin('II'), 0);
  view.setUint16(2, 42, true);
  view.setUint32(4, header, true);
  view.setUint16(header, entries.length, true);
  entries.forEach(([tag, value], index) => {
    const entry = header + 2 + index * 12;
    view.setUint16(entry, tag, true);
    view.setUint16(entry + 2, 2, true); // ASCII
    view.setUint32(entry + 4, value.length, true);
    if (value.length <= 4) out.set(latin(value), entry + 8);
    else {
      view.setUint32(entry + 8, dataOffset, true);
      out.set(latin(value), dataOffset);
      dataOffset += value.length;
    }
  });
  return out;
}

/** JUMBF-låda märkt som C2PA-manifest (innehållet är inte ett giltigt, signerat manifest). */
export function c2paBox(extraText = ''): Uint8Array {
  return concat(
    new Uint8Array([0, 0, 0, 40]),
    latin('jumb'),
    new Uint8Array([0, 0, 0, 20]),
    latin('jumdc2pa'),
    enc(extraText),
  );
}

function jpegSegment(marker: number, payload: Uint8Array): Uint8Array {
  const length = payload.length + 2;
  return concat(new Uint8Array([0xff, marker, (length >> 8) & 0xff, length & 0xff]), payload);
}

export interface JpegOptions {
  xmp?: string;
  exif?: Uint8Array;
  c2pa?: Uint8Array;
}

export function jpeg(options: JpegOptions = {}): Uint8Array {
  const parts: Uint8Array[] = [
    new Uint8Array([0xff, 0xd8]),
    jpegSegment(0xe0, concat(latin('JFIF\0'), new Uint8Array([1, 1, 0, 0, 1, 0, 1, 0, 0]))),
  ];
  if (options.exif) parts.push(jpegSegment(0xe1, concat(latin('Exif\0\0'), options.exif)));
  if (options.xmp !== undefined)
    parts.push(jpegSegment(0xe1, concat(latin('http://ns.adobe.com/xap/1.0/\0'), enc(options.xmp))));
  if (options.c2pa)
    parts.push(jpegSegment(0xeb, concat(latin('JP'), new Uint8Array([0, 0, 0, 0, 0, 1]), options.c2pa)));
  parts.push(new Uint8Array([0xff, 0xda, 0, 2, 1, 2, 3, 4, 0xff, 0xd9]));
  return concat(...parts);
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  out.set(latin(type), 4);
  out.set(data, 8);
  view.setUint32(8 + data.length, zlib.crc32(out.subarray(4, 8 + data.length)));
  return out;
}

export interface PngOptions {
  text?: Record<string, string>;
  xmp?: string;
  c2pa?: Uint8Array;
  exif?: Uint8Array;
}

export function png(options: PngOptions = {}): Uint8Array {
  const parts: Uint8Array[] = [
    new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', new Uint8Array([0, 0, 0, 1, 0, 0, 0, 1, 8, 0, 0, 0, 0])),
  ];
  for (const [key, value] of Object.entries(options.text ?? {})) {
    parts.push(pngChunk('tEXt', concat(latin(key), new Uint8Array([0]), enc(value))));
  }
  if (options.xmp !== undefined) {
    parts.push(
      pngChunk('iTXt', concat(latin('XML:com.adobe.xmp'), new Uint8Array([0, 0, 0, 0, 0]), enc(options.xmp))),
    );
  }
  if (options.exif) parts.push(pngChunk('eXIf', options.exif));
  if (options.c2pa) parts.push(pngChunk('caBX', options.c2pa));
  parts.push(
    pngChunk('IDAT', new Uint8Array([0x78, 0x9c, 0x62, 0, 0, 0, 2, 0, 1])),
    pngChunk('IEND', new Uint8Array()),
  );
  return concat(...parts);
}

export function webp(chunks: Array<[string, Uint8Array]> = []): Uint8Array {
  const body: Uint8Array[] = [latin('WEBP'), latin('VP8 '), new Uint8Array([4, 0, 0, 0, 1, 2, 3, 4])];
  for (const [type, data] of chunks) {
    const size = new Uint8Array(4);
    new DataView(size.buffer).setUint32(0, data.length, true);
    body.push(latin(type), size, data, data.length % 2 === 1 ? new Uint8Array([0]) : new Uint8Array());
  }
  const payload = concat(...body);
  const size = new Uint8Array(4);
  new DataView(size.buffer).setUint32(0, payload.length, true);
  return concat(latin('RIFF'), size, payload);
}

export const encodeText = enc;
