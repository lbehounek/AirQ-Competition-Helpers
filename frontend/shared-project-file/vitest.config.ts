import { defineConfig } from 'vitest/config';

// Node and not jsdom, except in the tests of the dialogs: the package works with `Blob`, `File` and
// `DecompressionStream`, which Node has as real implementations and jsdom does not.
export default defineConfig({
  test: {
    environment: 'node',
    setupFiles: ['__tests__/support/browserGlobals.ts'],
    include: ['__tests__/**/*.test.{ts,tsx}'],
    // The type comparison loads the TypeScript compiler, slow on a busy machine.
    testTimeout: 60_000,
  },
});
