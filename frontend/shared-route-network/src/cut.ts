/**
 * No piece of a line in the graph is longer than this. The map data have power lines of 60 km
 * and railways of 20 km between two junctions: 64 % of the kilometres of power lines and 40 %
 * of those of railways were on pieces longer than the 8 km of room a search has around its
 * leg. Such a piece has an end outside that room, so the search could not use it, and a point
 * on it lay "on no line": 12 % of walks of 5 km along one power line were refused (2027-01-01).
 */
export const LONGEST_PIECE_M = 4000

/**
 * A line given as x, y, x, y… cut into equal parts of at most `longestM`, each again as
 * x, y, x, y… and beginning where the one before ends. `kx` and `ky` are the metres in a unit
 * to the east and to the north. A line that is short enough comes back as it is.
 *
 * The cuts depend on nothing but the line itself: the same line gives the same pieces
 * whatever else is loaded, so the same leg gets the same way each time. Equal parts and not
 * 4 km and a rest: a rest of a few metres would be a "short piece" to the rules of roads,
 * which forget the number of the road on it. Parts are never shorter than half of `longestM`.
 * A cut falls inside a segment where a single span is longer than a part.
 */
export function cutLong(points: Int32Array, longestM: number, kx: number, ky: number): Int32Array[] {
  const metres = (i: number) => Math.hypot((points[i + 2] - points[i]) * kx, (points[i + 3] - points[i + 1]) * ky)
  let lengthM = 0
  for (let i = 0; i < points.length - 2; i += 2) lengthM += metres(i)
  const parts = Math.ceil(lengthM / longestM)
  if (parts < 2) return [points]
  const pieces: Int32Array[] = []
  let current = [points[0], points[1]], doneM = 0
  for (let i = 0; i < points.length - 2; i += 2) {
    const segmentM = metres(i)
    // Every cut that falls on this segment, but for the end of the line itself.
    for (let cutM = (pieces.length + 1) * (lengthM / parts); pieces.length < parts - 1 && cutM <= doneM + segmentM; cutM = (pieces.length + 1) * (lengthM / parts)) {
      const part = segmentM ? (cutM - doneM) / segmentM : 0
      const x = Math.round(points[i] + (points[i + 2] - points[i]) * part), y = Math.round(points[i + 1] + (points[i + 3] - points[i + 1]) * part)
      // A cut in a place the line already has adds no place without length.
      if (x !== current[current.length - 2] || y !== current[current.length - 1]) current.push(x, y)
      pieces.push(Int32Array.from(current))
      current = [x, y]
    }
    if (points[i + 2] !== current[current.length - 2] || points[i + 3] !== current[current.length - 1]) current.push(points[i + 2], points[i + 3])
    doneM += segmentM
  }
  pieces.push(Int32Array.from(current))
  return pieces
}
