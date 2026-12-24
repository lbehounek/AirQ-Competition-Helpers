#!/usr/bin/env node
/**
 * Serve a built web bundle exactly as Firebase Hosting would, on loopback only.
 *
 *   node scripts/serve-web.mjs <public-dir> [port] [--page-script]
 *
 * It runs `superstatic`, the engine inside the Firebase Hosting emulator, with
 * the generated config (scripts/hosting-config.mjs). A hand-written static
 * server would only repeat our own reading of the rewrite and header globs, and
 * that reading is what SEC-04 got wrong. superstatic comes with the
 * firebase-tools already locked in frontend/pnpm-lock.yaml and is resolved
 * through it, so this adds no dependency. Using it directly instead of
 * `firebase emulators:start` needs no project, credentials or extra ports.
 *
 * One file is held back: /t.js, which reports the use of the page to a real host.
 * `--page-script` serves it, too; only for a browser that cannot reach that host
 * (landing/playwright.web.config.ts).
 */

import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import { REPO_ROOT, buildHostingConfig, readFirebaseJson } from './hosting-config.mjs';

/**
 * Load a package that firebase-tools itself depends on. Resolving it through
 * firebase-tools keeps it at the locked version without declaring it here.
 */
export function requireFromFirebaseTools(name) {
  const fromFrontend = createRequire(join(REPO_ROOT, 'frontend/package.json'));
  return createRequire(fromFrontend.resolve('firebase-tools/package.json'))(name);
}

/**
 * Start serving `publicDir`; resolves to `{ server, baseUrl }` once listening.
 * Port 0 picks a free one. `firebaseJson` can be replaced to test another
 * config, `pageScript` is the option described above. The address is fixed to 127.0.0.1: nothing here may be reachable
 * from the network.
 */
export function serveWeb(publicDir, { port = 0, firebaseJson = readFirebaseJson(), pageScript = false } = {}) {
  const dir = resolve(publicDir);
  const { hosting } = buildHostingConfig(firebaseJson, dir, basename(dir));
  const app = requireFromFirebaseTools('superstatic').server({
    port,
    hostname: '127.0.0.1',
    cwd: dirname(dir),
    config: hosting,
    compression: true,
  });
  if (!pageScript) {
    // Before the engine, which joins the chain when the server starts.
    app.use('/t.js', (_request, response) => {
      response.statusCode = 404;
      response.end();
    });
  }
  return new Promise((resolveServer, reject) => {
    const server = app.listen(() =>
      resolveServer({ server, baseUrl: `http://127.0.0.1:${server.address().port}` }),
    );
    server.on('error', reject);
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const args = process.argv.slice(2);
  const pageScript = args.includes('--page-script');
  const [publicDir, port = '0'] = args.filter((arg) => arg !== '--page-script');
  if (!publicDir || !existsSync(join(publicDir, 'index.html'))) {
    console.error('usage: serve-web.mjs <public-dir> [port] [--page-script] (public-dir must hold a built bundle)');
    process.exit(2);
  }
  serveWeb(publicDir, { port: Number(port), pageScript }).then(
    ({ baseUrl }) => console.log(`Serving ${publicDir} at ${baseUrl}`),
    (error) => {
      console.error(error.message);
      process.exit(1);
    },
  );
}
