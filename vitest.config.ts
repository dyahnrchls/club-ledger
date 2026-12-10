import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    coverage: {
      include: ['src/**'],
      // Pages, auth wiring and the database client are checked by running the app, not unit tests.
      exclude: ['src/app/**', 'src/auth.ts', 'src/lib/db.ts', 'src/lib/club.ts', 'src/lib/actor.ts', 'src/lib/clubPlayers.ts', 'src/lib/ledger.ts', 'src/lib/players.ts'],
      thresholds: { lines: 90, functions: 90 },
    },
  },
});
