import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';

/** DOM-API:er som kan tolka text som HTML eller kod är förbjudna i hela projektet. */
const unsafeDom = [
  { property: 'innerHTML', message: 'Använd textContent eller el() i dom.ts.' },
  { property: 'outerHTML', message: 'Använd textContent eller el() i dom.ts.' },
  { property: 'insertAdjacentHTML', message: 'Använd DOM-noder.' },
  { property: 'srcdoc', message: 'Inga inbäddade dokument.' },
  { object: 'document', property: 'write', message: 'Använd DOM-noder.' },
  { object: 'document', property: 'writeln', message: 'Använd DOM-noder.' },
  { object: 'chrome', property: 'scripting', message: 'Tillägget får inte röra webbsidor.' },
  { object: 'chrome', property: 'cookies', message: 'Tillägget hanterar inga kakor.' },
  { object: 'chrome', property: 'webRequest', message: 'Tillägget avlyssnar ingen trafik.' },
  { object: 'chrome', property: 'debugger', message: 'Otillåtet API.' },
];

/** Nätverks-API:er får bara användas i de två filer som talar med den lokala proxyn. */
const network = ['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'importScripts'].map((name) => ({
  name,
  message: 'Nätverksanrop är bara tillåtna i proxy-provider.ts och options.ts (hälsokontroll).',
}));

export default tseslint.config(
  {
    ignores: [
      'dist/**',
      'dist-proxy/**',
      'release/**',
      'node_modules/**',
      'test-results/**',
      'playwright-report/**',
      'coverage/**',
    ],
  },
  js.configs.recommended,
  {
    files: ['**/*.ts'],
    extends: [...tseslint.configs.recommendedTypeChecked],
    languageOptions: { parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname } },
    rules: {
      eqeqeq: ['error', 'always'],
      'no-eval': 'error',
      'no-implied-eval': 'off',
      '@typescript-eslint/no-implied-eval': 'error',
      'no-new-func': 'error',
      'no-script-url': 'error',
      'no-restricted-properties': ['error', ...unsafeDom],
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/no-misused-promises': 'error',
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
    },
  },
  {
    files: ['src/**/*.ts'],
    languageOptions: { globals: { ...globals.browser, chrome: 'readonly' } },
    rules: {
      // Inga loggar i tillägget: markerad text får aldrig hamna i en konsol.
      'no-console': 'error',
      'no-restricted-globals': ['error', ...network],
    },
  },
  {
    files: ['src/providers/proxy-provider.ts', 'src/ext/options/options.ts'],
    rules: { 'no-restricted-globals': 'off' },
  },
  {
    files: ['proxy/**/*.ts'],
    languageOptions: { globals: globals.node },
    rules: { 'no-console': 'error' },
  },
  {
    files: ['tests/**/*.ts', 'playwright.config.ts', 'playwright.gesture.config.ts', 'vitest.config.ts'],
    languageOptions: { globals: { ...globals.node, ...globals.browser, chrome: 'readonly' } },
    rules: {
      '@typescript-eslint/no-unsafe-assignment': 'off',
      '@typescript-eslint/no-unsafe-member-access': 'off',
      '@typescript-eslint/no-unsafe-argument': 'off',
      // Testerna matar avsiktligt in fientliga data: "javascript:"-adresser och
      // styrtecken. Reglerna gäller oförändrat för src/ och proxy/.
      'no-script-url': 'off',
      'no-control-regex': 'off',
      '@typescript-eslint/no-unsafe-call': 'off',
      '@typescript-eslint/no-unsafe-return': 'off',
      '@typescript-eslint/require-await': 'off',
      '@typescript-eslint/unbound-method': 'off',
      'no-restricted-properties': 'off',
      'no-empty-pattern': 'off',
    },
  },
  {
    files: ['scripts/**/*.mjs', 'eslint.config.js'],
    languageOptions: { globals: globals.node },
  },
);
