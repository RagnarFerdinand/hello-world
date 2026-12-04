import { defineConfig } from '@playwright/test';

/**
 * Test med RIKTIG användargest: musen markerar text, högerklickar och väljer
 * kommandot i webbläsarens egen snabbmeny. Kräver ett fönster (Xvfb räcker) och
 * xdotool, och körs därför separat: `npm run test:e2e:gesture`.
 */
export default defineConfig({
  testDir: 'tests/e2e-gesture',
  testMatch: '**/*.spec.ts',
  timeout: 90_000,
  expect: { timeout: 10_000 },
  // Testerna delar skärm, mus och tangentbord.
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: true,
  reporter: [['list']],
  use: { trace: 'off' },
});
