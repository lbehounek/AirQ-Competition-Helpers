import { gzipSync } from 'node:zlib'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { courseDataReader, createTileSource, distanceM, encodeTile, hasDataAt, LAYERS, wayAlong, type CourseDataError, type LngLat } from '../src/index.ts'

const tile = encodeTile([{ kind: 1, points: Int32Array.from([1_501_000, 5_001_000, 1_512_300, 5_004_700]) }])
const LAYERS_OF_DATA = { water: { '75_250': 9, '74_250': 9 }, lane: { '75_250': 9 } }
const index = { format: 2, area: 'test', tile: 0.2, data: '2026-12-30', attribution: '', layers: LAYERS_OF_DATA }
const HTML = '<!DOCTYPE html>\n<html lang="cs"></html>'
const HERE: LngLat[] = [[15.02, 50.02], [15.11, 50.04]]

type Answer = Uint8Array | string | number | Error
/** The data behind a real `Response`; a number is a status, an Error a broken connection. */
function server(files: Record<string, Answer>) {
  const asked: string[] = []
  const read = courseDataReader('data/v1/', (url) => {
    asked.push(url)
    const answer = files[url.replace('data/v1/', '')] ?? 404
    if (answer instanceof Error) return Promise.reject(answer)
    // A server without a real 404 for the data is one of the cases, so the status stays 200 there.
    return Promise.resolve(typeof answer === 'number' ? new Response('', { status: answer }) : new Response(answer as BodyInit))
  })
  return { asked, read }
}
const withTile = (answer: Answer) => server({ 'index.json': JSON.stringify(index), 'water/75_250.bin': answer })
const failureOf = (promise: Promise<unknown>) => promise.then(() => 'none', (error: CourseDataError) => `${error.name} ${error.failure} ${error.path}`)

describe('the map data', () => {
  it.each([['packed', new Uint8Array(gzipSync(tile))], ['unpacked', tile]])('are read from a %s tile', async (_name, content) => {
    const source = await createTileSource(withTile(content).read)
    const { edges } = await source.load('water', HERE, 0)
    // One edge of 9 km in the tile, three pieces of it in the network (cut.ts).
    expect(edges.map(({ kind }) => kind)).toEqual([1, 1, 1])
    expect([...edges[0].points.slice(0, 2), ...edges[2].points.slice(-2)]).toEqual([1_501_000, 5_001_000, 1_512_300, 5_004_700])
    expect(source.bytes()).toBe(content.byteLength)
  })
  it('are asked for once, and never for a tile the index does not list', async () => {
    const { asked, read } = withTile(tile)
    const source = await createTileSource(read)
    await Promise.all([source.load('water', HERE, 0), source.load('water', HERE, 0)])
    await source.load('water', HERE, 0)
    expect((await source.load('road', HERE, 20)).edges).toEqual([])
    expect(asked).toEqual(['data/v1/index.json', 'data/v1/water/75_250.bin'])
  })
  it.each<[string, Answer, string]>([
    ['is not there', 404, 'missing'], ['was removed', 410, 'missing'], ['is the page of the application', HTML, 'missing'],
    ['meets a broken server', 503, 'unreachable'], ['is refused', 403, 'unreachable'], ['meets no network', new TypeError('Failed to fetch'), 'unreachable'],
    ['is cut short', gzipSync(tile).subarray(0, 14), 'damaged'], ['is something else', 'nonsense', 'damaged'], ['is empty', '', 'damaged'],
  ])('a tile that %s says so', async (_name, answer, failure) => {
    const source = await createTileSource(withTile(answer).read)
    expect(await failureOf(source.load('water', HERE, 0))).toBe(`CourseDataError ${failure} water/75_250.bin`)
  })
  it.each<[string, Answer, string]>([
    ['missing', 404, 'missing'], ['the page', HTML, 'missing'], ['of the format before', JSON.stringify({ ...index, format: 1 }), 'damaged'], ['of a later format', JSON.stringify({ ...index, format: 3 }), 'damaged'],
    ['without tiles', JSON.stringify({ format: 2, tile: 0.2 }), 'damaged'], ['not JSON', '{', 'damaged'], ['null', 'null', 'damaged'],
  ])('an index that is %s says so', async (_name, answer, failure) => {
    expect(await failureOf(createTileSource(server({ 'index.json': answer }).read))).toBe(`CourseDataError ${failure} index.json`)
  })
  it('that failed are read again at the next attempt', async () => {
    const files: Record<string, Answer> = { 'index.json': JSON.stringify(index), 'water/75_250.bin': new TypeError('Failed to fetch') }
    const source = await createTileSource(server(files).read)
    expect(await failureOf(source.load('water', HERE, 0))).toContain('unreachable')
    files['water/75_250.bin'] = tile
    expect((await source.load('water', HERE, 0)).edges).toHaveLength(3)
  })
  it('from a reader of ones own fail in the same words', async () => {
    const own = createTileSource(() => Promise.reject(new Error('disk')))
    expect(await failureOf(own)).toBe('CourseDataError unreachable index.json')
  })
  it('know where they end', () => {
    expect([[15.19, 50.01], [14.81, 50.19], [15.21, 50.01], [15.1, 49.99]].map(([lng, lat]) => hasDataAt(index, [lng, lat]))).toEqual([true, true, false, false])
  })
  it('hold no layer the check of the web bundle would refuse', () => {
    expect(LAYERS.filter((layer) => /track|gpx|photo/i.test(layer))).toEqual([])
  })
})

