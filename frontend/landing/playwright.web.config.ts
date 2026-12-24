import path from 'node:path'
import { defineConfig, devices } from '@playwright/test'
import { REPORT_ADDRESS } from '../shared-usage/vitePlugin.ts'

// Smoke test of the ASSEMBLED web bundle (landing + both sub-apps on one
// origin), the thing that is deployed to Firebase Hosting. The default config
// next to this file tests the landing alone on Vite's dev server, where the
// sub-apps do not exist.
//
// Prerequisite: a bundle built by scripts/build-web.sh. WEB_OUT selects its
// directory relative to the repo root, exactly as for that script.
const REPO_ROOT = path.resolve(import.meta.dirname, '../..')
const BUNDLE = path.resolve(REPO_ROOT, process.env.WEB_OUT ?? 'public')
const PORT = Number(process.env.WEB_SMOKE_PORT ?? 5180)
const BASE_URL = `http://127.0.0.1:${PORT}`

export default defineConfig({
  testDir: './e2e-web',
  // Not inside the default config's `test-results`: Playwright empties its own
  // folder on start, and in CI the landing suite runs after this one, so a nested
  // folder lost the trace of a failed smoke test.
  outputDir: './test-results-web',
  forbidOnly: !!process.env.CI,
  // One retry covers a slow runner; a genuine break fails twice.
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  timeout: 90_000,
  expect: { timeout: 20_000 },

  use: {
    ...devices['Desktop Chrome'],
    baseURL: BASE_URL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    launchOptions: {
      args: [
        // Runners have no GPU, and the map needs WebGL: use the software renderer.
        '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
        // The tests answer the usage reports themselves. Should one ever slip past
        // them, it must not reach the real host: here its name does not exist.
        `--host-resolver-rules=MAP ${new URL(REPORT_ADDRESS).hostname} ~NOTFOUND`,
      ],
    },
  },

  webServer: {
    // Same rewrites and headers as production, bound to 127.0.0.1 only.
    command: `node "${path.join(REPO_ROOT, 'scripts/serve-web.mjs')}" "${BUNDLE}" ${PORT} --page-script`,
    url: BASE_URL,
    // Never reuse: a server left over from another checkout would be tested
    // instead of this build.
    reuseExistingServer: false,
    timeout: 30_000,
  },
})
