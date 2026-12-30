import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    // Only for reading the course files: the parser of XML is the browser's. That the
    // calculation itself needs no browser is checked in noBrowser.test.ts.
    environment: 'jsdom',
    include: ['__tests__/**/*.test.ts'],
    // The courses drawn from many lines take seconds on a busy machine.
    testTimeout: 30_000,
  },
})
