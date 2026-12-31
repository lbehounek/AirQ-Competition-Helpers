// What more than one test of the built web needs.
import { expect, type BrowserContext, type Page } from '@playwright/test'
import { button } from '../../map-corridors/e2e/support/drawing'

const BLANK_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
)

/** Answer everything outside with a blank picture and keep the tours away. Returns what was asked for. */
export async function prepare(context: BrowserContext, baseURL: string): Promise<URL[]> {
  const outside: URL[] = []
  await context.route((url) => /^https?:$/.test(url.protocol) && url.origin !== new URL(baseURL).origin, (route) => {
    outside.push(new URL(route.request().url()))
    return route.fulfill({ contentType: 'image/png', headers: { 'access-control-allow-origin': '*' }, body: BLANK_PNG })
  })
  await context.addInitScript(() => {
    for (const key of ['airq.mapCorridors.onboarding.v3', 'airq.photoHelper.onboarding.v1']) window.localStorage.setItem(key, 'e2e')
    window.localStorage.setItem('app-locale', 'cz')
  })
  return outside
}

/** Create a competition on the start page; ends on its empty map. */
export async function createCompetition(page: Page): Promise<string> {
  await page.goto('/')
  await page.getByRole('textbox').fill('Kreslení 2026')
  await button(page, 'Začít tratí').click()
  await page.waitForURL((url) => url.pathname === '/map-corridors/')
  await expect(page.getByTestId('empty-map')).toBeVisible()
  return new URL(page.url()).searchParams.get('competitionId')!
}
