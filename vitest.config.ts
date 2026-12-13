import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/engine/**/*.test.ts'],
    coverage: {
      enabled: true,
      include: ['src/shared/game.ts', 'src/shared/projection.ts'],
      reporter: ['text'],
      thresholds: {
        'src/shared/game.ts': { lines: 90 },
        'src/shared/projection.ts': { branches: 100 },
      },
    },
  },
});
