// The map sheet for the screen of the drawing: what its map has to draw of it. The panel and
// the line among the messages are in inDrawing.tsx.
import type { RefObject } from 'react'
import type { CourseDrawing } from '@airq/shared-route-network'
import { LOWEST_CORRIDOR_LAYER } from '../drawing/corridors/CorridorLayers'
import type { CourseMap, CourseMapHandle } from '../drawing/CourseMap'
import type { MakeStep } from '../drawing/variants/useVariantActions'
import { SheetButton } from './SheetButton'
import { SheetOnMap } from './SheetOnMap'
import type { MapSheet } from './types'
import type { GrabMap } from './useEdgeGrab'
import { useMapSheet } from './useMapSheet'

interface Options {
  initial: MapSheet | null
  onSave?: (sheet: MapSheet | null) => unknown
  makeStep: MakeStep
  drawing: CourseDrawing
  /** The whole screen of the drawing, which says whether it is held upright. */
  room: RefObject<HTMLElement | null>
  map: RefObject<CourseMapHandle | null>
  say: (text: string) => void
  /** Open the panel at once: the drawing was opened for the sheet. */
  isOpenAtStart?: boolean
}

/** The map sheet for the screen of the drawing, with what its map has to draw of it. */
export function useSheetInDrawing({ room, map, ...rest }: Options) {
  const paper = useMapSheet({
    ...rest,
    view: () => ({ centre: map.current?.centre() ?? null, isTall: (room.current?.clientHeight ?? 0) > (room.current?.clientWidth ?? 1) }),
    // Who asked for less motion gets the new view at once.
    show: (places, always = false) => map.current?.show(places, { always, mayLieUnderTools: true, duration: typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 400 }),
  })
  return {
    ...paper,
    /** The two things the map of the drawing gets: the sheet in it and the button over it. `beforeOpen` closes what else is open. */
    onTheMap: (beforeOpen: () => void): Pick<Parameters<typeof CourseMap>[0], 'inMap' | 'onMap'> => ({
      inMap: ({ map: made, activeDrag, controller }) => paper.sheet && (
        <SheetOnMap map={made as unknown as GrabMap} sheet={paper.sheet} isHeld={paper.isOpen} beforeId={LOWEST_CORRIDOR_LAYER} activeDrag={activeDrag} controller={controller} onMove={paper.moveTo} />
      ),
      onMap: <SheetButton isOpen={paper.isOpen} hasSheet={paper.sheet !== null} onClick={() => { if (paper.isOpen) paper.close(); else { beforeOpen(); paper.open() } }} />,
    }),
  }
}
