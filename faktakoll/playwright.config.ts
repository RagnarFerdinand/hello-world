import { defineConfig } from '@playwright/test';

/**
 * E2E-testerna laddar det byggda tillägget (dist/) i en riktig Chromium.
 * Varje test får en egen, tom webbläsarprofil.
 */
export default defineConfig({
  testDir: 'tests/e2e',
  testMatch: '**/*.spec.ts',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  workers: 2,
  retries: 0,
  forbidOnly: true,
  reporter: [['list']],
  use: { trace: 'off' },
});
