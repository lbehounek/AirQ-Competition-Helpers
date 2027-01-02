#!/usr/bin/env node
// Writes the Google client of the Windows app into the file its main process reads
// (frontend/desktop/lib/googleClient.generated.json), from the environment:
//
//   GOOGLE_DESKTOP_CLIENT_ID      id of the OAuth client of type "Desktop app"
//   GOOGLE_DESKTOP_CLIENT_SECRET  its "secret" (Google itself says a desktop app cannot
//                                 keep one; it still does not belong in git)
//
// Neither is in the repository, and the file is git-ignored. With both unset the file
// is REMOVED, so that a build never ships a client left over from an earlier one, and
// the app then has no sign-in. One without the other, or a value of the wrong shape,
// stops the build. Nothing of either value is ever printed.
//
// Prints `1` when the client was written and nothing otherwise, for the build to set
// VITE_DRIVE_BACKUP by:   VITE_DRIVE_BACKUP="$(node scripts/write-desktop-google-client.mjs)"
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const DESKTOP_LIB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../frontend/desktop/lib');
// The app's own check: what passes here is what the app will accept.
const { GENERATED_FILE, asDriveClient } = require(path.join(DESKTOP_LIB, 'driveClient.js'));

/**
 * Write or remove the file in `dir` as `env` says. Returns `{ written }`, or
 * `{ problem }` with a text that names the variable and never its value.
 */
export function writeDesktopGoogleClient(env, dir = DESKTOP_LIB) {
  const file = path.join(dir, GENERATED_FILE);
  const clientId = (env.GOOGLE_DESKTOP_CLIENT_ID ?? '').trim();
  const clientSecret = (env.GOOGLE_DESKTOP_CLIENT_SECRET ?? '').trim();
  if (!clientId && !clientSecret) {
    fs.rmSync(file, { force: true });
    return { written: false };
  }
  if (!clientId || !clientSecret) {
    return { problem: `${clientId ? 'GOOGLE_DESKTOP_CLIENT_SECRET' : 'GOOGLE_DESKTOP_CLIENT_ID'} is not set, but the other one is: set both or neither.` };
  }
  const client = asDriveClient({ clientId, clientSecret });
  if (!client) {
    return { problem: 'GOOGLE_DESKTOP_CLIENT_ID or GOOGLE_DESKTOP_CLIENT_SECRET does not look like a Google client (id: <digits>-<letters>.apps.googleusercontent.com).' };
  }
  fs.writeFileSync(file, `${JSON.stringify(client)}\n`, { mode: 0o600 });
  return { written: true };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = writeDesktopGoogleClient(process.env);
  if (result.problem) {
    console.error(`write-desktop-google-client: ${result.problem}`);
    process.exit(1);
  }
  console.error(result.written ? 'Google client of the Windows app: written.' : 'Google client of the Windows app: none, the app is built without the sign-in.');
  if (result.written) process.stdout.write('1');
}
