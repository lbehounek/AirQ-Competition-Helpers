import { useMemo } from 'react'
import { Box } from '@mui/material'
import type { CourseDrawing } from '@airq/shared-route-network'
import { Layer, Marker, Source } from '../../mapEngine'
import { lineFeatures } from '../courseFeatures'
import { useTexts } from '../texts'
import { otherPoints, shortName } from './facts'

/** A drawing under the one on screen, and its name for the labels. */
export interface Compared { readonly name: string; readonly drawing: CourseDrawing }

const GREY = '#616161'

/**
 * The compared variant: a dashed grey line that lies under the course, so it is seen only where
 * the two differ. The source stays also without one, because adding it later would put it on top.
 */
export function ComparedLine({ compared }: { compared: Compared | null }) {
  const data = useMemo(() => lineFeatures(compared?.drawing.legs.map(({ line }) => line) ?? []), [compared])
  return (
    <Source id="course-compared" type="geojson" data={data}>
      <Layer id="course-compared-casing" type="line" layout={{ 'line-join': 'round', 'line-cap': 'round' }} paint={{ 'line-color': '#fff', 'line-width': 7, 'line-opacity': 0.85 }} />
      <Layer id="course-compared-line" type="line" paint={{ 'line-color': GREY, 'line-width': 4, 'line-dasharray': [1.8, 1.2] }} />
    </Source>
  )
}

/** Its points that are elsewhere than those of the course: "A · TP 3". Only marks, a click goes through them to the map. */
export function ComparedPoints({ compared: { name, drawing }, course }: { compared: Compared; course: CourseDrawing }) {
  const { pointName } = useTexts()
  const points = useMemo(() => otherPoints(course, drawing), [course, drawing]), short = shortName(name)
  return points.map(({ name: point, at, isAbove }, i) => (
    <Marker key={`${i} ${at.join()}`} longitude={at[0]} latitude={at[1]} anchor="center" style={{ zIndex: 0, pointerEvents: 'none' }}>
      <Box data-testid="compared-point" aria-hidden sx={{ position: 'relative', width: 16, height: 16, borderRadius: '50%', border: `4px solid ${GREY}`, bgcolor: '#fff' }}>
        <Box sx={{ position: 'absolute', ...(isAbove ? { bottom: 15 } : { top: 15 }), left: '50%', transform: 'translateX(-50%)', px: 0.75, py: '1px', borderRadius: '10px', bgcolor: GREY, color: '#fff', font: '600 11.5px Inter, Roboto, Arial, sans-serif', whiteSpace: 'nowrap' }}>{short} · {pointName(point)}</Box>
      </Box>
    </Marker>
  ))
}