// 2026-12-31: a server that accepted the request and never answered left the search waiting for ever.
// 2027-01-01: distances were measured at the latitude of the first tile that came, so the same
// leg got another way each time: 88 of 151 real ones, by up to 18 m.
describe('the way of a leg', () => {
  const units = (...degrees: number[]) => Int32Array.from(degrees, (value) => Math.round(value * 100_000))
  // A river across four tiles, 30 km from the south to the north, and one far away.
  const TILES = {
    '75_249': units(15.02, 49.82, 15.09, 49.9, 15.05, 50), '75_250': units(15.05, 50, 15.12, 50.09, 15.04, 50.2),
    '75_251': units(15.04, 50.2, 15.1, 50.31, 15.03, 50.4), '75_243': units(15.02, 48.62, 15.1, 48.7),
  }
  const NAMES = Object.keys(TILES) as (keyof typeof TILES)[]
  const sizes = Object.fromEntries(NAMES.map((name) => [name, 9]))
  // All three lie on the river: a way begins and ends only on the line.
  const [FROM, TO, FAR]: LngLat[] = [[15.055, 49.86], [15.065, 50.355], [15.04, 48.64]]

  /** Map data whose tiles come in the given order, whatever order they are asked for in. */
  async function sourceIn(order: readonly string[]) {
    const waiting = new Map<string, () => void>()
    const { read } = server({ 'index.json': JSON.stringify({ ...index, layers: { water: sizes } }), ...Object.fromEntries(NAMES.map((name) => [`water/${name}.bin`, encodeTile([{ kind: 0, points: TILES[name] }])])) })
    const source = await createTileSource(async (path) => {
      const content = await read(path)
      if (path !== 'index.json') await new Promise<void>((resolve) => { waiting.set(path.slice(6, -4), resolve) })
      return content
    })
    return async (...leg: [LngLat, LngLat]) => {
      const loading = source.load('water', leg, 8)
      for (const name of order) {
        // Until it is asked for, or it is clear that this leg does not need it.
        await new Promise((resolve) => { setTimeout(resolve, 5) })
        waiting.get(name)?.()
      }
      return wayAlong({ water: await loading }, 'water', ...leg)
    }
  }
  const [south, middle, north] = NAMES

  it('is the same in whatever order the tiles come', async () => {
    const expected = await (await sourceIn([south, middle, north]))(FROM, TO)
    expect(expected!.points).toHaveLength(7)
    for (const order of [[south, north, middle], [middle, south, north], [middle, north, south], [north, south, middle], [north, middle, south]]) {
      expect(await (await sourceIn(order))(FROM, TO)).toEqual(expected)
    }
  })
  it('is the same after other legs were searched in the same data', async () => {
    const wayOf = await sourceIn(NAMES)
    expect(await wayOf(FAR, [15.09, 48.69])).not.toBeNull()
    expect(await wayOf(FROM, TO)).toEqual(await (await sourceIn(NAMES))(FROM, TO))
  })
  // 2027-01-01: a river 1.1 km from the point was a way, the piece to it flown straight across the fields.
  it('is none from a point that does not lie on the river', async () => {
    expect(await (await sourceIn(NAMES))([15.02, 48.61], [15.1, 48.7])).toBeNull()
    expect(await (await sourceIn(NAMES))([15.0, 48.62], [15.1, 48.7])).toBeNull()
    const way = await (await sourceIn(NAMES))([15.02, 48.62], [15.1, 48.7])
    expect(way!.lengthM).toBeCloseTo(distanceM(way!.points), 6)
  })
})

