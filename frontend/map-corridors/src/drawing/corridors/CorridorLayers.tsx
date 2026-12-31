import { useEffect, useMemo, useRef, useState } from 'react'
import type { Feature, FeatureCollection, LineString, Position } from 'geojson'
import type { DisciplineConfig } from '@airq/shared-route-core'
import type { CourseDrawing } from '@airq/shared-route-network'
import { Layer, Source } from '../../mapEngine'
import { createCorridorMaker } from './corridorMaker'
import type { CorridorPreview } from './corridorPreview'

/** The lowest layer here; the airspace goes under it. */
export const LOWEST_CORRIDOR_LAYER = 'course-corridor-fill'

const GREEN = '#00a040'

/** Written exactly like this, or Vite does not see that there is a worker to build. */
const startWorker = () => new Worker(new URL('./corridors.worker.ts', import.meta.url), { type: 'module' })

const placesOf = ({ geometry }: Feature): Position[] => (geometry as LineString).coordinates

/** The corridors as faint areas between their borders, the borders and the gates; `kind` says which layer draws what. */
function featuresOf(made: CorridorPreview | null): FeatureCollection {
  if (!made) return { type: 'FeatureCollection', features: [] }
  const line = (kind: string) => (one: Feature): Feature => ({ type: 'Feature', properties: { kind }, geometry: one.geometry })
  // The two borders of a corridor always come together (declaredCourse.ts). In precision
  // flying the right one is the track itself, which is drawn already.
  const areas = made.left.map((left, i): Feature => {
    const ring = [...placesOf(left), ...[...placesOf(made.right[i])].reverse()]
    return { type: 'Feature', properties: { kind: 'area' }, geometry: { type: 'Polygon', coordinates: [[...ring, ring[0]]] } }
  })
  return { type: 'FeatureCollection', features: [...areas, ...[...made.left, ...made.right].map(line('border')), ...made.gates.map(line('gate'))] }
}

/**
 * The corridors and gates the course will have, faint under it. A component of its own, so
 * that they are drawn as soon as they are computed, without the whole map again. Null draws
 * none; the layers stay, because adding and removing them makes the map blink.
 */
export function CorridorLayers({ drawing, config }: { drawing: CourseDrawing | null; config: DisciplineConfig | null }) {
  const [made, setMade] = useState<CorridorPreview | null>(null)
  const maker = useRef<ReturnType<typeof createCorridorMaker> | null>(null)
  useEffect(() => {
    maker.current = createCorridorMaker(startWorker, setMade)
    return () => maker.current?.close()
  }, [])
  useEffect(() => { if (drawing && config) maker.current?.make({ drawing, config }) }, [drawing, config])
  const data = useMemo(() => featuresOf(drawing ? made : null), [drawing, made])
  return (
    <Source id="course-corridor" type="geojson" data={data}>
      <Layer id={LOWEST_CORRIDOR_LAYER} type="fill" filter={['==', ['get', 'kind'], 'area']} paint={{ 'fill-color': GREEN, 'fill-opacity': 0.1 }} />
      <Layer id="course-corridor-border" type="line" filter={['==', ['get', 'kind'], 'border']} paint={{ 'line-color': GREEN, 'line-width': 1.4, 'line-opacity': 0.75 }} />
      <Layer id="course-corridor-gate" type="line" filter={['==', ['get', 'kind'], 'gate']} paint={{ 'line-color': GREEN, 'line-width': 3, 'line-opacity': 0.85 }} />
    </Source>
  )
}
