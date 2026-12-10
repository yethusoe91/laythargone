import { defineConfig } from '@playwright/test';

const PORT = 7480;

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 90_000,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    launchOptions: { args: ['--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--disable-background-timer-throttling'] },
  },
  webServer: {
    command: 'npx tsx server/index.ts',
    url: `http://localhost:${PORT}/info`,
    env: { NODE_ENV: 'production', PORT: String(PORT), HTTPS_PORT: '0' },
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
