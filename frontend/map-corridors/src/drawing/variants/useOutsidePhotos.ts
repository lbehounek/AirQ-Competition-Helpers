import { useEffect, useState } from 'react'
import type { DisciplineConfig } from '@airq/shared-route-core'
import type { CourseDrawing } from '@airq/shared-route-network'
import type { PlacedPhoto } from '../courseFeatures'
import { photosOutside } from './outsidePhotos'

/** The screen is drawn first, and a point that is being moved does not wait for a number nobody reads meanwhile. */
const QUIET_MS = 200

/** How many photos are outside the corridor of each drawing, null for one that is no course; undefined while it is counted. */
export function useOutsidePhotos(drawings: readonly CourseDrawing[], photos: readonly PlacedPhoto[], config: DisciplineConfig): readonly (number | null)[] | undefined {
  const [counted, setCounted] = useState<{ drawings: readonly CourseDrawing[]; photos: readonly PlacedPhoto[]; config: DisciplineConfig; outside: readonly (number | null)[] } | null>(null)
  useEffect(() => {
    if (!photos.length) return
    const timer = setTimeout(() => setCounted({ drawings, photos, config, outside: drawings.map((drawing) => photosOutside(drawing, photos, config)) }), QUIET_MS)
    return () => clearTimeout(timer)
  }, [drawings, photos, config])
  // A number of the drawing as it was before the last step must not stand beside the one of now.
  return counted && counted.drawings === drawings && counted.photos === photos && counted.config === config ? counted.outside : undefined
}
