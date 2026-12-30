// Which file on disk an `app://<app>/…` address means. Extracted from `main.js`
// so that the path rules can be tested on real directories without Electron.

const fs = require('node:fs');
const path = require('node:path');

/**
 * The built React apps the window shows: address → folder, which is
 * `frontend/<folder>/dist` in development and `resources/<folder>` when packaged
 * (`build.extraResources` in package.json). The start page is `landing`, the very
 * page the web has; its address stays `home`, because the apps and the menu ask
 * for it by that name.
 */
const APP_FOLDERS = {
  home: 'landing',
  'photo-helper': 'photo-helper',
  'map-corridors': 'map-corridors',
};

/**
 * Folders of an app that hold only files, so an address in them is never a route.
 * - `assets`: Vite's content-hashed bundles. A missing one means a stale cached
 *   index.html asks for a file a later build renamed. Handing it index.html would
 *   answer a <script src> with HTML and a 200, and the page would die on
 *   "Unexpected token '<'", far from the cause.
 * - `course-data`: map data of course drawing. The app has to tell "not there" from
 *   data, and says so to the user (2026-12-30).
 */
const FILE_FOLDERS = ['assets', 'course-data'];

/**
 * Resolve an `app://` address to an absolute path on disk.
 *
 * Returns null, which the caller answers with a 404, for an unknown app and for a
 * missing file in one of the FILE_FOLDERS. Every other miss gets that app's
 * index.html, so client-side routes keep working.
 *
 * @param {string} requestUrl the full `app://…` address
 * @param {{ resourcePath: string, isDev: boolean }} where
 * @returns {string|null}
 */
function resolveAppUrl(requestUrl, { resourcePath, isDev }) {
  const url = decodeURIComponent(requestUrl.replace('app://', '').split(/[?#]/)[0]);
  const slash = url.indexOf('/');
  const appName = url.slice(0, slash);
  if (slash < 0 || !Object.hasOwn(APP_FOLDERS, appName)) return null;

  const baseDir = path.resolve(resourcePath, APP_FOLDERS[appName], isDev ? 'dist' : '.');
  const indexHtml = path.join(baseDir, 'index.html');
  const filePath = path.resolve(path.join(baseDir, url.slice(slash + 1)));

  // Path traversal protection: nothing outside the app's own folder is served.
  // `app://home/` alone is the folder itself, and that is the start page too.
  if (!filePath.startsWith(baseDir + path.sep)) return indexHtml;

  if (fs.statSync(filePath, { throwIfNoEntry: false })?.isFile()) return filePath;
  return FILE_FOLDERS.some((folder) => url.startsWith(`${appName}/${folder}/`)) ? null : indexHtml;
}

module.exports = { APP_FOLDERS, resolveAppUrl };
