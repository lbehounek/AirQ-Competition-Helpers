/**
 * Which key of Mapy.com gets into a build (2026-12-30). A wrong one would show no error:
 * the maps load, for the credits of a key that is not restricted to that address.
 *
 * Run: node --test scripts/*.test.mjs (also in .github/workflows/test.yml).
 * The REAL build-web.sh runs in a throwaway copy with a stub `pnpm` first on PATH, which
 * notes what the build would see and makes a minimal output.
 */

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { REPO_ROOT } from './hosting-config.mjs';
import { requireFromFirebaseTools } from './serve-web.mjs';
import { filesWithKey } from './check-map-key.mjs';

const { parse } = requireFromFirebaseTools('yaml');
const WEB_KEY = `web-${'a'.repeat(30)}`;
const OTHER_KEY = `other-${'b'.repeat(30)}`;

/**
 * Run build-web.sh; returns its status, output and the map keys two of the apps were built
 * with. The apps named in `inlinedIn` write the key they see into their script, as Vite does.
 */
function build(env, inlinedIn = ['map-corridors']) {
  const root = mkdtempSync(join(tmpdir(), 'build-web-'));
  const bin = join(root, 'bin');
  for (const dir of [bin, join(root, 'scripts')]) mkdirSync(dir);
  cpSync(join(REPO_ROOT, 'scripts/build-web.sh'), join(root, 'scripts/build-web.sh'));
  cpSync(join(REPO_ROOT, 'scripts/check-map-key.mjs'), join(root, 'scripts/check-map-key.mjs'));
  writeFileSync(join(root, 'scripts/check-web-bundle.mjs'), '');
  // Arguments: --dir frontend --filter @airq/<app> build
  writeFileSync(join(bin, 'pnpm'), `#!/bin/sh
app="\${4#@airq/}"
mkdir -p "frontend/$app/dist/assets"
echo x > "frontend/$app/dist/assets/maplibre-gl-worker-x.js"
env | grep -E 'MAPYCZ|MAPBOX|MAPTILER' | sort > "$app.env"
if echo ' ${inlinedIn.join(' ')} ' | grep -q " $app "; then echo "key='$STUB_KEY'" > "frontend/$app/dist/assets/index-x.js"; fi
`, { mode: 0o755 });
  const { status, stdout, stderr } = spawnSync('bash', ['scripts/build-web.sh'], {
    cwd: root,
    env: { PATH: `${bin}:${process.env.PATH}`, WEB_OUT: 'out', STUB_KEY: env.MAPYCZ_TOKEN_WEB ?? '', ...env },
    encoding: 'utf8',
  });
  const seenBy = (app) => {
    const file = join(root, `${app}.env`);
    return existsSync(file) ? readFileSync(file, 'utf8') : null;
  };
  return { status, output: stdout + stderr, seen: seenBy('map-corridors'), seenByEditor: seenBy('photo-helper') };
}

describe('the web build', () => {
  test('takes the key from its own variable and never prints it', () => {
    const { status, output, seen, seenByEditor } = build({ MAPYCZ_TOKEN_WEB: WEB_KEY });
    assert.equal(status, 0, output);
    assert.ok(!seenByEditor.includes(WEB_KEY), 'an app without maps does not get it');
    assert.equal(seen, `VITE_MAPBOX_TOKEN=\nVITE_MAPTILER_KEY=\nVITE_MAPYCZ_TOKEN=${WEB_KEY}\n`);
    assert.ok(!output.includes(WEB_KEY));
    assert.match(output, /key of the web: set/);
    assert.match(output, /in the map tool: yes \(map-corridors\/assets\/index-x\.js\)/);
    assert.match(output, /anywhere else: no/);
  });
  // Review of 2026-12-31: "set" spoke of the shell, not of the files that get published.
  test('fails when the key did not get into the map tool, or got anywhere else', () => {
    const missing = build({ MAPYCZ_TOKEN_WEB: WEB_KEY }, []);
    assert.notEqual(missing.status, 0);
    assert.match(missing.output, /in the map tool: no/);
    const elsewhere = build({ MAPYCZ_TOKEN_WEB: WEB_KEY }, ['map-corridors', 'photo-helper']);
    assert.notEqual(elsewhere.status, 0);
    assert.match(elsewhere.output, /anywhere else: yes \(photo-helper\/assets\/index-x\.js\)/);
    for (const { output } of [missing, elsewhere]) assert.ok(!output.includes(WEB_KEY));
  });
  test('works without one', () => {
    const { status, output, seen } = build({});
    assert.equal(status, 0, output);
    assert.match(seen, /^VITE_MAPYCZ_TOKEN=$/m);
    assert.match(output, /not set, the maps will be those of Esri/);
  });
  test('does not take a key that was set for desktop work', () => {
    const { seen } = build({ VITE_MAPYCZ_TOKEN: OTHER_KEY, MAPYCZ_TOKEN_WINDOWS: OTHER_KEY, VITE_MAPBOX_TOKEN: OTHER_KEY });
    assert.match(seen, /^VITE_MAPYCZ_TOKEN=$/m);
    assert.match(seen, /^VITE_MAPBOX_TOKEN=$/m);
  });
  test('stops at a key with something pasted along, without printing it', () => {
    for (const broken of [`${WEB_KEY}\n`, ` ${WEB_KEY}`, `"${WEB_KEY}"`, 'short']) {
      const { status, output, seen } = build({ MAPYCZ_TOKEN_WEB: broken });
      assert.notEqual(status, 0);
      assert.equal(seen, null, 'nothing may be built');
      assert.match(output, /does not look like a key/);
      assert.ok(!output.includes(broken.trim()));
    }
  });
});

