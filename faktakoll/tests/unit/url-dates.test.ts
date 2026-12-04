import { describe, expect, it } from 'vitest';
import { formatDate, formatDateTime, isIsoDateOnly, parseIso } from '../../src/core/dates';
import { parseHttpUrl, parseLoopbackOrigin, registrableDomain } from '../../src/core/url';

describe('parseHttpUrl', () => {
  it('godkänner http och https och normaliserar', () => {
    expect(parseHttpUrl('https://Example.ORG/a b')).toBeNull(); // blanksteg avvisas
    expect(parseHttpUrl('https://Example.ORG/sida?x=1#y')).toEqual({
      href: 'https://example.org/sida?x=1#y',
      hostname: 'example.org',
    });
    expect(parseHttpUrl('http://example.org')?.href).toBe('http://example.org/');
  });

  it.each([
    'javascript:alert(1)',
    'JaVaScRiPt:alert(1)',
    ' javascript:alert(1)',
    'java\tscript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'vbscript:msgbox(1)',
    'file:///etc/passwd',
    'blob:https://example.org/uuid',
    'chrome://settings',
    'chrome-extension://abcdefghijklmnopabcdefghijklmnop/panel.html',
    'about:blank',
    'ftp://example.org/fil',
    'ws://example.org',
    '//example.org/utan-schema',
    '/relativ/sokvag',
    'example.org',
    '',
    '   ',
    'https://',
    'http://exa mple.org',
    'https://example.org/\nrad',
    'https://example.org/\u0000',
  ])('avvisar %j', (value) => {
    expect(parseHttpUrl(value)).toBeNull();
  });

  it('följer URL-standarden för extra snedstreck (samma tolkning som webbläsaren gör)', () => {
    // WHATWG-tolken läser "https:///sokvag" som värden "sokvag". Länken och det
    // värdnamn som visas bredvid den pekar därmed på samma ställe.
    expect(parseHttpUrl('https:///sokvag')).toEqual({ href: 'https://sokvag/', hostname: 'sokvag' });
  });

  it('avvisar inbäddade inloggningsuppgifter (vilseledande adresser)', () => {
    expect(parseHttpUrl('https://user:pass@example.org/')).toBeNull();
    expect(parseHttpUrl('https://trovardig-myndighet.se@evil.example/')).toBeNull();
  });

  it('avvisar annat än text och för långa adresser', () => {
    expect(parseHttpUrl(null)).toBeNull();
    expect(parseHttpUrl(123)).toBeNull();
    expect(parseHttpUrl({ href: 'https://example.org' })).toBeNull();
    expect(parseHttpUrl(`https://example.org/${'a'.repeat(3000)}`)).toBeNull();
  });

  it('visar internationella domännamn i punycode så att förväxling syns', () => {
    expect(parseHttpUrl('https://exämple.org/')?.hostname).toBe('xn--exmple-cua.org');
    // Kyrilliskt "а" i stället för latinskt.
    expect(parseHttpUrl('https://exаmple.org/')?.hostname.startsWith('xn--')).toBe(true);
  });
});

describe('parseLoopbackOrigin', () => {
  it.each([
    ['http://127.0.0.1:8787', 'http://127.0.0.1:8787'],
    ['http://localhost:8787', 'http://localhost:8787'],
    ['http://127.0.0.1:8787/', 'http://127.0.0.1:8787'],
    ['http://LOCALHOST:9000', 'http://localhost:9000'],
  ])('godkänner %s', (input, expected) => {
    expect(parseLoopbackOrigin(input)).toBe(expected);
  });

  it.each([
    'https://127.0.0.1:8787',
    'http://127.0.0.1:8787/v1',
    'http://127.0.0.1:8787/?x=1',
    'http://127.0.0.1:8787/#x',
    'http://127.0.0.2:8787',
    'http://192.168.1.10:8787',
    'http://0.0.0.0:8787',
    'http://[::1]:8787',
    'http://localhost.evil.example:8787',
    'http://127.0.0.1.evil.example:8787',
    'http://evil.example',
    'https://api.example.com',
    'http://user@127.0.0.1:8787',
    'javascript:alert(1)',
    '',
  ])('avvisar %j', (value) => {
    expect(parseLoopbackOrigin(value)).toBeNull();
  });
});

describe('registrableDomain', () => {
  it.each([
    ['www.scb.se', 'scb.se'],
    ['scb.se', 'scb.se'],
    ['a.b.c.example.org', 'example.org'],
    ['news.bbc.co.uk', 'bbc.co.uk'],
    ['www.gov.uk', 'www.gov.uk'],
    ['EXAMPLE.org.', 'example.org'],
    ['localhost', 'localhost'],
  ])('%s → %s', (hostname, expected) => {
    expect(registrableDomain(hostname)).toBe(expected);
  });
});

describe('datum', () => {
  it('tolkar strikt ISO 8601', () => {
    expect(parseIso('2024-02-29')?.toISOString()).toBe('2024-02-29T00:00:00.000Z');
    expect(parseIso('2026-12-04T10:00:00.000Z')?.getTime()).toBe(Date.UTC(2026, 11, 4, 10));
    expect(parseIso('2026-12-04T10:00+01:00')?.getTime()).toBe(Date.UTC(2026, 11, 4, 9));
  });

  it.each([
    '2023-02-29',
    '2024-13-01',
    '2024-00-10',
    '2024-1-1',
    '24-01-01',
    '2024/01/01',
    '1 januari 2024',
    'igår',
    '',
    '2024-01-01T10:00:00',
    '2024-01-01 10:00:00Z',
    '2024-01-01T25:00:00Z',
    `2024-01-01T10:00:00Z${' '.repeat(60)}`,
  ])('avvisar %j', (value) => {
    expect(parseIso(value)).toBeNull();
  });

  it('avvisar annat än text', () => {
    expect(parseIso(20240101)).toBeNull();
    expect(parseIso(null)).toBeNull();
    expect(parseIso(new Date())).toBeNull();
  });

  it('formaterar datum utan att hitta på klockslag', () => {
    expect(isIsoDateOnly('2024-02-01')).toBe(true);
    expect(isIsoDateOnly('2024-02-01T00:00:00Z')).toBe(false);
    expect(formatDate('2024-02-01')).toBe('2024-02-01');
    expect(formatDate('skräp')).toBe('');
    expect(formatDateTime('skräp')).toBe('');
    // Tidszonen skrivs ut så att klockslaget inte kan misstolkas (testerna körs i UTC).
    expect(formatDateTime(new Date(2026, 11, 4, 9, 5))).toBe('2026-12-04 09:05 (UTC)');
  });

  it('avvisar omöjliga datum och klockslag i stället för att tolka om dem', () => {
    expect(parseIso('2024-02-29T10:00:00Z')).not.toBeNull();
    for (const bad of [
      '2024-02-30T10:00:00Z',
      '2023-02-29T10:00:00Z',
      '2024-13-01T10:00:00Z',
      '2024-04-31T00:00:00+02:00',
      '2024-03-01T24:00:00Z',
      '2024-03-01T12:60:00Z',
      '2024-03-01T12:00:60Z',
      '2024-03-01T12:00:00+15:00',
    ]) {
      expect(parseIso(bad), bad).toBeNull();
    }
  });
});
