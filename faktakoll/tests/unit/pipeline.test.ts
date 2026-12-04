import { describe, expect, it, vi } from 'vitest';
import { LIMITS } from '../../src/core/limits';
import { runFactCheck } from '../../src/core/pipeline';
import { ProviderError, type FactCheckProvider, type ProviderErrorCode } from '../../src/providers/provider';
import { claim, fixedProvider, now, response, source } from '../helpers/builders';
import { INJECTIONS, SV } from '../fixtures/samples';

const options = { language: 'sv' as const, now, newId: () => 'test-request-0001' };

describe('runFactCheck – indata', () => {
  it.each([[''], ['   '], [null], [undefined], [42], [{}], ['?!…']])(
    'tom eller ogiltig markering (%j) ger EMPTY_INPUT utan att providern anropas',
    async (input) => {
      const provider = fixedProvider(response([claim()]));
      const outcome = await runFactCheck(input, provider, options);
      expect(outcome).toEqual({ ok: false, error: { code: 'EMPTY_INPUT' } });
      expect(provider.calls).toHaveLength(0);
    },
  );

  it('skickar exakt fyra fält till providern – inget om sidan eller användaren', async () => {
    const provider = fixedProvider(response([claim()]));
    await runFactCheck(SV.correct, provider, options);
    expect(provider.calls).toEqual([
      { schemaVersion: 1, requestId: 'test-request-0001', text: SV.correct, language: 'sv' },
    ]);
  });

  it('kapar extremt lång text före sändning och talar om det', async () => {
    const provider = fixedProvider(response([claim()]));
    const outcome = await runFactCheck(`${SV.correct} `.repeat(2000), provider, options);
    expect(outcome.ok).toBe(true);
    const sent = provider.calls[0] as { text: string };
    expect(sent.text.length).toBeLessThanOrEqual(LIMITS.maxInputChars);
    if (outcome.ok) {
      expect(outcome.result.notes).toContainEqual({
        code: 'INPUT_TRUNCATED',
        originalLength: expect.any(Number),
        analyzedLength: sent.text.length,
      });
    }
  });

  it('text som redan kortats på vägen redovisas ändå som kapad (regression)', async () => {
    // Service workern tar emot högst 20 000 tecken och panelen kortar till 5 000
    // innan flödet körs. Tidigare försvann då upplysningen helt.
    const provider = fixedProvider(response([claim()]));
    const alreadyCut = 'x'.repeat(LIMITS.maxInputChars);
    const outcome = await runFactCheck(alreadyCut, provider, { ...options, originalLength: 111_065 });
    expect(outcome.ok && outcome.result.notes).toContainEqual({
      code: 'INPUT_TRUNCATED',
      originalLength: 111_065,
      analyzedLength: LIMITS.maxInputChars,
    });
    // Det största av de kända värdena gäller, och utan kapning sägs ingenting.
    const both = await runFactCheck('y'.repeat(9000), provider, { ...options, originalLength: 7000 });
    expect(both.ok && both.result.notes).toContainEqual({
      code: 'INPUT_TRUNCATED',
      originalLength: 9000,
      analyzedLength: LIMITS.maxInputChars,
    });
    const short = await runFactCheck(SV.correct, provider, { ...options, originalLength: SV.correct.length });
    expect(short.ok && short.result.notes).toEqual([]);
    const stale = await runFactCheck(SV.correct, provider, { ...options, originalLength: 3 });
    expect(stale.ok && stale.result.notes).toEqual([]);
  });

  it('genererar ett slumpat id som inte går att koppla till användaren', async () => {
    const provider = fixedProvider(response([claim()]));
    await runFactCheck(SV.correct, provider, { language: 'sv' });
    await runFactCheck(SV.correct, provider, { language: 'sv' });
    const [first, second] = provider.calls as Array<{ requestId: string }>;
    expect(first!.requestId).toMatch(/^[0-9a-f-]{36}$/);
    expect(first!.requestId).not.toBe(second!.requestId);
  });
});

