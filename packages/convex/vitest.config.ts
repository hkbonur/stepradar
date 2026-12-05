import { defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    environment: 'node',
    include: ['src/**/*.test.ts'],
    // A deployment sets it (lib/env.ts); the tests run in mock mode, and a test that needs real mode stubs it.
    env: { PROVIDERS_MODE: 'mock' },
    testTimeout: 120000,
    hookTimeout: 120000,
    disableConsoleIntercept: true,
    server: { deps: { inline: ['convex-test'] } },
  },
})
