// Puts the map data of course drawing beside the app. Which version belongs to this
// source is in course-data.json; the `build` script downloads it before Vite starts
// (scripts/fetch-course-data.mjs). Not in `public/`, because Vite would ship everything
// there, also the versions of earlier builds left on the machine.

import { cpSync, existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import type { Connect, Plugin } from 'vite'

import { DATA_DIR, directoryProblems, isDataFile, publishedManifest, readManifest, type CourseDataManifest } from '../../scripts/fetch-course-data.mjs'

/** The directory of the data beside the app. Hosting, the Windows app and the checks know it by this name. */
const FOLDER = 'course-data'

/**
 * Address of the data of one version, without a slash at its end. THE place to change when
 * they move to another host; `writeBundle` below then has nothing to copy.
 */
const courseDataUrl = (base: string, version: string) => `${base}${FOLDER}/${version}`

/**
 * Answers for the files of one version in `dir`, and with a real 404 for everything else
 * under the folder. Vite itself would answer with index.html and 200.
 */
const serveFrom = (dir: string, version: string, onMissing: () => void): Connect.NextHandleFunction => (request, response) => {
  // Connect has already cut off the folder: "/<version>/road/71_250.bin".
  const [, asked, ...rest] = (request.url ?? '').split(/[?#]/)[0].split('/')
  const name = rest.join('/')
  // Only names of a known shape get to the disk, so there is no way out of `dir`.
  const file = asked === version && isDataFile(name) ? path.join(dir, name) : null
  response.setHeader('Cache-Control', 'no-cache')
  if (!file || !existsSync(file)) {
    if (!existsSync(dir)) onMissing()
    response.statusCode = 404
    response.setHeader('Content-Type', 'text/plain')
    response.end('Not Found')
    return
  }
  response.setHeader('Content-Type', name.endsWith('.json') ? 'application/json' : name.endsWith('.txt') ? 'text/plain; charset=utf-8' : 'application/octet-stream')
  response.end(readFileSync(file))
}

/** Other data than those of the repository, for tests. */
interface Options { manifest?: CourseDataManifest | null; dataDir?: string }

/**
 * Vite plugin with three jobs:
 *  - the app gets `import.meta.env.COURSE_DATA_URL` and `import.meta.env.COURSE_DATA_VERSION`;
 *  - the dev server and `vite preview` serve the data, with a 404 for what is missing;
 *  - a build copies the one version of the manifest into its output, or fails without it.
 *    The dev server starts without the data, because everything but drawing works.
 */
export function courseData({ manifest = readManifest(), dataDir = DATA_DIR }: Options = {}): Plugin {
  // Until something is published the address leads nowhere, and the app says that data are missing.
  const version = manifest?.version ?? 'unpublished'
  const source = path.join(dataDir, version)
  let isBuild = false

  /** Serve `dir` under the base of the server; relative (`./`) for the Windows app means the root. */
  const mount = (server: { middlewares: Connect.Server; config: { base: string; logger: { warnOnce: (text: string) => void } } }, dir: string) => {
    const base = new URL(server.config.base, 'http://localhost/').pathname
    server.middlewares.use(`${base}${FOLDER}`, serveFrom(dir, version, () => server.config.logger.warnOnce(
      `The map data of course drawing are not in ${dir}. Get them with: node scripts/fetch-course-data.mjs`)))
  }

  return {
    name: 'airq:course-data',
    config: (user) => ({
      define: {
        // Without the VITE_ prefix, so that no .env file can point the app elsewhere.
        'import.meta.env.COURSE_DATA_URL': JSON.stringify(courseDataUrl(user.base ?? '/', version)),
        'import.meta.env.COURSE_DATA_VERSION': JSON.stringify(version),
      },
      // Thousands of files that never change while the server runs.
      server: { watch: { ignored: ['**/.course-data/**'] } },
    }),
    configResolved(config) {
      isBuild = config.command === 'build'
    },
    configureServer: (server) => mount(server, source),
    configurePreviewServer: (server) =>
      mount(server, path.resolve(server.config.root, server.config.build.outDir, FOLDER, version)),
    buildStart() {
      if (!isBuild) return
      // Also reached by `vite build` alone, without the download before it.
      const problems = directoryProblems(source, publishedManifest(manifest))
      if (problems.length) throw new Error(`The map data in ${source} cannot be shipped (${problems[0]}). Run: node scripts/fetch-course-data.mjs`)
    },
    writeBundle({ dir }) {
      if (dir) cpSync(source, path.join(dir, FOLDER, version), { recursive: true })
    },
  }
}