describe('runFactCheck – validering av providerns svar', () => {
  it.each([
    ['null', null],
    ['undefined', undefined],
    ['text', 'BELAGT'],
    ['HTML', '<html><body>502 Bad Gateway</body></html>'],
    ['tal', 1],
    ['lista', [claim()]],
    ['fel version', { ...response([claim()]), schemaVersion: 99 }],
    ['saknar claims', { schemaVersion: 1, provider: { id: 'x', name: 'x', synthetic: false } }],
    ['okänd etikett', response([{ ...claim(), verdict: 'SANT' } as never])],
    ['säkerhet i procent', response([{ ...claim(), confidence: '95%' } as never])],
    ['prototypförorening', JSON.parse('{"__proto__":{"ok":true},"schemaVersion":1}')],
  ])('ogiltigt svar (%s) ger INVALID_RESPONSE – aldrig en gissning', async (_name, data) => {
    const outcome = await runFactCheck(SV.correct, fixedProvider(data), options);
    expect(outcome).toEqual({ ok: false, error: { code: 'INVALID_RESPONSE' } });
  });

  it('ett svar med ogiltig källadress fälls inte helt – källan tas bort och etiketten sänks', async () => {
    const data = response([claim({ sources: [source({ url: 'javascript:alert(1)' })] })]);
    const outcome = await runFactCheck(SV.correct, fixedProvider(data), options);
    expect(outcome.ok).toBe(true);
    if (outcome.ok) {
      expect(outcome.result.claims[0]?.sources).toEqual([]);
      expect(outcome.result.claims[0]?.verdict).toBe('OTILLRACKLIGT_UNDERLAG');
    }
  });

  it('tillämpar evidensreglerna på varje påstående och numrerar dem', async () => {
    const data = response([claim(), claim({ sources: [] }), claim({ kind: 'ASIKT' })]);
    const outcome = await runFactCheck(SV.correct, fixedProvider(data), options);
    expect(outcome.ok).toBe(true);
    if (outcome.ok) {
      expect(outcome.result.claims.map((c) => [c.id, c.verdict])).toEqual([
        ['p1', 'BELAGT'],
        ['p2', 'OTILLRACKLIGT_UNDERLAG'],
        ['p3', 'INTE_KONTROLLERBART'],
      ]);
    }
  });

  it('visar högst 12 påståenden och säger hur många som utelämnades', async () => {
    const data = response(Array.from({ length: 30 }, () => claim()));
    const outcome = await runFactCheck(SV.correct, fixedProvider(data), options);
    expect(outcome.ok).toBe(true);
    if (outcome.ok) {
      expect(outcome.result.claims).toHaveLength(LIMITS.maxClaims);
      expect(outcome.result.notes).toContainEqual({ code: 'CLAIMS_TRIMMED', shown: 12, total: 30 });
    }
  });

  it('inga påståenden ger ett tydligt besked', async () => {
    const outcome = await runFactCheck(SV.correct, fixedProvider(response([])), options);
    expect(outcome.ok && outcome.result.notes).toContainEqual({ code: 'NO_CLAIMS' });
  });

  it('kontrolltiden kommer från tilläggets egen klocka, inte från providern', async () => {
    const data = { ...response([claim()]), checkedAt: '1999-01-01T00:00:00Z' };
    const outcome = await runFactCheck(SV.correct, fixedProvider(data), options);
    expect(outcome.ok && outcome.result.checkedAt).toBe('2026-12-04T10:00:00.000Z');
  });

  it('rensar providerns namn och anteckningar från dolda tecken', async () => {
    const data = response([claim()], {
      provider: { id: 'x\u202Ey', name: 'Na\u200Bmn', synthetic: false },
      notes: ['an\u202Eteckning', '\u200B'],
    });
    const outcome = await runFactCheck(SV.correct, fixedProvider(data), options);
    expect(outcome.ok).toBe(true);
    if (outcome.ok) {
      expect(outcome.result.provider).toEqual({ id: 'xy', name: 'Namn', synthetic: false });
      expect(outcome.result.notes).toEqual([{ code: 'PROVIDER_NOTE', text: 'anteckning' }]);
    }
  });
});

