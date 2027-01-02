// What a review of the airspace found on 2027-01-02: Prague Castle (LKP1) hidden under its own
// name at the zoom of half the country, prohibited areas nearly lost on satellite pictures,
// and the outline of a control zone drawn over that of a prohibited area. Each test failed before.
import { describe, expect, it } from 'vitest'
import type { Airspace, LngLat } from '@airq/shared-route-network'
import { areaLayers, BESIDE_BELOW_PX, BESIDE_EM } from '../airspace/areaLayers'
import { HATCH_IMAGE, HATCH_IMAGE_ON_DARK, hatchTile, offerHatch, type ImageMap, type Tile } from '../airspace/hatch'
import { labelPlaces, namesInOrder, type View } from '../airspace/labelPlaces'
import { ON_DARK, PROHIBITED } from '../airspace/look'
import { isAerial, MAP_STYLE_IDS } from '../../config/mapProviders'

const area = (ring: LngLat[], name: string, kind = 'P') => ({ name, kind, from: 'GND', to: '5000 ft', ring }) as unknown as Airspace
const box = (west: number, south: number, width: number, height: number): LngLat[] => [[west, south], [west + width, south], [west + width, south + height], [west, south + height], [west, south]]
const nameOf = ({ name }: Airspace) => name
const CZECHIA: View = [12, 48.5, 19, 51.1]
/** Prague Castle: about 1.1 km wide. */
const castle = area(box(14.392, 50.086, 0.016, 0.008), 'LKP1')
/** The control zone of Prague around it. */
const ctr = area(box(14.0, 49.95, 0.6, 0.3), 'CTR RUZYNE', 'CTR')

describe('the name of a small prohibited area', () => {
  /** Pixels to a degree at a zoom, as the map counts them. */
  const perDegree = (zoom: number) => (512 * 2 ** zoom) / 360
  const isBesideAt = (zoom: number) => (a: Airspace, width: number) => a.kind === 'P' && width * perDegree(zoom) < BESIDE_BELOW_PX

  it('is written beside the area, from its eastern edge on, and not over it', () => {
    const [place] = labelPlaces([castle], CZECHIA, nameOf, isBesideAt(8))
    expect(place.beside).toBe(true)
    // On the eastern edge, at the height of its middle.
    expect(place.at[0]).toBeCloseTo(14.408, 6)
    expect(place.at[1]).toBeGreaterThan(50.086)
    expect(place.at[1]).toBeLessThan(50.094)
  })

  it('stays inside an area that has room for it: a near view of the same castle, and every other kind', () => {
    const near = labelPlaces([castle], [14.38, 50.08, 14.42, 50.1], nameOf, isBesideAt(15))[0]
    expect(near.beside).toBe(false)
    expect(near.at[0]).toBeCloseTo(14.4, 6)
    expect(labelPlaces([ctr], CZECHIA, nameOf, isBesideAt(8))[0].beside).toBe(false)
    // Without the question nothing changes for those who draw names as before.
    expect(labelPlaces([castle], CZECHIA, nameOf)[0]).toMatchObject({ beside: false })
  })

  it('is drawn by the map from that place to the right, a little off the edge', () => {
    const { layout } = areaLayers().find(({ id }) => id === 'airspace-name')! as { layout: Record<string, unknown> }
    const isBeside = ['==', ['get', 'beside'], true]
    expect(layout['text-anchor']).toEqual(['case', isBeside, 'left', 'center'])
    expect(layout['text-offset']).toEqual(['case', isBeside, ['literal', [BESIDE_EM, 0]], ['literal', [0, 0]]])
    expect(BESIDE_EM).toBeGreaterThan(0.3)
  })
})

describe('the order of the names', () => {
  it('writes a marked area first, then the small prohibited ones, then the rest as they came', () => {
    const around = area(box(14.3, 50.0, 0.2, 0.2), 'LKR9', 'R')
    const names = [{ area: ctr, beside: false }, { area: around, beside: false }, { area: castle, beside: true }]
    expect(namesInOrder(names, () => false).map(({ area: { name } }) => name)).toEqual(['LKP1', 'CTR RUZYNE', 'LKR9'])
    expect(namesInOrder(names, (a) => a === around).map(({ area: { name } }) => name)).toEqual(['LKR9', 'LKP1', 'CTR RUZYNE'])
  })
})

