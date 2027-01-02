import fs from 'node:fs'
import path from 'node:path'
import { test, expect, type BrowserContext, type Page } from '@playwright/test'
import { button, clickMap, drawFourPoints, map, row } from '../../map-corridors/e2e/support/drawing'

// The map of Mapy.com under the course, on the built web bundle (2026-12-31). The bundle has to
// be built with the made-up key below; every request for a tile is answered here, so nothing is
// asked from the real service.

const KEY = 'made-up-key-for-browser-tests'
const BLANK_PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64')

const ASSETS = path.resolve(import.meta.dirname, '../../..', process.env.WEB_OUT ?? 'public', 'map-corridors/assets')
const hasKey = () => fs.readdirSync(ASSETS).some((name) => name.endsWith('.js') && fs.readFileSync(path.join(ASSETS, name), 'utf8').includes(KEY))

test.beforeEach(() => {
  // In CI a missing key must not pass as "skipped".
  test.skip(!process.env.CI && !hasKey(), `build the bundle with MAPYCZ_TOKEN_WEB=${KEY}`)
})

/** Answer everything outside and keep the tours away. Returns the hosts of the tiles in the order they were asked for. */
async function prepare(context: BrowserContext, baseURL: string): Promise<string[]> {
  const tiles: string[] = []
  await context.route((url) => /^https?:$/.test(url.protocol) && url.origin !== new URL(baseURL).origin, (route) => {
    const { hostname } = new URL(route.request().url())
    if (/mapy|arcgis|mapbox/.test(hostname)) tiles.push(hostname)
    return route.fulfill({ contentType: 'image/png', headers: { 'access-control-allow-origin': '*' }, body: BLANK_PNG })
  })
  await context.addInitScript(() => {
    for (const key of ['airq.mapCorridors.onboarding.v3', 'airq.photoHelper.onboarding.v1']) window.localStorage.setItem(key, 'e2e')
    window.localStorage.setItem('app-locale', 'cz')
  })
  return tiles
}

/** Create a competition on the start page; ends on its empty map. */
async function createCompetition(page: Page): Promise<string> {
  await page.goto('/')
  await page.getByRole('textbox').fill('Podklad 2026')
  await button(page, 'Začít tratí').click()
  await page.waitForURL((url) => url.pathname === '/map-corridors/')
  await expect(page.getByTestId('empty-map')).toBeVisible()
  return new URL(page.url()).searchParams.get('competitionId')!
}

interface Watched { styles: number; framesWithoutCourse: number; frames: number }

/**
 * Count from now on how often the map is given a style, and the frames in which the line of the
 * course is not on it. The map belongs to React and is not reachable from the page, so it is
 * looked up in what React keeps beside its element. False when it was not found.
 */
const watchMap = (page: Page) => page.evaluate(() => {
  interface Node { memoizedState: unknown; alternate: Node | null; return: Node | null }
  interface GlMap { setStyle: (...args: unknown[]) => unknown; getLayer: (id: string) => unknown }
  const box = [...document.querySelectorAll('.maplibregl-map')].at(-1)! as unknown as Record<string, Node>
  let found: GlMap | null = null
  /** The map in what one component keeps: it is in a state or in a ref, itself or wrapped. */
  const mapIn = (node: Node | null): GlMap | null => {
    let hook = node?.memoizedState as { memoizedState?: any; next?: unknown } | null | undefined
    while (hook && typeof hook === 'object' && 'next' in hook) {
      for (const kept of [hook.memoizedState, hook.memoizedState?.current]) {
        const made = kept?._map ?? kept?.map?._map ?? kept?.getMap?.()
        if (made?.setStyle) return made as GlMap
      }
      hook = hook.next as typeof hook
    }
    return null
  }
  // The element may still point to the version of the component before the last one.
  for (let node: Node | null = box[Object.keys(box).find((key) => key.startsWith('__reactFiber'))!]; node && !found; node = node.return) found = mapIn(node) ?? mapIn(node.alternate)
  if (!found) return false
  const glMap: GlMap = found, seen: Watched = { styles: 0, framesWithoutCourse: 0, frames: 0 }
  Object.assign(window, { watched: seen })
  const setStyle = glMap.setStyle.bind(glMap)
  glMap.setStyle = (...args) => { seen.styles += 1; return setStyle(...args) }
  const look = () => {
    seen.frames += 1
    if (!glMap.getLayer('course-line')) seen.framesWithoutCourse += 1
    requestAnimationFrame(look)
  }
  look()
  return true
})
const watched = (page: Page) => page.evaluate(() => (window as unknown as { watched: Watched }).watched)

