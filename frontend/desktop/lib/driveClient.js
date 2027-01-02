// Which Google client the Windows app signs in with, and where Google is.
//
// The client id and its "secret" are not in the repository. The build writes them
// from the environment into `googleClient.generated.json` next to this file
// (scripts/write-desktop-google-client.mjs); a build without them has no such file
// and the app then has no sign-in at all. Google itself says the secret of a desktop
// app cannot be kept secret (developers.google.com/identity/protocols/oauth2/native-app,
// read 2027-01-01); it still does not belong in git.

const fs = require('fs');
const path = require('path');

const GENERATED_FILE = 'googleClient.generated.json';
const CLIENT_ID = /^[0-9]+-[a-z0-9]+\.apps\.googleusercontent\.com$/;
// Google's secrets are letters, digits, `-` and `_`. Nothing that could end a header or a form field.
const CLIENT_SECRET = /^[A-Za-z0-9_-]{8,200}$/;

/** The only permission the app asks for: files it has made itself. */
const DRIVE_FILE_SCOPE = 'https://www.googleapis.com/auth/drive.file';

/** Google's addresses, as documented for desktop apps and for the Drive API. */
const GOOGLE = Object.freeze({
  auth: 'https://accounts.google.com/o/oauth2/v2/auth',
  token: 'https://oauth2.googleapis.com/token',
  revoke: 'https://oauth2.googleapis.com/revoke',
  api: 'https://www.googleapis.com',
});

/** `{ clientId, clientSecret }` when `value` is a usable client, else null. */
function asDriveClient(value) {
  const { clientId, clientSecret } = typeof value === 'object' && value !== null ? value : {};
  if (typeof clientId !== 'string' || !CLIENT_ID.test(clientId)) return null;
  if (typeof clientSecret !== 'string' || !CLIENT_SECRET.test(clientSecret)) return null;
  return { clientId, clientSecret };
}

/**
 * The client this build was given, or null: then the app shows no sign-in.
 * A missing or damaged file is the same as none, and never an error for the user.
 */
function readDriveClient(dir = __dirname, readFile = fs.readFileSync) {
  try {
    return asDriveClient(JSON.parse(readFile(path.join(dir, GENERATED_FILE), 'utf8')));
  } catch {
    return null;
  }
}

/**
 * Addresses of a stand-in for Google, for the tests of the app: `address` must be
 * `http://127.0.0.1:<port>` and the app must not be a packaged one. An installed app
 * can therefore never be pointed anywhere but to Google, whatever its environment says.
 * Returns null when it is not allowed or not asked for.
 */
function standInEndpoints(address, isPackaged) {
  if (isPackaged || typeof address !== 'string' || !/^http:\/\/127\.0\.0\.1:[0-9]{2,5}$/.test(address)) return null;
  return Object.freeze({ auth: `${address}/o/oauth2/v2/auth`, token: `${address}/token`, revoke: `${address}/revoke`, api: address });
}

module.exports = { GENERATED_FILE, DRIVE_FILE_SCOPE, GOOGLE, asDriveClient, readDriveClient, standInEndpoints };