describe('the outlines of areas over each other', () => {
  it.each([false, true])('draws those of the forbidden areas last, over every other outline (dark map: %s)', (isOnDark) => {
    const lines = areaLayers(isOnDark).map(({ id }) => id).filter((id) => id.startsWith('airspace-line-'))
    expect(lines.at(-1)).toBe('airspace-line-forbidden')
    expect(lines).toHaveLength(5)
  })
})

describe('a prohibited area on a dark picture from above', () => {
  const paint = (isOnDark: boolean, id: string) => (areaLayers(isOnDark).find((layer) => layer.id === id)?.paint ?? null) as Record<string, unknown> | null
  /** The share of a tile that is inked, and how light that ink is (0 to 255). */
  const inkOf = ({ width, height, data }: Tile) => {
    const pixels = Array.from({ length: width * height }, (_, i) => [...data.slice(i * 4, i * 4 + 4)])
    const inked = pixels.reduce((sum, [, , , alpha]) => sum + alpha / 255, 0)
    const light = pixels.reduce((sum, [red, green, blue, alpha]) => sum + ((red + green + blue) / 3) * (alpha / 255), 0) / inked
    return { inked: inked / pixels.length, light }
  }

  it('knows which base maps are dark: the aerial ones and no other', () => {
    expect(MAP_STYLE_IDS.filter(isAerial)).toEqual(['mapy-aerial', 'mapbox-satellite', 'esri-satellite'])
    expect([isAerial(null), isAerial(undefined), isAerial('nonsense')]).toEqual([false, false, false])
  })

  it('has a veil of white under its tint and a stronger hatching with light edges', () => {
    expect(paint(true, 'airspace-prohibited-veil')).toEqual({ 'fill-color': '#fff', 'fill-opacity': ON_DARK.veil })
    expect(paint(true, 'airspace-hatch')).toEqual({ 'fill-pattern': HATCH_IMAGE_ON_DARK, 'fill-opacity': ON_DARK.hatch })
    expect(ON_DARK.hatch).toBeGreaterThan(PROHIBITED.hatch)
    // The veil lies under the tint, or the tint would be washed out.
    const ids = areaLayers(true).map(({ id }) => id)
    expect(ids.indexOf('airspace-prohibited-veil')).toBeLessThan(ids.indexOf('airspace-prohibited'))
    // The edged hatching has more ink than the plain one, and that ink is far lighter.
    const plain = inkOf(hatchTile(2)), edged = inkOf(hatchTile(2, undefined, ON_DARK.edge))
    expect(edged.inked).toBeGreaterThan(plain.inked * 1.5)
    expect(edged.light).toBeGreaterThan(plain.light + 60)
    // Its red line is still there, whole, in the middle of the light.
    const tile = hatchTile(2, undefined, ON_DARK.edge), last = (tile.width - 1) * 4
    expect([...tile.data.slice(last, last + 4)]).toEqual([...hatchTile(2).data.slice(last, last + 4)])
  })

  it('leaves the light map exactly as calm as it was', () => {
    expect(paint(false, 'airspace-prohibited-veil')).toBeNull()
    expect(paint(false, 'airspace-hatch')).toEqual({ 'fill-pattern': HATCH_IMAGE, 'fill-opacity': PROHIBITED.hatch })
    expect(areaLayers(false)).toEqual(areaLayers())
  })

  it('gives a map both hatchings when it asks for them, and nothing else', () => {
    const given: string[] = []
    let ask: (id: string) => void = () => {}
    const map = { hasImage: (id: string) => given.includes(id), addImage: (id: string) => { given.push(id) }, setMissingStyleImageResolver: (give: ((id: string) => void) | null) => { if (give) ask = give } } as unknown as ImageMap
    offerHatch(map)
    for (const id of [HATCH_IMAGE, HATCH_IMAGE_ON_DARK, HATCH_IMAGE_ON_DARK, 'something-else']) ask(id)
    expect(given).toEqual([HATCH_IMAGE, HATCH_IMAGE_ON_DARK])
  })
})