// Every render gave the map a new style: the course, the airspace and the photos blinked out at
// every click, and in one frame of ten while a point was dragged.
test('the course stays on the map of Mapy.com through clicks, a drag and other changes', async ({ page, context, baseURL }) => {
  const tiles = await prepare(context, baseURL!)
  await createCompetition(page)
  await drawFourPoints(page)
  expect(tiles).toContain('api.mapy.com')
  expect(await watchMap(page)).toBe(true)

  await test.step('clicks', async () => {
    await clickMap(page, 0.85, 0.4)
    await expect(row(page, 'TP 3 → FP')).toBeVisible()
    await clickMap(page, 0.9, 0.6)
    await expect(row(page, 'TP 4 → FP')).toBeVisible()
    await row(page, 'TP 1 → TP 2').click()
  })
  await test.step('a drag', async () => {
    const point = map(page).locator('.maplibregl-marker').filter({ hasText: 'TP 2' }).first()
    const before = (await point.boundingBox())!
    const [x, y] = [before.x + before.width / 2, before.y + before.height / 2]
    await page.mouse.move(x, y)
    await page.mouse.down()
    for (let i = 1; i <= 20; i += 1) await page.mouse.move(x + 3 * i, y + 2 * i)
    await page.mouse.up()
    await expect.poll(async () => (await point.boundingBox())!.x - before.x).toBeGreaterThan(40)
  })
  await test.step('a window of another size, and undo', async () => {
    await page.setViewportSize({ width: 1100, height: 700 })
    await button(page, /^Zpět:/).click()
    await page.waitForTimeout(1000)
  })
  const { styles, framesWithoutCourse, frames } = await watched(page)
  expect(frames).toBeGreaterThan(20)
  expect({ styles, framesWithoutCourse }).toEqual({ styles: 0, framesWithoutCourse: 0 })
})

// The key was read after the first render: 18 tiles of the Esri map were loaded at every opening.
test('no other map is loaded first, on either of the two maps', async ({ page, context, baseURL }) => {
  const tiles = await prepare(context, baseURL!)
  await createCompetition(page)
  await expect(page.getByRole('link', { name: 'Mapy.com' })).toBeVisible()
  await expect.poll(() => tiles.length).toBeGreaterThan(0)
  await button(page.getByTestId('empty-map'), 'Nakreslit trať').click()
  const before = tiles.length
  await map(page).locator('canvas').waitFor()
  await expect.poll(() => tiles.length).toBeGreaterThan(before)
  await page.reload()
  await expect(page.getByRole('link', { name: 'Mapy.com' })).toBeVisible()
  expect(new Set(tiles)).toEqual(new Set(['api.mapy.com']))
})

/** Write another map into the stored session of a competition, as an older version of the app left it. */
const store = (page: Page, id: string, mapStyleId: string) => page.evaluate(async ([competition, style]) => {
  let dir = await navigator.storage.getDirectory()
  for (const part of ['competitions', competition, 'corridors']) dir = await dir.getDirectoryHandle(part)
  const file = await dir.getFileHandle('session.json')
  const session = JSON.parse(await (await file.getFile()).text())
  const writing = await file.createWritable()
  await writing.write(JSON.stringify({ ...session, mapStyleId: style }))
  await writing.close()
}, [id, mapStyleId])
const storedStyle = (page: Page, id: string) => page.evaluate(async (competition) => {
  let dir = await navigator.storage.getDirectory()
  for (const part of ['competitions', competition, 'corridors']) dir = await dir.getDirectoryHandle(part)
  return JSON.parse(await (await (await dir.getFileHandle('session.json')).getFile()).text()).mapStyleId
}, id)

// `mapbox-streets` was the default of every older competition, and it never worked on the web.
for (const [stored, host] of [['mapbox-streets', 'api.mapy.com'], ['esri-streets', 'server.arcgisonline.com']]) {
  test(`a competition with ${stored} stored opens on ${host}, and keeps what is stored`, async ({ page, context, baseURL }) => {
    const tiles = await prepare(context, baseURL!)
    const id = await createCompetition(page)
    // A choice of the user, so that there is a stored session.
    await page.getByRole('button', { name: /^Satelit/ }).first().click()
    await expect.poll(() => storedStyle(page, id).catch(() => null)).toBe('mapy-aerial')
    await page.goto('/')
    await store(page, id, stored)
    tiles.length = 0
    await page.goto(`/map-corridors/?competitionId=${id}`)
    await expect(page.getByTestId('empty-map')).toBeVisible()
    await expect.poll(() => tiles.length).toBeGreaterThan(0)
    await page.waitForTimeout(1000)
    expect(new Set(tiles)).toEqual(new Set([host]))
    expect(await storedStyle(page, id)).toBe(stored)
  })
}