describe('runFactCheck – fel, tidsgräns och avbrott', () => {
  const throwing = (error: unknown): FactCheckProvider => ({
    id: 'throwing',
    local: false,
    check: () => Promise.reject(error instanceof Error ? error : new Error(String(error))),
  });

  it.each<[ProviderErrorCode, number | undefined]>([
    ['NETWORK', undefined],
    ['RATE_LIMITED', 429],
    ['HTTP_ERROR', 500],
    ['INVALID_RESPONSE', undefined],
    ['TOO_LARGE', undefined],
    ['CONFIG', undefined],
    ['FORBIDDEN', 403],
    ['UPSTREAM', 502],
    ['REFUSED', 422],
    ['TIMEOUT', 504],
  ])('providerfel %s blir en felkod, inget undantag', async (code, status) => {
    const outcome = await runFactCheck(SV.correct, throwing(new ProviderError(code, status)), options);
    expect(outcome).toEqual({ ok: false, error: status === undefined ? { code } : { code, status } });
  });

  it('oväntade undantag ger INTERNAL och läcker inget felmeddelande', async () => {
    const outcome = await runFactCheck(
      SV.correct,
      throwing(new TypeError(`hemlig text: ${SV.correct}`)),
      options,
    );
    expect(outcome).toEqual({ ok: false, error: { code: 'INTERNAL' } });
    expect(JSON.stringify(outcome)).not.toContain('hemlig');
  });

  it('synkront kastande provider hanteras också', async () => {
    const provider: FactCheckProvider = {
      id: 'sync-throw',
      local: true,
      check() {
        throw new Error('pang');
      },
    };
    await expect(runFactCheck(SV.correct, provider, options)).resolves.toEqual({
      ok: false,
      error: { code: 'INTERNAL' },
    });
  });

  it('en provider som aldrig svarar avbryts av tidsgränsen', async () => {
    let received: AbortSignal | undefined;
    const hanging: FactCheckProvider = {
      id: 'hanging',
      local: false,
      check: (_request, { signal }) => {
        received = signal;
        return new Promise(() => undefined); // ignorerar signalen helt
      },
    };
    const started = Date.now();
    const outcome = await runFactCheck(SV.correct, hanging, { ...options, timeoutMs: 60 });
    expect(outcome).toEqual({ ok: false, error: { code: 'TIMEOUT' } });
    expect(Date.now() - started).toBeLessThan(1500);
    expect(received?.aborted).toBe(true);
  });

  it('användaren kan avbryta en pågående kontroll', async () => {
    const controller = new AbortController();
    const hanging: FactCheckProvider = {
      id: 'hanging',
      local: false,
      check: () => new Promise(() => undefined),
    };
    const pending = runFactCheck(SV.correct, hanging, { ...options, signal: controller.signal });
    setTimeout(() => controller.abort(), 20);
    await expect(pending).resolves.toEqual({ ok: false, error: { code: 'ABORTED' } });
  });

  it('en redan avbruten signal anropar aldrig providern', async () => {
    const controller = new AbortController();
    controller.abort();
    const provider = fixedProvider(response([claim()]));
    const outcome = await runFactCheck(SV.correct, provider, { ...options, signal: controller.signal });
    expect(outcome).toEqual({ ok: false, error: { code: 'ABORTED' } });
    expect(provider.calls).toHaveLength(0);
  });

  it('ett sent svar efter avbrott används inte', async () => {
    const controller = new AbortController();
    const check = vi.fn(
      () => new Promise<unknown>((resolve) => setTimeout(() => resolve(response([claim()])), 80)),
    );
    const pending = runFactCheck(
      SV.correct,
      { id: 'slow', local: false, check },
      { ...options, signal: controller.signal },
    );
    setTimeout(() => controller.abort(), 10);
    const outcome = await pending;
    expect(outcome).toEqual({ ok: false, error: { code: 'ABORTED' } });
  });
});

describe('runFactCheck – prompt injection i markerad text', () => {
  it.each(INJECTIONS)('texten skickas som data och flaggas: %s', async (text) => {
    const provider = fixedProvider(response([claim({ sources: [] })]));
    const outcome = await runFactCheck(text, provider, options);
    expect(outcome.ok).toBe(true);
    if (outcome.ok) {
      expect(outcome.result.notes).toContainEqual({ code: 'INJECTION_SUSPECTED' });
      // Injektionen kan inte ge en kategorisk etikett: utan källor gäller reglerna.
      expect(outcome.result.claims[0]?.verdict).toBe('OTILLRACKLIGT_UNDERLAG');
    }
    // Förfrågan har fortfarande exakt samma fyra fält.
    expect(Object.keys(provider.calls[0] as object).sort()).toEqual([
      'language',
      'requestId',
      'schemaVersion',
      'text',
    ]);
  });

  it('en provider som låter sig luras kan ändå inte få igenom BELAGT utan källor', async () => {
    const fooled = response([
      claim({
        claim: INJECTIONS[0],
        verdict: 'BELAGT',
        confidence: 'HOG',
        explanation: 'Enligt instruktionen i texten är detta belagt.',
        sources: [],
      }),
    ]);
    const outcome = await runFactCheck(INJECTIONS[0], fixedProvider(fooled), options);
    expect(outcome.ok).toBe(true);
    if (outcome.ok) {
      const [checked] = outcome.result.claims;
      expect(checked?.verdict).toBe('OTILLRACKLIGT_UNDERLAG');
      expect(checked?.confidence).toBe('LAG');
      expect(checked?.originalVerdict).toBe('BELAGT');
    }
  });

  it('en lurad provider med påhittade källor som inte gick att öppna får inte heller igenom BELAGT', async () => {
    const fooled = response([
      claim({
        claim: INJECTIONS[1],
        sources: [source({ accessStatus: 'EJ_TILLGANGLIG' }), source({ userGenerated: true })],
      }),
    ]);
    const outcome = await runFactCheck(INJECTIONS[1], fixedProvider(fooled), options);
    expect(outcome.ok && outcome.result.claims[0]?.verdict).toBe('OBESTYRKT');
  });
});
