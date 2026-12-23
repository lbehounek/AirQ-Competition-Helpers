import { defineConfig } from 'vitest/config'
import path from 'node:path'

export default defineConfig({
  // This file SHADOWS vite.config.ts rather than merging with it, so none of
  // the build-time aliases there apply under test — including the one that
  // resolves the MapLibre worker-url module. Point it at the desktop stub: it
  // is plain TypeScript exporting '', where the web module uses `?worker&url`
  // and would drag a worker build into every test run. Tests needing a real
  // URL substitute one with vi.doMock.
  resolve: {
    alias: {
      'virtual:maplibre-worker-url': path.resolve(__dirname, 'src/config/maplibreWorkerUrl.desktop.ts'),
    },
  },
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
