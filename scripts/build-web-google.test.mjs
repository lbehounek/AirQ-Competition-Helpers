/**
 * Which build gets the sign-in to Google, and that none gets it without a privacy page
 * (2027-01-01). Both mistakes would be silent: a start page without the sign-in looks
 * finished, and so does a consent screen that links to a page which is not there.
 *
 * Run: node --test scripts/*.test.mjs (also in .github/workflows/test.yml).
 * The REAL build-web.sh runs in a throwaway copy with a stub `pnpm` first on PATH, which
 * notes what each build would see and makes a minimal output, as build-web.test.mjs does.
 */

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { REPO_ROOT } from './hosting-config.mjs';

const CLIENT_ID = '1234567890-abcdefgh.apps.googleusercontent.com';
const OPERATOR = { PRIVACY_OPERATOR: 'Jméno Provozovatele', PRIVACY_EMAIL: 'info@example.com' };

/**
 * Run build-web.sh. The stub build of each app in `inlinedIn` writes the id it sees into its
 * script, as Vite does; the start page gets a privacy page when `withPage`.
 */
function build(env, { inlinedIn = ['landing'], withPage = true } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'build-web-google-'));
  const bin = join(root, 'bin');
  for (const dir of [bin, join(root, 'scripts')]) mkdirSync(dir);
  cpSync(join(REPO_ROOT, 'scripts/build-web.sh'), join(root, 'scripts/build-web.sh'));
  writeFileSync(join(root, 'scripts/check-web-bundle.mjs'), '');
  // Arguments: --dir frontend --filter @airq/<app> build
  writeFileSync(join(bin, 'pnpm'), `#!/bin/sh
app="\${4#@airq/}"
mkdir -p "frontend/$app/dist/assets"
echo x > "frontend/$app/dist/assets/maplibre-gl-worker-x.js"
env | grep -E 'GOOGLE|PRIVACY|DRIVE' | sort > "$app.env"
if echo ' ${inlinedIn.join(' ')} ' | grep -q " $app "; then echo "id='$STUB_ID'" > "frontend/$app/dist/assets/index-x.js"; fi
if [ "$app" = landing ] && [ -n "$VITE_GOOGLE_CLIENT_ID_WEB" ] && [ "${withPage}" = true ]; then echo "<a>$PRIVACY_EMAIL</a>" > "frontend/$app/dist/privacy.html"; fi
`, { mode: 0o755 });
  const { status, stdout, stderr } = spawnSync('bash', ['scripts/build-web.sh'], {
    cwd: root,
    env: { PATH: `${bin}:${process.env.PATH}`, WEB_OUT: 'out', STUB_ID: env.GOOGLE_CLIENT_ID_WEB ?? 'none', ...env },
    encoding: 'utf8',
  });
  const seenBy = (app) => (existsSync(join(root, `${app}.env`)) ? readFileSync(join(root, `${app}.env`), 'utf8') : null);
  return { status, output: stdout + stderr, root, seen: { landing: seenBy('landing'), map: seenBy('map-corridors'), editor: seenBy('photo-helper') } };
}

describe('the sign-in to Google in the web build', () => {
  test('is off without an id, and no variable of a .env can turn it on', () => {
    const { status, output, seen, root } = build({ VITE_GOOGLE_CLIENT_ID_WEB: CLIENT_ID });
    assert.equal(status, 0, output);
    assert.match(output, /Backup to Google Drive: off/);
    for (const app of Object.values(seen)) {
      assert.match(app, /^VITE_GOOGLE_CLIENT_ID_WEB=$/m);
      assert.match(app, /^VITE_DRIVE_BACKUP=$/m);
    }
    assert.ok(!existsSync(join(root, 'out/privacy.html')));
  });

  test('only the start page is built with the id, and the operator goes to it alone', () => {
    const { status, output, seen, root } = build({ GOOGLE_CLIENT_ID_WEB: CLIENT_ID, ...OPERATOR });
    assert.equal(status, 0, output);
    assert.match(seen.landing, new RegExp(`^VITE_GOOGLE_CLIENT_ID_WEB=${CLIENT_ID}$`, 'm'));
    for (const other of [seen.map, seen.editor]) {
      assert.match(other, /^VITE_GOOGLE_CLIENT_ID_WEB=$/m);
      assert.doesNotMatch(other, /^GOOGLE_CLIENT_ID_WEB=/m);
      assert.doesNotMatch(other, /PRIVACY/);
    }
    assert.match(seen.landing, /^PRIVACY_EMAIL=info@example\.com$/m);
    for (const app of Object.values(seen)) assert.match(app, /^VITE_DRIVE_BACKUP=1$/m);
    assert.match(output, /Sign-in and privacy page present/);
    assert.ok(existsSync(join(root, 'out/privacy.html')));
    // Who runs the app is nobody's business in a build log.
    assert.ok(!output.includes(OPERATOR.PRIVACY_OPERATOR) && !output.includes(OPERATOR.PRIVACY_EMAIL));
  });

  test('stops before building anything when the operator of the privacy page is not given', () => {
    for (const env of [{}, { PRIVACY_OPERATOR: OPERATOR.PRIVACY_OPERATOR }, { PRIVACY_EMAIL: OPERATOR.PRIVACY_EMAIL }]) {
      const { status, output, seen } = build({ GOOGLE_CLIENT_ID_WEB: CLIENT_ID, ...env });
      assert.notEqual(status, 0);
      assert.equal(seen.editor, null, 'nothing may be built');
      assert.match(output, /needs its privacy page/);
    }
  });

  test('stops at something that is not an id of a Google client', () => {
    for (const broken of ['1234567890-abc', `${CLIENT_ID} `, `"${CLIENT_ID}"`, 'GOCSPX-a-secret-pasted-by-mistake', `${CLIENT_ID}\n`]) {
      const { status, output, seen } = build({ GOOGLE_CLIENT_ID_WEB: broken, ...OPERATOR });
      assert.notEqual(status, 0, broken);
      assert.equal(seen.editor, null, 'nothing may be built');
      assert.match(output, /does not look like the id/);
      assert.ok(!output.includes('GOCSPX'), 'what was pasted is not printed');
    }
  });

  test('fails when the id did not get into the start page, got into another app, or the page is missing', () => {
    const env = { GOOGLE_CLIENT_ID_WEB: CLIENT_ID, ...OPERATOR };
    assert.match(build(env, { inlinedIn: [] }).output, /is not in the start page/);
    assert.match(build(env, { inlinedIn: ['landing', 'map-corridors'] }).output, /in an app that never signs in/);
    const noPage = build(env, { withPage: false });
    assert.notEqual(noPage.status, 0);
    assert.match(noPage.output, /privacy\.html is missing/);
  });
});
