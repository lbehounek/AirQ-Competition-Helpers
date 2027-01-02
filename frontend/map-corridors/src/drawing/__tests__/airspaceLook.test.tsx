// How airspace looks on the map and in its legend.
//
// Bug of 2027-01-01, "dots and crosses over the map": every area the course crossed or the
// mouse was over got a repeating pattern of dots, crosses or dashes, and where TMA I, TMA II,
// an ATZ and a CTR lay over each other the patterns added up until the towns and roads
// under them could not be read.

import { render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { areaLayers, AREAS, MARKED } from '../airspace/areaLayers'
import { AreaSwatch } from '../airspace/AreaSwatch'
import { ALL_GROUPS, GROUPS } from '../airspace/groups'
import { HATCH_IMAGE, hatchTile } from '../airspace/hatch'
import { BAND, HATCH, LINES, PROHIBITED } from '../airspace/look'

afterEach(() => { vi.restoreAllMocks() })

const layers = areaLayers()
const paintOf = (layer: (typeof layers)[number]) => (layer.paint ?? {}) as Record<string, unknown>
const ONLY_PROHIBITED = ['==', ['get', 'prohibited'], true]
/** How much of the map under them `count` areas over each other hide, each with this much. */
const cover = (each: number, count: number) => 1 - (1 - each) ** count

describe('airspace on the map (bug "dots and crosses over the map", 2027-01-01)', () => {
  it('has no pattern over any area but a prohibited one', () => {
    const patterned = layers.filter((layer) => Object.keys(paintOf(layer)).some((key) => key.endsWith('-pattern')))
    expect(patterned.map(({ id, source, filter }) => ({ id, source, filter }))).toEqual([{ id: 'airspace-hatch', source: AREAS, filter: ONLY_PROHIBITED }])
    expect(paintOf(patterned[0])['fill-pattern']).toBe(HATCH_IMAGE)
  })

  it('fills nothing but a prohibited area, so that areas over each other cannot add up to a cover', () => {
    const fills = layers.filter((layer) => layer.type === 'fill')
    // Every fill is of the prohibited areas alone; an area that is only crossed or pointed at has none.
    expect(fills.map(({ filter }) => filter)).toEqual(fills.map(() => ONLY_PROHIBITED))
    expect(fills.filter(({ source }) => source === MARKED)).toEqual([])
    // So TMA I, TMA II, an ATZ and a CTR over each other, all crossed by the course, hide nothing inside them:
    // the only see-through paint they share are bands along their edges, and those are no fills.
    const overOthers = layers.filter((layer) => layer.type !== 'line' && layer.type !== 'symbol' && layer.filter === undefined)
    expect(cover(overOthers.length ? 1 : 0, 4)).toBe(0)
    // Even two prohibited areas over each other leave most of the map to be seen.
    const plain = fills.filter((layer) => !('fill-pattern' in paintOf(layer))).reduce((sum, layer) => sum + Number(paintOf(layer)['fill-opacity']), 0)
    expect(plain).toBeGreaterThan(0)
    expect(cover(plain, 2)).toBeLessThan(0.25)
  })

  it('has a hatching that is sparse and thin: most of a tile is empty', () => {
    const { width, height, data } = hatchTile(2)
    expect([width, height]).toEqual([HATCH.step * 2, HATCH.step * 2])
    const inked = Array.from({ length: width * height }, (_, i) => data[i * 4 + 3]).reduce((sum, alpha) => sum + alpha / 255, 0) / (width * height)
    expect(inked).toBeGreaterThan(0.05)
    expect(inked).toBeLessThan(0.2)
    // The lines join those of the next tile: the first and last row are shifted by one.
    const alpha = (x: number, y: number) => data[(y * width + x) * 4 + 3]
    expect(alpha(width - 1, 0)).toBe(alpha(0, height - 1))
    expect(alpha(width - 1, 0)).toBe(255)
  })

  it('marks an area by lines alone, and keeps the band see-through when it does', () => {
    const ofMarked = layers.filter(({ source }) => source === MARKED)
    expect(ofMarked.length).toBeGreaterThan(0)
    expect(ofMarked.every((layer) => layer.type === 'line')).toBe(true)
    expect(BAND.marked).toBeLessThanOrEqual(0.4)
  })

  it('tells the kinds apart without colour: every kind has another line', () => {
    const lineOf = (group: (typeof ALL_GROUPS)[number]) => `${LINES[group].width} ${LINES[group].dash?.join(' ') ?? 'full'}`
    expect(new Set(ALL_GROUPS.map(lineOf)).size).toBe(ALL_GROUPS.length)
    // And the map draws exactly those lines.
    for (const group of ALL_GROUPS) {
      const paint = paintOf(layers.find(({ id }) => id === `airspace-line-${group}`)!)
      expect([paint['line-width'], paint['line-dasharray']]).toEqual([LINES[group].width, LINES[group].dash ? [...LINES[group].dash] : undefined])
    }
  })
})

describe('the legend of airspace', () => {
  it.each(ALL_GROUPS)('shows the line of the map for %s, and a fill only for the prohibited areas', (group) => {
    const { container } = render(<AreaSwatch group={group} />)
    const outline = [...container.querySelectorAll('rect')].at(-1)!
    expect(outline.getAttribute('stroke')).toBe(GROUPS[group].color)
    expect(Number(outline.getAttribute('stroke-width'))).toBe(LINES[group].width)
    expect(outline.getAttribute('stroke-dasharray')).toBe(LINES[group].dash ? LINES[group].dash.map((part) => part * LINES[group].width).join(' ') : null)
    const filled = [...container.querySelectorAll('rect')].filter((rect) => rect.getAttribute('fill') !== 'none' && rect.closest('g'))
    expect(filled.length > 0).toBe(group === 'forbidden')
    if (group === 'forbidden') expect(Number(filled[0].getAttribute('opacity'))).toBe(PROHIBITED.fill)
    expect(container.querySelector('svg')!.getAttribute('aria-hidden')).toBe('true')
  })
})
