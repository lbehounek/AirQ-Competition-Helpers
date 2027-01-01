import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// Node and not jsdom, except in the tests of the screens: the package sends `Blob`s over
// real HTTP to the stand-in for Google, which jsdom cannot do.
export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'node',
    setupFiles: ['../shared-project-file/__tests__/support/browserGlobals.ts'],
    include: ['__tests__/**/*.test.{ts,tsx}'],
    // The first render loads Material UI, which takes seconds on a busy machine.
    testTimeout: 60_000,
  },
});
