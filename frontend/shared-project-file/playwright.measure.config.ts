import { defineConfig } from '@playwright/test';
import base from './playwright.config';

/**
 * How long 300 photos of 8 MB take and how much memory (`pnpm run measure`). Writes about 7 GB
 * to the temporary folder and takes minutes, so it is not part of any normal suite.
 * PROJECT_FILE_PHOTOS and PROJECT_FILE_MB change the size.
 */
export default defineConfig({
  ...base,
  testDir: './e2e-measure',
  timeout: 30 * 60_000,
  retries: 0,
  // A recorded trace would cost memory of its own.
  use: { ...base.use, trace: 'off' },
});
