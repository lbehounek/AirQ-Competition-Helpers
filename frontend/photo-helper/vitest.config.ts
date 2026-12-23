import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'jsdom',
    setupFiles: ['./vitest.setup.ts'],
    // The default 5 s is too tight for the full-app tests on a busy machine:
    // on 2026-12-23, at a load of about 40 on 12 cores, up to 8 tests per run
    // timed out and every one of them passed when its file ran alone. These
    // suites gate the Windows release, so a slow CI runner must not hold one
    // back. A test that really hangs still fails, only later.
    testTimeout: 30_000,
  },
})
