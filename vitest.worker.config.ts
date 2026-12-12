import { cloudflareTest } from '@cloudflare/vitest-pool-workers';
import { defineConfig } from 'vitest/config';

process.env.WRANGLER_LOG_PATH ??= '.wrangler/test.log';

export default defineConfig({
  plugins: [cloudflareTest({ wrangler: { configPath: 'wrangler.dev.jsonc' } })],
  test: { include: ['test/worker/**/*.test.ts'] },
});
