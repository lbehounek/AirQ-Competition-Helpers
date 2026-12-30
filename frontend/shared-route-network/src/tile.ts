/** One piece of a followed line. `points` holds x, y, x, y… in 1/100000 of a degree. */
export interface TileEdge { kind: number; points: Int32Array }

/** Read an unpacked tile; the format is described in scripts/route-network/build_network.py. */
export function decodeTile(bytes: Uint8Array): TileEdge[] {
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
  const edges: TileEdge[] = []
  let startX = 0, startY = 0
  for (let left = number(); left > 0; left -= 1) {
    const kind = number(), count = number()
    if (count < 2 || count > bytes.length) throw new Error('Damaged tile')
    const points = new Int32Array(count * 2)
    let x = startX, y = startY
    for (let i = 0; i < count; i += 1) {
      x += signed(); y += signed()
      points[2 * i] = x; points[2 * i + 1] = y
      if (i === 0) { startX = x; startY = y }
    }
    edges.push({ kind, points })
  }
  return edges
}

/** The opposite of `decodeTile`, for tests that draw their own small network. */
export function encodeTile(edges: readonly TileEdge[]): Uint8Array {
  const out: number[] = []
  const number = (value: number) => { for (; value > 127; value = Math.floor(value / 128)) out.push((value % 128) + 128); out.push(value) }
  const signed = (value: number) => number(value >= 0 ? value * 2 : -value * 2 - 1)
  number(edges.length)
  let startX = 0, startY = 0
  for (const { kind, points } of edges) {
    number(kind); number(points.length / 2)
    let x = startX, y = startY
    for (let i = 0; i < points.length; i += 2) {
      signed(points[i] - x); signed(points[i + 1] - y)
      x = points[i]; y = points[i + 1]
    }
    startX = points[0]; startY = points[1]
  }
  return Uint8Array.from(out)
}
