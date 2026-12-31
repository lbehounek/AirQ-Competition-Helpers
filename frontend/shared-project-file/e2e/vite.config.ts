import { defineConfig } from 'vite';

/** Serves the test page only, on this computer only, and never on another port. */
export default defineConfig({
  root: new URL('./page', import.meta.url).pathname,
  cacheDir: new URL('../node_modules/.vite-e2e', import.meta.url).pathname,
  server: { host: '127.0.0.1', strictPort: true, fs: { allow: [new URL('../..', import.meta.url).pathname] } },
  build: { target: 'es2022' },
});
