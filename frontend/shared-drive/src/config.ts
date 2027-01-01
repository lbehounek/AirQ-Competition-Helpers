/**
 * The one place that knows the Google client of the web and the addresses of Google.
 *
 * The client id is public by nature (it is in every page that signs in), but it is not in
 * the repository: the build puts it in from `GOOGLE_CLIENT_ID_WEB` (scripts/build-web.sh).
 * A build without it has no sign-in at all: no button, no text, no request. That is also
 * how the feature is switched off.
 */

/** What a Google client id looks like. Anything else counts as "not set". */
const CLIENT_ID = /^[0-9]+-[a-z0-9]+\.apps\.googleusercontent\.com$/;

/** The id the build was given, or null. */
export function webClientId(env: Record<string, unknown> = import.meta.env ?? {}): string | null {
  const id = env.VITE_GOOGLE_CLIENT_ID_WEB;
  return typeof id === 'string' && CLIENT_ID.test(id) ? id : null;
}

/** The only permission the app asks for: files it has made itself. */
export const DRIVE_FILE_SCOPE = 'https://www.googleapis.com/auth/drive.file';

export interface GoogleAddresses {
  /** Google's own library for signing in on a web page. */
  library: string;
  /** The Drive API, `/drive/v3` and `/upload/drive/v3` below it. */
  api: string;
}

export const GOOGLE: GoogleAddresses = {
  library: 'https://accounts.google.com/gsi/client',
  api: 'https://www.googleapis.com',
};
