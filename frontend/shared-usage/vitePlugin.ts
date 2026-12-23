// Puts the statistics tag into the WEB build of the three apps. Imported by path
// from each `vite.config.ts` (like ../vite.chunks.ts), so that Vite bundles it
// into the config instead of asking Node to load TypeScript from a package.
//
// Everything here ends up in files any visitor can read. Do not add an HTML
// comment, an attribute or a file name that explains the tag; the reasons are in
// docs/architecture/web-statistics-design.md.

import { readFileSync } from 'node:fs'
import path from 'node:path'
import type { Plugin } from 'vite'

/** Our website id. Public by nature: it is in every page. */
export const SITE_ID = '14ebe072-298f-4936-93b9-7978c2c74170'

/** Exactly what the pages carry; the tests of the built bundle compare with it. */
export const PAGE_TAG = `<script defer src="/t.js" data-id="${SITE_ID}"></script>`

/** Copied unchanged from our statistics repository; see vendor/README.md. */
export const PAGE_SCRIPT = path.resolve(__dirname, 'vendor/t.js')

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
 * document order). Builds only: a dev server must not send anything.
 */
export function pageTag({ isDesktop, ownsSiteRoot = false }: Options): Plugin | null {
  if (isDesktop) return null
  return {
    name: 'airq:page-tag',
    apply: 'build',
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
      if (ownsSiteRoot) this.emitFile({ type: 'asset', fileName: 't.js', source: readFileSync(PAGE_SCRIPT) })
    },
  }
}
