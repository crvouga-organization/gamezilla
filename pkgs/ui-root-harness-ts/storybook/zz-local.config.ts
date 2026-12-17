import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: '../tests/storybook',
  testMatch: ['**/game-layout.checks.ts', '**/stories.checks.ts', '**/board-round-*.checks.ts', '**/dual-theme-boards.checks.ts', '**/gallery-round-eighteen.checks.ts', '**/integration.checks.ts', '**/essentials.checks.ts', '**/layout-stability.checks.ts'],
  outputDir: '../.cache/zz-local-results',
  workers: 1,
  timeout: 180000,
  expect: { timeout: 120000 },
  use: { baseURL: 'http://127.0.0.1:6231', viewport: { width: 390, height: 844 }, locale: 'en-US', contextOptions: { reducedMotion: 'reduce' }, serviceWorkers: 'block' },
  projects: [{ name: 'chromium', use: { browserName: 'chromium', launchOptions: { executablePath: process.env['LOCAL_CHROME'], args: ['--no-sandbox'] } } }],
});