test('the key is found in any kind of file, but only a script of the map tool is the right place', () => {
  const root = mkdtempSync(join(tmpdir(), 'map-key-'));
  for (const dir of ['map-corridors/assets', 'photo-helper']) mkdirSync(join(root, dir), { recursive: true });
  const write = (name, bytes) => writeFileSync(join(root, name), bytes);
  write('map-corridors/assets/index-1.js', `const k="${WEB_KEY}"`);
  write('map-corridors/assets/index-1.js.map', WEB_KEY);
  write('photo-helper/data.bin', Buffer.concat([Buffer.from([0xff, 0, 0xfe]), Buffer.from(WEB_KEY)]));
  write('index.html', WEB_KEY.slice(0, -1));
  assert.deepEqual(filesWithKey(root, WEB_KEY), {
    expected: ['map-corridors/assets/index-1.js'], elsewhere: ['map-corridors/assets/index-1.js.map', 'photo-helper/data.bin'],
  });
  assert.throws(() => filesWithKey(root, ''), /no key/);
});

describe('the workflows', () => {
  const files = readdirSync(join(REPO_ROOT, '.github/workflows')).map((name) => ({
    name, text: readFileSync(join(REPO_ROOT, '.github/workflows', name), 'utf8'),
  }));

  test('only the Windows build of the map tool gets the Windows key', () => {
    const uses = files.filter(({ text }) => text.includes('MAPYCZ_TOKEN_WINDOWS'));
    assert.deepEqual(uses.map(({ name }) => name), ['build-desktop.yml']);
    const steps = Object.values(parse(uses[0].text).jobs).flatMap((job) => job.steps ?? []);
    const withKey = steps.filter((step) => JSON.stringify(step).includes('MAPYCZ_TOKEN'));
    const [builds, others] = [true, false].map((isBuild) => withKey.filter(({ run }) => isBuild === (run === 'pnpm --filter @airq/map-corridors build')));
    assert.deepEqual(builds.map(({ env }) => env.VITE_MAPYCZ_TOKEN), ['${{ secrets.MAPYCZ_TOKEN_WINDOWS }}']);
    // The only other step learns whether there is a key, not the key.
    assert.deepEqual(others.map(({ env }) => env), [{ HAS_KEY: "${{ secrets.MAPYCZ_TOKEN_WINDOWS != '' }}" }]);
  });
  // 2026-12-31: the release notes promised Mapy.com, and the release was built without a key.
  test('a Windows release without a key warns and goes on', () => {
    const { text } = files.find(({ name }) => name === 'build-desktop.yml');
    const step = Object.values(parse(text).jobs).flatMap((job) => job.steps ?? []).find(({ env }) => env?.HAS_KEY);
    assert.equal(step.if, "startsWith(github.ref, 'refs/tags/desktop-v')");
    const summary = join(mkdtempSync(join(tmpdir(), 'release-key-')), 'summary.md');
    /** Run the step as GitHub does; returns what it printed and wrote on the page of the run. */
    const run = (hasKey) => {
      writeFileSync(summary, '');
      const { status, stdout } = spawnSync('bash', ['-e', '-c', step.run], { env: { PATH: process.env.PATH, HAS_KEY: hasKey, GITHUB_STEP_SUMMARY: summary }, encoding: 'utf8' });
      return { status, stdout, page: readFileSync(summary, 'utf8') };
    };
    const without = run('false');
    assert.equal(without.status, 0);
    assert.match(without.stdout, /^::warning title=[^\n]*::[^\n]*ESRI/m);
    assert.match(without.page, /^> \[!WARNING\]\n> [^\n]*ESRI/);
    const withKey = run('true');
    assert.equal(withKey.status, 0);
    assert.doesNotMatch(withKey.stdout, /::warning/);
    assert.equal(withKey.page, '');
  });
  test('the packed Windows app is checked for the map data', () => {
    const { text } = files.find(({ name }) => name === 'build-desktop.yml');
    assert.match(text, /node \.\.\/\.\.\/scripts\/fetch-course-data\.mjs --check dist\/win-unpacked\/resources\/map-corridors\/course-data\n\s+if \(\$LASTEXITCODE -ne 0\)/);
  });
});
