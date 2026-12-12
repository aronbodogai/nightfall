import { defineConfig, devices } from '@playwright/test';

const baseURL = 'http://127.0.0.1:5174';

export default defineConfig({
  testDir: 'test/e2e',
  timeout: 90_000,
  use: { ...devices['Desktop Chrome'], baseURL, ...(process.env.PLAYWRIGHT_CHANNEL ? { channel: process.env.PLAYWRIGHT_CHANNEL } : {}) },
  webServer: {
    command: 'npm run dev -- --port 5174 --host 127.0.0.1 --bypass-lock',
    url: baseURL,
    env: { CLOUDFLARE_ENV: 'e2e' },
    timeout: 60_000,
  },
});
