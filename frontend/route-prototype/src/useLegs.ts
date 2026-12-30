import { useEffect, useRef, useState } from 'react'
import { createTileSource, LAYERS, legOptions, type Layer, type LegOption, type LngLat, type Network, type TileSource } from '@airq/shared-route-network'

const read = async (path: string) => {
  const response = await fetch(`network/${path}`)
  if (!response.ok) throw new Error(`${path}: ${response.status}`)
  return response.arrayBuffer()
}
const keyOf = (from: LngLat, to: LngLat) => `${from}|${to}`
/** Room around a leg for a way that goes around, by the length of the leg. */
const MARGIN_KM = 8

/** Every usable way of each leg; null for a leg still being worked out. */
export function useLegs(points: readonly LngLat[], attempt: number) {
  const source = useRef<Promise<TileSource> | null>(null)
  const cache = useRef(new Map<string, LegOption[]>())
  const [, redraw] = useState(0)
  const [state, setState] = useState<{ busy: boolean; failed: boolean; bytes: number; ms: number; data: string }>({ busy: false, failed: false, bytes: 0, ms: 0, data: '' })

  useEffect(() => {
    let current = true
    const run = async () => {
      setState((before) => ({ ...before, busy: true, failed: false }))
      try {
        source.current ??= createTileSource(read)
        const tiles = await source.current
        let ms = 0
        for (let i = 1; i < points.length && current; i += 1) {
          const leg = [points[i - 1], points[i]] as const
          if (cache.current.has(keyOf(...leg))) continue
          const networks = Object.fromEntries(await Promise.all(LAYERS.map(async (layer) => [layer, await tiles.load(layer, leg, MARGIN_KM)]))) as Record<Layer, Network>
          const started = performance.now()
          cache.current.set(keyOf(...leg), legOptions(networks, ...leg))
          ms += performance.now() - started
          redraw((count) => count + 1)
        }
        if (current) setState((before) => ({ busy: false, failed: false, bytes: tiles.bytes(), ms: ms || before.ms, data: tiles.index.data }))
      } catch {
        source.current = null
        if (current) setState((before) => ({ ...before, busy: false, failed: true }))
      }
    }
    void run()
    return () => { current = false }
  }, [points, attempt])

  return { ...state, legs: points.slice(1).map((to, i) => cache.current.get(keyOf(points[i], to)) ?? null) }
}
