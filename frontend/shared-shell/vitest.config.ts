import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    // The first render loads Material UI, which takes seconds on a busy machine.
    testTimeout: 30_000,
    include: ['__tests__/**/*.test.{ts,tsx}'],
  },
});
