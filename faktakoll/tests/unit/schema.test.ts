import { describe, expect, it } from 'vitest';
import {
  FactCheckRequestSchema,
  HealthSchema,
  PendingRequestSchema,
  ProviderResponseSchema,
  ProxyErrorSchema,
  SettingsSchema,
  validate,
} from '../../src/core/schema';
import { claim, response, source } from '../helpers/builders';

describe('ProviderResponseSchema', () => {
  it('godkänner ett korrekt svar', () => {
    expect(validate(ProviderResponseSchema, response([claim()]))).not.toBeNull();
  });

  it('tar bort okända fält i stället för att lita på dem', () => {
    const data = { ...response([claim()]), extra: '<script>', trust: true };
    const parsed = validate(ProviderResponseSchema, data);
    expect(parsed).not.toBeNull();
    expect(parsed).not.toHaveProperty('extra');
    expect(parsed).not.toHaveProperty('trust');
  });

  it.each([
    ['null', null],
    ['text', 'BELAGT'],
    ['tal', 42],
    ['lista', []],
    ['tomt objekt', {}],
    ['fel schemaversion', { ...response([]), schemaVersion: 2 }],
    ['schemaversion som text', { ...response([]), schemaVersion: '1' }],
    ['claims saknas', { schemaVersion: 1, provider: { id: 'x', name: 'x', synthetic: true } }],
    ['claims är inte en lista', { ...response([]), claims: { 0: claim() } }],
    ['provider saknas', { schemaVersion: 1, claims: [] }],
    ['synthetic är inte boolean', { ...response([]), provider: { id: 'x', name: 'x', synthetic: 'nej' } }],
  ])('avvisar %s', (_name, data) => {
    expect(validate(ProviderResponseSchema, data)).toBeNull();
  });

  it.each([
    ['okänd etikett', { verdict: 'SANT' }],
    ['etikett med fel skiftläge', { verdict: 'belagt' }],
    ['påhittad etikett AI-GENERERAT', { verdict: 'AI_GENERERAT' }],
    ['okänd säkerhetsgrad', { confidence: 'MYCKET_HOG' }],
    ['säkerhet i procent', { confidence: 0.97 }],
    ['säkerhet som procenttext', { confidence: '97 %' }],
    ['okänd typ av uttalande', { kind: 'FAKTA' }],
    ['tomt påstående', { claim: '' }],
    ['tom förklaring', { explanation: '' }],
    ['för långt påstående', { claim: 'a'.repeat(1001) }],
    ['för lång förklaring', { explanation: 'a'.repeat(2001) }],
    ['källor är inte en lista', { sources: 'https://example.org' }],
    ['för många källor', { sources: Array.from({ length: 21 }, () => source()) }],
    ['stödpunkter är inte text', { supporting: [1, 2] }],
  ])('avvisar påstående med %s', (_name, override) => {
    expect(validate(ProviderResponseSchema, response([{ ...claim(), ...override } as never]))).toBeNull();
  });

  it.each([
    ['okänd källtyp', { tier: 'TOPPKALLA' }],
    ['okänd roll', { role: 'SANNINGSVITTNE' }],
    ['okänd hållning', { stance: 'BEVISAR' }],
    ['okänd åtkomststatus', { accessStatus: 'KANSKE' }],
    ['hämtningstid saknar klockslag', { retrievedAt: '2026-12-04' }],
    ['ogiltig hämtningstid', { retrievedAt: 'nyss' }],
    ['ogiltigt publiceringsdatum', { publishedAt: 'mars 2024' }],
    ['omöjligt publiceringsdatum', { publishedAt: '2024-02-30' }],
    ['userGenerated som text', { userGenerated: 'false' }],
    ['tom titel', { title: '' }],
    ['tom utgivare', { publisher: '' }],
    ['adress är inte text', { url: { href: 'https://example.org' } }],
  ])('avvisar källa med %s', (_name, override) => {
    const bad = { ...source(), ...override };
    expect(validate(ProviderResponseSchema, response([claim({ sources: [bad as never] })]))).toBeNull();
  });

  it('accepterar källa utan datum (null) – det visas som "datum saknas"', () => {
    const parsed = validate(
      ProviderResponseSchema,
      response([claim({ sources: [source({ publishedAt: null })] })]),
    );
    expect(parsed?.claims[0]?.sources[0]?.publishedAt).toBeNull();
  });

  it('begränsar antalet påståenden och anteckningar', () => {
    const many = Array.from({ length: 51 }, () => claim());
    expect(validate(ProviderResponseSchema, response(many))).toBeNull();
    expect(
      validate(ProviderResponseSchema, response([], { notes: Array.from({ length: 11 }, () => 'x') })),
    ).toBeNull();
  });
});

