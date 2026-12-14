import { defineConfig } from '@playwright/test';

/**
 * The journey drives the served demo (4200) against the served backend
 * (3001). The backend's origin default is the demo's, so both ports are fixed.
 * Both servers start fresh on every run: a backend that already runs would
 * hold the credentials of an earlier run.
 */
export default defineConfig({
  testDir: './src',
  outputDir: '../../tmp/demo-e2e/results',
  reporter: [['list']],
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: !!process.env['CI'],
  timeout: 60_000,
  expect: { timeout: 15_000 },
  use: {
    baseURL: 'http://localhost:4200',
    browserName: 'chromium',
    trace: 'retain-on-failure',
  },
  webServer: [
    {
      command: 'npx nx serve webauthn-backend',
      url: 'http://localhost:3001/api/health',
      reuseExistingServer: false,
      gracefulShutdown: { signal: 'SIGTERM', timeout: 10_000 },
      timeout: 120_000,
    },
    {
      command: 'npx nx serve demo',
      url: 'http://localhost:4200',
      reuseExistingServer: false,
      gracefulShutdown: { signal: 'SIGTERM', timeout: 10_000 },
      timeout: 240_000,
    },
  ],
});
