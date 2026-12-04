import { describe, expect, it } from 'vitest';
import { CONFIDENCES, VERDICTS } from '../../src/core/schema';
import { fill, messages } from '../../src/i18n';
import { en } from '../../src/i18n/en';
import { sv } from '../../src/i18n/sv';

function shape(value: unknown, path = ''): string[] {
  if (Array.isArray(value)) return [`${path}[${value.length}]`];
  if (value !== null && typeof value === 'object') {
    return Object.entries(value).flatMap(([key, inner]) => shape(inner, `${path}.${key}`));
  }
  return [path];
}

describe('språkfiler', () => {
  it('svenska är standardspråk', () => {
    expect(messages(undefined)).toBe(sv);
    expect(messages('sv')).toBe(sv);
    expect(messages('en')).toBe(en);
    expect(messages('xx' as never)).toBe(sv);
  });

  it('svenska och engelska har exakt samma nycklar', () => {
    expect(shape(en).sort()).toEqual(shape(sv).sort());
  });

  it('inga tomma texter', () => {
    const empty = (value: unknown): boolean =>
      typeof value === 'string'
        ? value.trim() === ''
        : value !== null && typeof value === 'object'
          ? Object.values(value).some(empty)
          : false;
    expect(empty(sv)).toBe(false);
    expect(empty(en)).toBe(false);
  });

  it('etiketterna är exakt de sju som är tillåtna', () => {
    expect(Object.keys(sv.verdict).sort()).toEqual([...VERDICTS].sort());
    expect(sv.verdict).toEqual({
      BELAGT: 'BELAGT',
      DELVIS_BELAGT: 'DELVIS BELAGT',
      MISSVISANDE_UTAN_SAMMANHANG: 'MISSVISANDE UTAN SAMMANHANG',
      MOTSAGS_AV_KALLOR: 'Motsägs av tillgängliga källor',
      OBESTYRKT: 'OBESTYRKT',
      OTILLRACKLIGT_UNDERLAG: 'OTILLRÄCKLIGT UNDERLAG',
      INTE_KONTROLLERBART: 'INTE ETT KONTROLLERBART SAKPÅSTÅENDE',
    });
  });

  it('ingen etikett påstår "sant", "falskt" eller "lögn"', () => {
    for (const dictionary of [sv, en]) {
      for (const label of Object.values(dictionary.verdict)) {
        expect(label).not.toMatch(/\b(sant|falskt|lögn|true|false|lie|fake)\b/i);
      }
    }
  });

  it('säkerhet anges som Hög, Medel eller Låg – aldrig som procent', () => {
    expect(Object.keys(sv.confidence).sort()).toEqual([...CONFIDENCES].sort());
    expect(sv.confidence).toEqual({ HOG: 'Hög', MEDEL: 'Medel', LAG: 'Låg' });
    expect(en.confidence).toEqual({ HOG: 'High', MEDEL: 'Medium', LAG: 'Low' });
    expect(JSON.stringify([sv.confidence, en.confidence])).not.toMatch(/%|\d/);
  });

  it('kommandot och knapparna heter som i kravställningen', () => {
    expect(sv.menuTitle).toBe('Faktagranska markerad text');
    expect(sv.showMore).toBe('Visa mer');
    expect(sv.copy).toBe('Kopiera faktaruta');
    expect(sv.report).toBe('Rapportera fel');
    expect(sv.originExperimental.toLowerCase()).toContain('experimentell');
  });

  it('förbehållet säger att resultatet är maskinellt framtaget och ska kontrolleras', () => {
    expect(sv.disclaimer).toMatch(/maskinellt/i);
    expect(sv.disclaimer).toMatch(/kontrollera/i);
    expect(en.disclaimer).toMatch(/machine|automatically/i);
    expect(en.disclaimer).toMatch(/verify|check/i);
  });

  it('integritetstexten talar om vad som skickas och vad som inte skickas', () => {
    expect(sv.consentWhat).toContain('{count}');
    expect(sv.consentNot).toMatch(/adress|sida/i);
    expect(sv.idlePrivacy.length).toBeGreaterThan(40);
  });
});

describe('fill', () => {
  it('ersätter kända platshållare och lämnar okända orörda', () => {
    expect(fill('Hej {namn}, du har {n} nya.', { namn: 'Du', n: 3 })).toBe('Hej Du, du har 3 nya.');
    expect(fill('{saknas} {n}', { n: 1 })).toBe('{saknas} 1');
  });

  it('värden sätts in som ren text och tolkas inte om', () => {
    expect(fill('{a}', { a: '{b}', b: 'x' })).toBe('{b}');
    expect(fill('{a}', { a: '$& $1 <b>' })).toBe('$& $1 <b>');
    expect(fill('{constructor} {toString}', {})).toBe('{constructor} {toString}');
  });
});
