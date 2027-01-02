import type { GeoJSON } from 'geojson'
import type { Discipline, UlClass } from '@airq/shared-discipline'
import type { DisciplineConfig } from '@airq/shared-route-core'
import type { CourseDrawing, ReadCourseData, SettledDrawing } from '@airq/shared-route-network'
import type { MapStyleId } from '../config/mapProviders'
import type { CourseVariantsStore } from '../hooks/useCourseVariants'
import type { MapSheet } from '../mapSheet/types'
import type { PlacedPhoto } from './courseFeatures'
import type { DrawingStore } from './drawingStore'

/** What the drawing needs from the application, and what it gives back. */
export interface DrawingModeProps {
  /** The drawing to go on with; `EMPTY_DRAWING` for a new course. Read once, when the drawing opens. */
  initial: CourseDrawing
  /** The drawing of the course in use, to know which variant that is; null or missing when there is none. */
  used?: CourseDrawing | null
  /** The steps made since the page was opened, with `initial` as the last of them. Without it they begin now. */
  history?: DrawingStore
  /** Variants of the course. Missing, or `closed`, where nothing is kept: then there is nothing of them on the screen. */
  variants?: CourseVariantsStore
  /** Opens the window that saves the whole competition into a file; missing where it cannot be saved. */
  onSaveToFile?: () => void
  /** Photos that are already placed, shown as grey dots. */
  photos: readonly PlacedPhoto[]
  discipline: Discipline
  /** The class of an ultralight competition. It decides only what the rules of LAA are checked for; the other disciplines have none. */
  ulClass: UlClass
  /** What the corridors of the course will be computed with, so that they can be shown beforehand. */
  corridorConfig: DisciplineConfig
  /** A course nothing can be taken over from, a file without a start: shown in grey, to be drawn over. */
  behind?: GeoJSON | null
  /**
   * Gets every changed drawing to store it, and never one the user did not change. May say
   * how it went: `false` or a rejected promise means it is not stored, and then the page is
   * not loaded anew over it.
   */
  onDraft: (drawing: CourseDrawing) => unknown
  /**
   * The user wants to use the course. Until the promise settles the button shows that it
   * works and the drawing cannot be changed; a rejected one is said, and the drawing goes on.
   */
  onApply: (drawing: SettledDrawing) => unknown
  onClose: () => void
  /** The base map of the competition; without it the first one that works. */
  mapStyleId?: string | null
  /** With it the user can change the base map. It gets only what the user picked, never a replacement. */
  onMapStyleChange?: (id: MapStyleId) => void
  /** The map sheet of the competition, null for none. Read once, when the drawing opens. */
  sheet?: MapSheet | null
  /**
   * Gets every changed sheet to store it, null when it was taken away. The sheet belongs to the
   * competition and not to the drawing, so it is stored at once and stays when the drawing is
   * closed without being used. Without it the drawing has no tool for the sheet.
   */
  onSheet?: (sheet: MapSheet | null) => unknown
  /** Open the panel of the sheet at once: the drawing was opened for it from the photo map. */
  isSheetAsked?: boolean
  /** What the printed sheet is named after. */
  competitionName?: string | null
  /** Where the course was loaded from; the save dialog of the Windows app opens there. */
  folder?: string | null
  /** Reads the map data and the airspace; for tests. */
  readData?: ReadCourseData
  /**
   * Stores everything that is not stored yet, waits for running imports, and loads the page
   * anew. `false` or a rejected promise means that something could not be stored, or that the
   * loading was stopped; then the page stays and the user is told. Without it the page is only loaded anew.
   */
  reload?: () => unknown
}
