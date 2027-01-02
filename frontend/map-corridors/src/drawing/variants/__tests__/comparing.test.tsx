import { cleanup, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { movePoint } from '@airq/shared-route-network'
import { clickMap, drawn, resetFakeMap } from '../../__tests__/support/fakeMap'
import { button, press, through } from '../../__tests__/support/screen'
import { A, B, C, D } from '../../__tests__/support/smallNetwork'
import { closeDisk, openWithVariants, variant } from './support'

vi.mock('../../../mapEngine', async () => (await import('../../__tests__/support/fakeMap')).fakeMapEngine)

beforeEach(() => { localStorage.clear(); resetFakeMap() })
afterEach(() => { cleanup(); closeDisk(); vi.restoreAllMocks() })

const ROUTE = through([A, B, C]), OTHER = movePoint(ROUTE, 'p1', D)
const TWO = { open: 'a', variants: [variant('a', 'A', ROUTE), variant('b', 'B – po silnici', OTHER)] }
const photo = (id: string, lng: number, lat: number, isMeasured = true) => ({ id, lng, lat, label: id, isMeasured })
/** One beside each of the two courses, behind the first miles, and one of a turning point far away. */
const PHOTOS = [photo('1', 15.155, 50.13), photo('2', 15.1, 50.3), photo('TP', 16, 49, false)]
const cells = (what: string) => within(within(screen.getByRole('table')).getByRole('rowheader', { name: what }).closest('tr')!).getAllByRole('cell').map((cell) => cell.textContent)

describe('the comparison', () => {
  it('has the length, the legs, the rules, the areas and the photos of both', async () => {
    await openWithVariants({ initial: ROUTE, stored: TWO, photos: PHOTOS })
    press('Porovnat')
    expect(screen.getByRole('table')).toHaveAccessibleName('Trať na obrazovce a varianta „B – po silnici“')
    expect(cells('Délka')[0]).toMatch(/km.*NM.*−/)
    expect(cells('Úseky')).toEqual(['2jinak SP → FP', '2jinak SP → FP'])
    expect(cells('Pravidla')).toEqual(['nehlídají se', 'nehlídají se'])
    await waitFor(() => expect(cells('Prostory')[0]).toMatch(/^2jen tady .*LKR99 TEST/))
    // The turning point photo is not measured, so it is none of them.
    await waitFor(() => expect(cells('Fotky')).toEqual(['1 z 2 mimo koridor', '2 z 2 mimo koridor']))
  })

  it('shows the other one on the map, with its points that are elsewhere', async () => {
    await openWithVariants({ initial: ROUTE, stored: TWO })
    expect(drawn('course-compared')).toEqual([])
    press('Porovnat')
    expect(drawn('course-compared')).toHaveLength(2)
    expect(screen.getAllByTestId('compared-point').map((point) => point.textContent)).toEqual(['B · TP 1'])
    press('Zavřít porovnání')
    expect(drawn('course-compared')).toEqual([])
    expect(screen.queryByTestId('compared-point')).toBeNull()
  })

  it('goes on while the course is changed', async () => {
    await openWithVariants({ initial: ROUTE, stored: TWO })
    press('Porovnat')
    clickMap(D)
    expect(cells('Úseky')[0]).toMatch(/^3/)
  })

  it('begins with the course in use, and otherwise with what the edited one was saved like', async () => {
    await openWithVariants({ initial: ROUTE, used: through([A, D, B]), stored: { open: 'a', variants: [...TWO.variants, variant('c', 'C', through([A, D, B]))] } })
    press('Porovnat')
    expect(screen.getByRole('table')).toHaveAccessibleName(/„C“$/)
    expect(screen.getByRole('table')).toHaveTextContent('použitá')
    cleanup(); closeDisk()

    await openWithVariants({ initial: ROUTE, stored: { open: 'a', variants: [TWO.variants[0]] } })
    expect(screen.queryByRole('button', { name: 'Porovnat' })).toBeNull()
    clickMap(D)
    press('Porovnat')
    expect(screen.getByRole('table')).toHaveTextContent('uložená')
    press('Vrátit k uložené')
    expect(button(/^A: varianta na obrazovce/)).toBeVisible()
  })

  // 2027-01-02: for ultralights in kilometres alone, with their names of the points and the rules of LAA.
  it('has the units, names and rules of ultralights', async () => {
    const rules = { kind: 'laa' } as const, short = { ...through([[15, 50], [15, 50.01], [15.05, 50.11]]), rules }
    const stored = { open: 'a', variants: [variant('a', 'A', { ...ROUTE, rules }), variant('b', 'SP', short)] }
    await openWithVariants({ discipline: 'ul', ulClass: 'B', initial: { ...ROUTE, rules }, stored })
    press('Porovnat')
    expect(cells('Délka')[0]).toMatch(/^\d+,\d\d.km[+−]\d+,\d\d.km$/)
    expect(cells('Délka')[1]).toMatch(/^\d+,\d\d.km$/)
    expect(cells('Úseky')[0]).toMatch(/VBT → KBT/)
    expect(cells('Pravidla')[1]).toMatch(/Krátký úsek: 1,11.km, nejméně 5.km čl\. 2\.8\.7\(f\)\(4\)/)
    // The variant keeps the name its author gave it; its point gets the one of the discipline.
    expect(screen.getAllByTestId('compared-point')[0]).toHaveTextContent(/^SP · VBT$/)
  })

  it('opens the other one, and leads back to the list for another', async () => {
    const { open } = await openWithVariants({ initial: ROUTE, stored: TWO })
    press('Porovnat')
    press('Jiná varianta')
    press('Porovnat s „B – po silnici“')
    press('Otevřít „B – po silnici“')
    expect(open()).toBe('B – po silnici')
    expect(screen.queryByRole('table')).toBeNull()
  })
})
