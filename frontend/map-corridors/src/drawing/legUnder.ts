/** A click this near to a leg means the leg, in pixels. */
const NEAR_PX = 7

/** What is asked of the map; both libraries have it. */
interface LegMap {
  getLayer: (id: 'course-casing') => unknown
  queryRenderedFeatures: (box: [[number, number], [number, number]], options: { layers: string[] }) => { properties?: Record<string, unknown> | null }[]
}

/** The number of the leg drawn at a point of the screen, null for none. The same for a click and for a mouse that only passes. */
export function legUnder(map: LegMap, { x, y }: { x: number; y: number }): number | null {
  // The layer is not there until the style of the map has come.
  if (!map.getLayer('course-casing')) return null
  const [hit] = map.queryRenderedFeatures([[x - NEAR_PX, y - NEAR_PX], [x + NEAR_PX, y + NEAR_PX]], { layers: ['course-casing'] })
  return hit ? Number(hit.properties?.index) : null
}
