import { defineConfig } from 'vitest/config';

// jsdom, because the helper looks for the page script on `window`.
export default defineConfig({
  test: {
    environment: 'jsdom',
    include: ['__tests__/**/*.test.ts'],
  },
});
