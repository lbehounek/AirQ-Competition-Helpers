/**
 * Address of MapLibre's worker in this build.
 *
 * MapLibre GL v6 ships as three ES modules (entry, shared, worker) and locates the
 * worker at RUNTIME with `new URL('./maplibre-gl-worker.mjs', import.meta.url)`.
 * That string is constructed, never statically imported, so the bundler cannot see
 * it and never emits the file. In dev it still resolves out of node_modules, which
 * is why this only ever broke in a built deployment.
 *
 * `?worker&url` makes the dependency explicit: Vite bundles the worker together
 * with the shared chunk it imports, emits it as a hashed asset and hands back its
 * final URL, resolved against the build `base`. In the desktop build that is an
 * `app://map-corridors/` address, which the CSP of desktop/main.js allows
 * (`worker-src 'self'`).
 */
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'

export default workerUrl
