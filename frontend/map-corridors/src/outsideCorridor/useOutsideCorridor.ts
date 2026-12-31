import { useCallback, useMemo, useState } from 'react'
import type { GroundMarker, PhotoMarker } from '@airq/shared-route-core'
import type { CourseUndo } from '../routeImport/useCourseChange'
import { placeKey, stillOutside, type OutsidePlace } from './outsidePlaces'

/** What the message about a changed course says about the photos and signs outside the corridor. */
export interface OutsideNotice {
  photos: number
  signs: number
  /** They are highlighted on the map now. */
  isShown: boolean
  onToggle: () => void
}

/** One object for all the time when nothing is highlighted, for the memo of the map. */
const NONE: ReadonlySet<string> = new Set()

/**
 * The photos and signs that the last change of the course has left outside the corridor: how
 * many are left, and showing them on the map. They stay highlighted while the user goes
 * through them one by one, each until it is dealt with, and all until he switches it off or
 * the message is gone.
 */
export function useOutsideCorridor({ undo, photos, signs, onShow }: {
  /** The last change; null when there is none, or its message was closed. */
  undo: CourseUndo | null
  photos: readonly PhotoMarker[]
  signs: readonly GroundMarker[]
  /** Bring them into view. */
  onShow: (places: readonly OutsidePlace[]) => void
}): { highlighted: ReadonlySet<string>; notice: OutsideNotice | null } {
  /** The change whose places are shown: those of the next one are not shown by themselves. */
  const [shownOf, setShownOf] = useState<CourseUndo | null>(null)
  const isShown = undo !== null && shownOf === undo
  const left = useMemo(() => (undo ? stillOutside(undo.outside, photos, signs) : []), [undo, photos, signs])
  // The map is drawn again only when the set is another one, not at every edit of a photo.
  const keys = isShown ? left.map(placeKey).join('\n') : ''
  const highlighted = useMemo(() => (keys ? new Set(keys.split('\n')) : NONE), [keys])
  const onToggle = useCallback(() => {
    setShownOf(isShown ? null : undo)
    if (!isShown) onShow(left)
  }, [isShown, undo, left, onShow])
  return {
    highlighted,
    notice: left.length > 0
      ? { photos: left.filter(({ kind }) => kind === 'photo').length, signs: left.filter(({ kind }) => kind === 'sign').length, isShown, onToggle }
      : null,
  }
}
