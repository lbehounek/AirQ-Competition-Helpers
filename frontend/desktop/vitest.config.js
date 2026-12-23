// Vitest config for the desktop package. The CommonJS helpers in `lib/` have
// no runtime dependency on Electron and run directly in the `node` env.
// `main.js` runs too, with a stand-in for the `electron` module
// (`__tests__/support/mainProcess.js`); the real Electron app is covered by e2e/.
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['__tests__/**/*.test.{js,ts}'],
  },
});
