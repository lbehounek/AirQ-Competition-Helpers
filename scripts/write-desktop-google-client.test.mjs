// The Google client of the Windows app comes from the environment of its build and
// from nowhere else (2027-01-01).
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { writeDesktopGoogleClient } from './write-desktop-google-client.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ID = '1234567890-desktopdesk.apps.googleusercontent.com';
const SECRET = 'made-up-secret-for-tests';
const dir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'airq-client-'));
const file = (at) => path.join(at, 'googleClient.generated.json');

test('writes the client the app reads', () => {
  const at = dir();
  assert.deepEqual(writeDesktopGoogleClient({ GOOGLE_DESKTOP_CLIENT_ID: ` ${ID}\n`, GOOGLE_DESKTOP_CLIENT_SECRET: SECRET }, at), { written: true });
  assert.deepEqual(JSON.parse(fs.readFileSync(file(at), 'utf8')), { clientId: ID, clientSecret: SECRET });
});

test('removes a client left over from an earlier build when none is given', () => {
  const at = dir();
  fs.writeFileSync(file(at), '{"clientId":"old"}');
  assert.deepEqual(writeDesktopGoogleClient({}, at), { written: false });
  assert.equal(fs.existsSync(file(at)), false);
  assert.deepEqual(writeDesktopGoogleClient({ GOOGLE_DESKTOP_CLIENT_ID: '', GOOGLE_DESKTOP_CLIENT_SECRET: ' ' }, at), { written: false });
});

test('stops on half a client or a wrong shape, without repeating the value and without writing', () => {
  for (const env of [
    { GOOGLE_DESKTOP_CLIENT_ID: ID },
    { GOOGLE_DESKTOP_CLIENT_SECRET: SECRET },
    { GOOGLE_DESKTOP_CLIENT_ID: 'not-an-id', GOOGLE_DESKTOP_CLIENT_SECRET: SECRET },
    { GOOGLE_DESKTOP_CLIENT_ID: ID, GOOGLE_DESKTOP_CLIENT_SECRET: 'with a space' },
  ]) {
    const at = dir();
    const { problem } = writeDesktopGoogleClient(env, at);
    assert.ok(problem, JSON.stringify(Object.keys(env)));
    for (const value of Object.values(env)) assert.ok(!problem.includes(value));
    assert.equal(fs.existsSync(file(at)), false);
  }
});

test('as a command it prints 1 only when it wrote, and never a value', () => {
  // Run on a copy of the two files it needs, so that the checkout is not written to.
  const at = dir();
  fs.mkdirSync(path.join(at, 'scripts'));
  fs.mkdirSync(path.join(at, 'frontend/desktop/lib'), { recursive: true });
  fs.copyFileSync(path.join(ROOT, 'scripts/write-desktop-google-client.mjs'), path.join(at, 'scripts/write-desktop-google-client.mjs'));
  fs.copyFileSync(path.join(ROOT, 'frontend/desktop/lib/driveClient.js'), path.join(at, 'frontend/desktop/lib/driveClient.js'));
  const run = (env) => spawnSync(process.execPath, [path.join(at, 'scripts/write-desktop-google-client.mjs')], { env: { PATH: process.env.PATH, ...env }, encoding: 'utf8' });

  const none = run({});
  assert.equal(none.status, 0);
  assert.equal(none.stdout, '');
  const both = run({ GOOGLE_DESKTOP_CLIENT_ID: ID, GOOGLE_DESKTOP_CLIENT_SECRET: SECRET });
  assert.equal(both.status, 0);
  assert.equal(both.stdout, '1');
  assert.ok(!(both.stdout + both.stderr).includes(SECRET));
  assert.ok(!(both.stdout + both.stderr).includes(ID));
  const half = run({ GOOGLE_DESKTOP_CLIENT_ID: ID });
  assert.equal(half.status, 1);
  assert.equal(half.stdout, '');
  assert.ok(!half.stderr.includes(ID));
});

test('the written file is ignored by git, and the repository holds none', () => {
  const ignored = execFileSync('git', ['check-ignore', 'frontend/desktop/lib/googleClient.generated.json'], { cwd: ROOT, encoding: 'utf8' }).trim();
  assert.equal(ignored, 'frontend/desktop/lib/googleClient.generated.json');
  assert.equal(execFileSync('git', ['ls-files', 'frontend/desktop/lib/googleClient.generated.json'], { cwd: ROOT, encoding: 'utf8' }), '');
});