describe('FactCheckRequestSchema – det enda som lämnar tillägget', () => {
  const valid = { schemaVersion: 1, requestId: 'abcdef12-3456', text: 'En text.', language: 'sv' };

  it('godkänner exakt de fyra fälten', () => {
    expect(validate(FactCheckRequestSchema, valid)).toEqual(valid);
  });

  it.each([['url'], ['pageUrl'], ['title'], ['html'], ['cookies'], ['userId'], ['selectionContext']])(
    'avvisar extra fält "%s" så att inget utöver markeringen kan följa med',
    (key) => {
      expect(validate(FactCheckRequestSchema, { ...valid, [key]: 'x' })).toBeNull();
    },
  );

  it.each([
    ['tom text', { text: '' }],
    ['för lång text', { text: 'a'.repeat(5001) }],
    ['okänt språk', { language: 'de' }],
    ['ogiltigt id', { requestId: 'kort' }],
    ['id med otillåtna tecken', { requestId: '../../etc/passwd' }],
    ['fel version', { schemaVersion: 0 }],
  ])('avvisar %s', (_name, override) => {
    expect(validate(FactCheckRequestSchema, { ...valid, ...override })).toBeNull();
  });
});

describe('SettingsSchema', () => {
  it('har säkra standardvärden: demoläge, bekräftelse före sändning, svenska', () => {
    expect(validate(SettingsSchema, {})).toEqual({
      providerMode: 'mock',
      proxyUrl: 'http://127.0.0.1:8787',
      confirmBeforeSend: true,
      timeoutSeconds: 180,
      display: 'sidepanel',
      uiLanguage: 'sv',
    });
  });

  it.each([
    ['fjärrserver', { proxyUrl: 'https://api.example.com' }],
    ['lokalt nätverk', { proxyUrl: 'http://192.168.1.5:8787' }],
    ['https på loopback', { proxyUrl: 'https://127.0.0.1:8787' }],
    ['sökväg', { proxyUrl: 'http://127.0.0.1:8787/api' }],
    ['okänt läge', { providerMode: 'cloud' }],
    ['för kort tidsgräns', { timeoutSeconds: 1 }],
    ['för lång tidsgräns', { timeoutSeconds: 3600 }],
    ['tidsgräns med decimaler', { timeoutSeconds: 30.5 }],
    ['okänt språk', { uiLanguage: 'xx' }],
    ['bekräftelse som text', { confirmBeforeSend: 'no' }],
  ])('avvisar %s', (_name, value) => {
    expect(validate(SettingsSchema, value)).toBeNull();
  });
});

describe('övriga scheman', () => {
  it('PendingRequestSchema kräver giltiga fält', () => {
    const valid = {
      id: 'abcdef12-3456',
      text: 'x',
      originalLength: 1,
      createdAt: 1,
      target: 'window',
      windowId: null,
    };
    expect(validate(PendingRequestSchema, valid)).toEqual(valid);
    expect(validate(PendingRequestSchema, { ...valid, target: 'tab' })).toBeNull();
    expect(validate(PendingRequestSchema, { ...valid, text: 'a'.repeat(20001) })).toBeNull();
    expect(validate(PendingRequestSchema, { ...valid, createdAt: -1 })).toBeNull();
    expect(validate(PendingRequestSchema, { ...valid, windowId: 1.5 })).toBeNull();
  });

  it('ProxyErrorSchema och HealthSchema', () => {
    expect(validate(ProxyErrorSchema, { error: { code: 'RATE_LIMITED' } })?.error.code).toBe('RATE_LIMITED');
    expect(validate(ProxyErrorSchema, { error: 'RATE_LIMITED' })).toBeNull();
    expect(validate(ProxyErrorSchema, { error: { code: 'x'.repeat(41) } })).toBeNull();
    const health = { status: 'ok', service: 'faktakoll-proxy', schemaVersion: 1, backend: 'anthropic' };
    expect(validate(HealthSchema, health)).toEqual(health);
    expect(validate(HealthSchema, { ...health, service: 'annan-tjanst' })).toBeNull();
    expect(validate(HealthSchema, { ...health, schemaVersion: 2 })).toBeNull();
  });
});
