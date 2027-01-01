/**
 * One piece of a followed line. `points` holds x, y, x, y… in 1/100000 of a degree.
 * `numbers` are the numbers of the road it belongs to, joined with `;` (`7`, `7;16`), as
 * scripts/route-network/build_network.py writes them: without the `D` of a motorway, so that
 * D7 and I/7 are one road. Not there for a piece without a number and for what is no road.
 */
export interface TileEdge { kind: number; points: Int32Array; numbers?: string }

/** The version of the tiles this code reads; `format` of `index.json`. A tile does not say its own. */
export const TILE_FORMAT = 2

/**
 * No two places of a line that follow one another are farther apart than this, in the units of
 * the data: 0.2 degree, the side of a tile. The longest step in the data of 2026-12-30 is 0.138
 * degree, a span of a power line. A longer one is a damaged file, and not a harmless one: the
 * network notes every cell a segment passes, so 12 bytes with a step of 40 degrees took 7.8 s
 * and 500 MB (review of 2027-01-01).
 */
export const LONGEST_STEP = 20_000
/** No place lies outside the Earth: 180 and 90 degrees in the units of the data. */
const FARTHEST_X = 18_000_000, FARTHEST_Y = 9_000_000

/**
 * Read an unpacked tile of format 2. Everything is a varint (LEB128, signed values zigzag):
 *   number of sets of road numbers N, then per set: length in bytes, its text in UTF-8;
 *   number of edges, then per edge: class, only when N > 0 the set it carries (0 for none,
 *   else 1 to N), number of points, x and y of every point.
 * x and y are differences from the point before; the first point of an edge from the first
 * point of the edge before it. Throws `Damaged tile` for anything else, also for a place
 * outside the Earth and for a step within a line longer than `longestStep`.
 */
export function decodeTile(bytes: Uint8Array, longestStep = LONGEST_STEP): TileEdge[] {
  let at = 0
  // No bit shifts: they are 32-bit, and a damaged file must not turn into an endless value.
  const number = () => {
    let value = 0
    for (let factor = 1; ; factor *= 128) {
      if (at >= bytes.length || factor > 2 ** 35) throw new Error('Damaged tile')
      const byte = bytes[at++]
      value += (byte & 127) * factor
      if (byte < 128) return value
    }
  }
  const signed = () => { const value = number(); return value % 2 ? -(value + 1) / 2 : value / 2 }
  // Strict: bytes that are no text mean a damaged file, not a road with an odd number.
  const text = new TextDecoder('utf-8', { fatal: true })
  const sets: string[] = []
  for (let left = number(); left > 0; left -= 1) {
    const length = number()
    if (length < 1 || at + length > bytes.length) throw new Error('Damaged tile')
    try {
      sets.push(text.decode(bytes.subarray(at, at + length)))
    } catch {
      throw new Error('Damaged tile')
    }
    at += length
  }
  const edges: TileEdge[] = []
  let startX = 0, startY = 0
  for (let left = number(); left > 0; left -= 1) {
    const kind = number(), set = sets.length ? number() : 0, count = number()
    if (set > sets.length || count < 2 || count > bytes.length) throw new Error('Damaged tile')
    const points = new Int32Array(count * 2)
    let x = startX, y = startY
    for (let i = 0; i < count; i += 1) {
      const dx = signed(), dy = signed()
      x += dx; y += dy
      if (Math.abs(x) > FARTHEST_X || Math.abs(y) > FARTHEST_Y || (i > 0 && (Math.abs(dx) > longestStep || Math.abs(dy) > longestStep))) throw new Error('Damaged tile')
      points[2 * i] = x; points[2 * i + 1] = y
      if (i === 0) { startX = x; startY = y }
    }
    edges.push(set ? { kind, points, numbers: sets[set - 1] } : { kind, points })
  }
  // What is left over was not written by the build: most likely a tile of another format.
  if (at !== bytes.length) throw new Error('Damaged tile')
  return edges
}

/** The opposite of `decodeTile`, for tests that draw their own small network. */
export function encodeTile(edges: readonly TileEdge[]): Uint8Array {
  const out: number[] = []
  const number = (value: number) => { for (; value > 127; value = Math.floor(value / 128)) out.push((value % 128) + 128); out.push(value) }
  const signed = (value: number) => number(value >= 0 ? value * 2 : -value * 2 - 1)
  // Every set once, in the order it is first met.
  const sets = [...new Set(edges.flatMap(({ numbers }) => (numbers ? [numbers] : [])))]
  number(sets.length)
  for (const set of sets) {
    const bytes = new TextEncoder().encode(set)
    number(bytes.length)
    out.push(...bytes)
  }
  number(edges.length)
  let startX = 0, startY = 0
  for (const { kind, points, numbers } of edges) {
    number(kind)
    if (sets.length) number(numbers ? sets.indexOf(numbers) + 1 : 0)
    number(points.length / 2)
    let x = startX, y = startY
    for (let i = 0; i < points.length; i += 2) {
      signed(points[i] - x); signed(points[i + 1] - y)
      x = points[i]; y = points[i + 1]
    }
    startX = points[0]; startY = points[1]
  }
  return Uint8Array.from(out)
}
