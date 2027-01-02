// The layers airspace is drawn with, as plain data: nothing here needs a map, so a test can
// read what would be drawn. The order is from the lowest to the topmost.
import type { ExpressionSpecification } from 'mapbox-gl'
import type { LayerProps } from 'react-map-gl/mapbox'
import { ALL_GROUPS } from './groups'
import { HATCH_IMAGE, HATCH_IMAGE_ON_DARK } from './hatch'
import { BAND, GLOW, LINES, ON_DARK, PROHIBITED } from './look'

/** The source of all areas, of those that are marked (crossed by the course or under the mouse), and of the names. */
export const AREAS = 'airspace', MARKED = 'airspace-marked', NAMES = 'airspace-names'

/** From this zoom on the areas have their names; farther away there would be nothing but names. */
export const NAMED_FROM = 8
/** From this zoom on a name has the heights under it; before, the names alone fill the map. */
const LIMITS_FROM = 9.5

export type AreaLayer = LayerProps & { id: string; source: string }

/** A number that grows with the zoom: the map shows ever less of an area, so its lines may take more room. */
const byZoom = (far: number, near: number, nearest = near): ExpressionSpecification => ['interpolate', ['linear'], ['zoom'], 6, far, 11, near, 14, nearest]
const color: ExpressionSpecification = ['get', 'color']
const isProhibited: ExpressionSpecification = ['==', ['get', 'prohibited'], true]
const isMarked: ExpressionSpecification = ['==', ['get', 'marked'], true]
/** Where the name stands by its `beside`: 'east' of its area, 'west' of it, or in it. */
const byBeside = <T>(east: T, west: T, inside: T): ExpressionSpecification => ['match', ['get', 'beside'], 'east', east, 'west', west, inside] as ExpressionSpecification
/** How far from the edge of its area a name beside it starts, in heights of a letter. */
export const BESIDE_EM = 0.6
/** A prohibited area narrower than this on the screen, in pixels, has its name beside it. */
export const BESIDE_BELOW_PX = 120
/** The room a name beside an area needs to the right edge of the screen, in pixels: eight letters wide at most, two lines. */
export const BESIDE_ROOM_PX = 130
/** The name of an area is bold and the heights under it are not, unless the area is marked. */
const BOLD = { 'text-font': ['literal', ['Open Sans Bold']] as ExpressionSpecification }

/**
 * The band inside an outline. At an area a line offsets to the inside, so the band says on
 * which side the area is. It fades to the inside, to read as a tint of the edge and not as a
 * second line.
 */
const band = (id: string, source: string, opacity: number): AreaLayer => ({
  id, source, type: 'line',
  paint: { 'line-color': color, 'line-opacity': opacity, 'line-width': byZoom(2.5, 9, 12), 'line-offset': byZoom(1.8, 5.2, 6.6), 'line-blur': byZoom(1, 3.5) },
})

/**
 * The outlines, one layer for each kind, because each has another dash. The forbidden ones
 * are drawn last, over all others: Prague Castle lies inside the control zone of Prague, and
 * where the two outlines ran together the blue one covered the red (2027-01-02).
 */
const outlines = (): AreaLayer[] => [...ALL_GROUPS.filter((group) => group !== 'forbidden'), 'forbidden' as const].map((group) => ({
  id: `airspace-line-${group}`, source: AREAS, type: 'line', filter: ['==', ['get', 'group'], group],
  paint: { 'line-color': color, 'line-width': LINES[group].width, ...(LINES[group].dash && { 'line-dasharray': [...LINES[group].dash] }) },
}))

const names: AreaLayer = {
  id: 'airspace-name', source: NAMES, type: 'symbol', minzoom: NAMED_FROM,
  layout: {
    'text-field': ['step', ['zoom'], ['format', ['get', 'name'], BOLD], LIMITS_FROM, ['format', ['get', 'name'], BOLD, '\n', {}, ['get', 'limits'], { 'font-scale': 0.9 }]],
    // The map writes the letters itself (a style has no glyphs) and takes only the weight from the name of a font.
    'text-font': ['case', isMarked, ['literal', ['Open Sans Bold']], ['literal', ['Open Sans Regular']]],
    'text-size': ['interpolate', ['linear'], ['zoom'], 8, ['case', isMarked, 11.5, 10], 11, ['case', isMarked, 13, 11.5], 14, ['case', isMarked, 14, 12.5]],
    'text-max-width': 8, 'text-line-height': 1.15, 'text-letter-spacing': 0.02,
    // Room around a name, so that far away only the ones that matter most are written.
    'text-padding': byZoom(10, 4), 'symbol-sort-key': ['get', 'order'],
    // A small prohibited area would vanish under its own name (Prague Castle at the zoom of
    // half the country, 2027-01-02): its name starts beside its eastern edge instead.
    // Near the right edge of the screen it ends at the western edge, or it would run off the map.
    'text-anchor': byBeside('left', 'right', 'center'), 'text-justify': byBeside('left', 'right', 'center'),
    'text-offset': byBeside(['literal', [BESIDE_EM, 0]], ['literal', [-BESIDE_EM, 0]], ['literal', [0, 0]]),
  },
  // A wide white edge: the names of the towns in the base map are a picture, which a name cannot step aside from.
  paint: { 'text-color': color, 'text-halo-color': 'rgba(255,255,255,0.94)', 'text-halo-width': 2, 'text-halo-blur': 0.4 },
}

/**
 * All layers of airspace. Only a prohibited area is filled, lightly and with a sparse
 * hatching, so that nobody overlooks it. Every other one is an outline with a band inside,
 * also when it is marked: lines cannot add up to a cover, however many areas lie over each
 * other. A pattern over each crossed area did (2027-01-01).
 *
 * `isOnDark` is for a dark base map, a picture of the Earth from above: there a prohibited
 * area has a veil of white under its tint and a stronger hatching with light edges (look.ts).
 */
export const areaLayers = (isOnDark = false): AreaLayer[] => [
  ...(isOnDark ? [{ id: 'airspace-prohibited-veil', source: AREAS, type: 'fill', filter: isProhibited, paint: { 'fill-color': '#fff', 'fill-opacity': ON_DARK.veil } } as AreaLayer] : []),
  { id: 'airspace-prohibited', source: AREAS, type: 'fill', filter: isProhibited, paint: { 'fill-color': color, 'fill-opacity': PROHIBITED.fill } },
  {
    id: 'airspace-hatch', source: AREAS, type: 'fill', filter: isProhibited,
    paint: { 'fill-pattern': isOnDark ? HATCH_IMAGE_ON_DARK : HATCH_IMAGE, 'fill-opacity': isOnDark ? ON_DARK.hatch : PROHIBITED.hatch },
  },
  // Light around the outline, or its dark colours would be lost on a satellite map.
  { id: 'airspace-casing', source: AREAS, type: 'line', paint: { 'line-color': '#fff', 'line-width': 4.5, 'line-opacity': 0.55 } },
  band('airspace-band', AREAS, BAND.opacity),
  ...outlines(),
  // A marked area: more of the same band, and a light along its outline as of a highlighter.
  band('airspace-marked-band', MARKED, BAND.marked - BAND.opacity),
  { id: 'airspace-marked-glow', source: MARKED, type: 'line', paint: { 'line-color': color, 'line-width': byZoom(GLOW.width / 2, GLOW.width), 'line-opacity': GLOW.opacity, 'line-blur': 1.5 } },
  names,
]
