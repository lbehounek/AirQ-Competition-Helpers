import { defineConfig } from 'vitest/config';

// jsdom, because the Electron backend reads photos through the browser's
// `FileReader` and both backends look at `window` / `navigator`.
export default defineConfig({
  test: {
    environment: 'jsdom',
    include: ['__tests__/**/*.test.ts'],
  },
});
