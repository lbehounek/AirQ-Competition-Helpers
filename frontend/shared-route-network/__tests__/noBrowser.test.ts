// The model is used while the page draws, in tests, and one day perhaps in a worker. So it
// may need neither a browser nor React nor a map, and no other package but the disciplines:
// shared-route-core reads its declared legs from here, so the other way round is a circle.

import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const SRC = join(import.meta.dirname, '../src')
const FILES = readdirSync(SRC, { recursive: true, encoding: 'utf-8' }).filter((file) => file.endsWith('.ts'))

describe('the package needs no browser', () => {
  it.each(FILES)('%s', (file) => {
    const code = readFileSync(join(SRC, file), 'utf-8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1')
    expect(code).not.toMatch(/\b(window|document|navigator|localStorage|fetch|DOMParser|electronAPI)\s*[.(?[]/)
    const imported = [...code.matchAll(/from '([^'.][^']*)'/g)].map(([, name]) => name)
    expect(imported.filter((name) => name !== '@airq/shared-discipline' && name !== 'geojson')).toEqual([])
  })
  it('really looks at the sources', () => { expect(FILES.length).toBeGreaterThan(15) })
})
