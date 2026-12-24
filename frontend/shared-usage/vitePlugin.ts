// Puts the statistics tag into the WEB build of the three apps. Imported by path
// from each `vite.config.ts` (like ../vite.chunks.ts), so that Vite bundles it
// into the config instead of asking Node to load TypeScript from a package.
// scripts/check-web-bundle.mjs loads it with plain Node as well, to compare a
// bundle with the very tag and script made here.
//
// Everything here ends up in files any visitor can read. Do not add an HTML
// comment, an attribute or a file name that explains the tag; the reasons are in
// docs/architecture/web-statistics-design.md.

import { readFileSync } from 'node:fs'
import path from 'node:path'
import type { Plugin } from 'vite'

/** Our website id. Public by nature: it is in every page. */
export const SITE_ID = '14ebe072-298f-4936-93b9-7978c2c74170'

/**
 * Exactly what the pages carry; the tests of the built bundle compare with it.
 * `data-gpc` makes the page script send nothing when the browser signals Global
 * Privacy Control (owner's decision of 2026-12-24).
 */
export const PAGE_TAG = `<script defer src="/t.js" data-id="${SITE_ID}" data-gpc></script>`

/**
 * Where the page script sends its reports: relay/a.php on our own PHP hosting.
 * Firebase Hosting serves only files, so it cannot be an address of the web itself.
 */
export const REPORT_ADDRESS = 'https://behounek.it/a.php'

/** Copied unchanged from our statistics repository; see vendor/README.md. */
export const VENDORED_SCRIPT = path.resolve(import.meta.dirname, 'vendor/t.js')

/**
 * The only differences between the vendored script and the shipped one, as
 * `[original, replacement]`. Made here and not in the script's own repository,
 * because that script serves other sites, which have their relay at `/c.php` and
 * want the query string.
 */
const CHANGES = [
  ['"/c.php"', JSON.stringify(REPORT_ADDRESS)],
  // The reported page address without its query string, in which the apps carry the
  // competition id. The relay would remove it, but this way no report leaves the
  // browser with it. The script still compares the full address to notice a new page.
  ['u:t.location.pathname+t.location.search', 'u:t.location.pathname'],
] as const

/**
 * The page script as shipped. Throws unless each original occurs exactly once, so
 * that a new version of the vendored script fails the build instead of quietly
 * reporting to a wrong address or sending the competition id.
 */
export function pageScript(vendored = readFileSync(VENDORED_SCRIPT, 'utf8')): string {
  return CHANGES.reduce((script, [original, replacement]) => {
    const parts = script.split(original)
    if (parts.length !== 2) throw new Error(`the page script has ${parts.length - 1}x ${original}, expected once`)
    return parts.join(replacement)
  }, vendored)
}

interface Options {
  /** True for the Electron build, which gets neither the tag nor the script. */
  isDesktop: boolean
  /**
   * True for the one app served from the site root. The script has to be at
   * `/t.js`, and only that app's output is copied to the root.
   */
  ownsSiteRoot?: boolean
}

/**
 * Vite plugin adding the tag to `index.html`, before the app's own script so
 * that the sender exists when the app starts (deferred and module scripts run in
 * document order). Builds only: a dev server must not send anything. Neither must
 * `vite preview`, which serves a finished build, so it is refused the script.
 */
export function pageTag({ isDesktop, ownsSiteRoot = false }: Options): Plugin | null {
  if (isDesktop) return null
  return {
    name: 'airq:page-tag',
    apply: (_config, { command, isPreview }) => command === 'build' || isPreview === true,
    transformIndexHtml: {
      // Last, so that Vite does not try to resolve /t.js as one of its modules.
      order: 'post',
      handler: (html) => {
        const tagged = html.replace('<script', () => `${PAGE_TAG}\n    <script`)
        if (tagged === html) throw new Error('index.html has no script to put the page tag before')
        return tagged
      },
    },
    generateBundle() {
      if (ownsSiteRoot) this.emitFile({ type: 'asset', fileName: 't.js', source: pageScript() })
    },
    configurePreviewServer(server) {
      server.middlewares.use('/t.js', (_request, response) => {
        response.statusCode = 404
        response.end()
      })
    },
  }
}
