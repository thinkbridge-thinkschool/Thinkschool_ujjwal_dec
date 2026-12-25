import { defineConfig } from 'vitest/config';

/**
 * Contract tests call the real Quotes API (day-12/QuotesApi) over HTTP.
 * They live outside src/, so `ng test` never picks them up; run them with
 * `npm run test:contract` while the API is running.
 */
export default defineConfig({
  test: {
    root: __dirname,
    include: ['**/*.contract.spec.ts'],
    environment: 'node',
    globals: false,
    testTimeout: 10_000,
  },
});
