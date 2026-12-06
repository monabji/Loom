import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 40_000,
  expect: { timeout: 8_000 },
  fullyParallel: false,
  workers: 1,
  // Electron + Xvfb timing occasionally needs one retry for a focus/poll race.
  retries: 1,
  reporter: 'list',
  use: { trace: 'retain-on-failure' },
});
