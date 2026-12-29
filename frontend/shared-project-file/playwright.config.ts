import { defineConfig, devices } from '@playwright/test';

/**
 * The package in a real browser, over the real private file system. What Node cannot
 * show: files that only refer to stored photos, a download made of them, and locks.
 */
export const PORT = Number(process.env.PROJECT_FILE_E2E_PORT ?? 5187);

export default defineConfig({
  testDir: './e2e',
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  timeout: 60_000,
  use: { ...devices['Desktop Chrome'], baseURL: `http://127.0.0.1:${PORT}`, trace: 'retain-on-failure' },
  webServer: {
    command: `pnpm exec vite --config e2e/vite.config.ts --port ${PORT}`,
    url: `http://127.0.0.1:${PORT}`,
    // Never reuse: a server of another checkout would be tested instead.
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
