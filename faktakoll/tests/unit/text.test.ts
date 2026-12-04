import { describe, expect, it } from 'vitest';
import { LIMITS } from '../../src/core/limits';
import {
  capLength,
  cleanInline,
  cleanText,
  countWords,
  prepareInput,
  truncateWords,
} from '../../src/core/text';

describe('cleanText', () => {
  it('behåller vanlig text, å/ä/ö och radbrytningar', () => {
    expect(cleanText('Hej på dig!\nÅäö ÅÄÖ.')).toBe('Hej på dig!\nÅäö ÅÄÖ.');
  });

  it('tar bort styrtecken men behåller radbrytning och tabb som blanksteg', () => {
    expect(cleanText('a\u0000b\u0007c\u001bd')).toBe('abcd');
    expect(cleanText('a\tb')).toBe('a b');
    expect(cleanText('rad1\r\nrad2\rrad3')).toBe('rad1\nrad2\nrad3');
  });

  it('tar bort osynliga formattecken som kan dölja instruktioner', () => {
    // Bidi-styrning, nollbreddstecken, BOM, mjukt bindestreck och Unicode-taggtecken.
    const hidden = 'a\u202Eb\u200Bc\uFEFFd\u00ADe\u2066f\u{E0041}\u{E0042}g';
    expect(cleanText(hidden)).toBe('abcdefg');
  });

  it('behåller ZWJ och ZWNJ som behövs i vissa skriftsystem och emoji', () => {
    expect(cleanText('👩\u200D🔬')).toBe('👩\u200D🔬');
  });

  it('gör om rad- och styckeavgränsare till radbrytning', () => {
    expect(cleanText('a\u2028b\u2029c')).toBe('a\nb\nc');
  });

  it('reparerar ensamma surrogat i stället för att krascha', () => {
    const cleaned = cleanText('a\uD83Db');
    expect(cleaned.isWellFormed()).toBe(true);
    expect(cleaned.startsWith('a')).toBe(true);
  });

  it('normaliserar till NFC och slår ihop blanksteg', () => {
    expect(cleanText('å')).toBe('å');
    expect(cleanText('  a   b \n\n\n\n c  ')).toBe('a b\n\nc');
    expect(cleanText('a\u00A0\u00A0b')).toBe('a b');
  });

  it('cleanInline ger alltid en rad', () => {
    expect(cleanInline('a\n\nb\tc')).toBe('a b c');
  });
});

describe('capLength och ordräkning', () => {
  it('kapar med ellips och delar aldrig ett surrogatpar', () => {
    expect(capLength('abcdef', 4)).toBe('abc…');
    expect(capLength('abc', 4)).toBe('abc');
    const capped = capLength('ab😀cd', 4);
    expect(capped.isWellFormed()).toBe(true);
    expect(capped.length).toBeLessThanOrEqual(4);
  });

  it('räknar och kapar ord', () => {
    expect(countWords('')).toBe(0);
    expect(countWords('  ett  två\ntre ')).toBe(3);
    expect(truncateWords('ett två tre', 5)).toEqual({ text: 'ett två tre', truncated: false });
    expect(truncateWords('ett två tre fyra', 2)).toEqual({ text: 'ett två …', truncated: true });
  });
});

describe('prepareInput', () => {
  it.each([[''], ['   \n\t  '], ['\u200B\u200B'], ['!!! ... ???'], ['—–-']])(
    'ger null för tom eller innehållslös markering: %j',
    (value) => {
      expect(prepareInput(value)).toBeNull();
    },
  );

  it.each([[null], [undefined], [42], [{}], [['text']], [true]])('ger null för icke-text: %j', (value) => {
    expect(prepareInput(value)).toBeNull();
  });

  it('släpper igenom normal text oförändrad', () => {
    const result = prepareInput('  Kommunen hade 52 300 invånare.  ');
    expect(result).toEqual({
      text: 'Kommunen hade 52 300 invånare.',
      originalLength: 30,
      analyzedLength: 30,
      truncated: false,
    });
  });

  it('accepterar text på andra skriftsystem och enbart siffror', () => {
    expect(prepareInput('人口は五万人です')?.truncated).toBe(false);
    expect(prepareInput('عدد السكان خمسون ألفا')?.text).toContain('السكان');
    expect(prepareInput('52300')?.text).toBe('52300');
  });

  it('kapar extremt lång text till gränsen och säger det', () => {
    const sentence = 'Detta är en mening om Exempelköping. ';
    const long = sentence.repeat(5000); // 185 000 tecken
    const result = prepareInput(long);
    expect(result).not.toBeNull();
    expect(result!.truncated).toBe(true);
    expect(result!.text.length).toBeLessThanOrEqual(LIMITS.maxInputChars);
    expect(result!.analyzedLength).toBe(result!.text.length);
    expect(result!.originalLength).toBeGreaterThan(LIMITS.maxInputChars);
    // Kapningen sker vid en meningsgräns när det finns en i slutet.
    expect(result!.text.endsWith('.')).toBe(true);
  });

  it('kapar även text utan meningsgränser eller blanksteg', () => {
    const result = prepareInput('a'.repeat(50_000));
    expect(result!.text.length).toBeLessThanOrEqual(LIMITS.maxInputChars);
    expect(result!.truncated).toBe(true);
  });

  it('klarar en megabyte text utan att hänga', () => {
    const started = Date.now();
    const result = prepareInput('ord '.repeat(250_000));
    expect(result!.text.length).toBeLessThanOrEqual(LIMITS.maxInputChars);
    expect(Date.now() - started).toBeLessThan(2000);
  });

  it('rensar dolda tecken innan längden bedöms', () => {
    const result = prepareInput('Kom\u200Bmunen\u202E hade 5 invånare.');
    expect(result!.text).toBe('Kommunen hade 5 invånare.');
  });

  it('respekterar en egen maxlängd', () => {
    const result = prepareInput('Ett. Två. Tre. Fyra. Fem.', 12);
    expect(result!.text.length).toBeLessThanOrEqual(12);
    expect(result!.truncated).toBe(true);
  });
});