describe('a request that hangs', () => {
  afterEach(() => { vi.useRealTimers() })
  /** A reader whose answers the test gives by hand: `parts` sends bytes, null ends the file. */
  function byHand() {
    vi.useFakeTimers()
    const sent = new Map<string, { signal: AbortSignal; answer: () => (part: Uint8Array | null) => void }>()
    const read = courseDataReader('data', (url, { signal }) => new Promise<Response>((resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason as Error))
      sent.set(url, {
        signal,
        answer: () => {
          let push!: (part: Uint8Array | null) => void
          resolve(new Response(new ReadableStream({ start: (stream) => { push = (part) => { if (part) stream.enqueue(part); else stream.close() } } })))
          return push
        },
      })
    }), 1000)
    const outcomeOf = (path: string) => {
      const outcome = { is: 'waiting' }
      void failureOf(read(path)).then((failure) => { outcome.is = failure })
      return outcome
    }
    return { sent, outcomeOf }
  }

  it('without an answer is given up, and the connection with it', async () => {
    const { sent, outcomeOf } = byHand(), outcome = outcomeOf('a.bin')
    await vi.advanceTimersByTimeAsync(990)
    expect(outcome.is).toBe('waiting')
    await vi.advanceTimersByTimeAsync(20)
    expect(outcome.is).toBe('CourseDataError unreachable a.bin')
    expect(sent.get('data/a.bin')!.signal.aborted).toBe(true)
  })
  it('in the middle of a file is given up as well', async () => {
    const { sent, outcomeOf } = byHand(), outcome = outcomeOf('a.bin')
    const push = sent.get('data/a.bin')!.answer()
    push(Uint8Array.of(1))
    await vi.advanceTimersByTimeAsync(1010)
    expect(outcome.is).toBe('CourseDataError unreachable a.bin')
  })
  it('is another thing than a slow one, which gets as long as it needs', async () => {
    const { sent, outcomeOf } = byHand(), outcome = outcomeOf('a.bin')
    const push = sent.get('data/a.bin')!.answer()
    for (let i = 0; i < 20; i += 1) {
      push(Uint8Array.of(1))
      await vi.advanceTimersByTimeAsync(900)
    }
    expect(outcome.is).toBe('waiting')
    push(null)
    await vi.advanceTimersByTimeAsync(0)
    expect(outcome.is).toBe('none')
  })
  it('does not count while other files are still coming: the browser sends only a few at once', async () => {
    const { sent, outcomeOf } = byHand(), first = outcomeOf('a.bin'), queued = outcomeOf('b.bin')
    const push = sent.get('data/a.bin')!.answer()
    for (let i = 0; i < 5; i += 1) {
      push(Uint8Array.of(1))
      await vi.advanceTimersByTimeAsync(900)
    }
    push(null)
    await vi.advanceTimersByTimeAsync(0)
    expect([first.is, queued.is]).toEqual(['none', 'waiting'])
    sent.get('data/b.bin')!.answer()(null)
    await vi.advanceTimersByTimeAsync(0)
    expect(queued.is).toBe('none')
  })
})
