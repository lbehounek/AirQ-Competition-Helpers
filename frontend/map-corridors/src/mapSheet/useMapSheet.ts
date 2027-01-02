import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { pointNames, type CourseDrawing, type LngLat } from '@airq/shared-route-network'
import { SHEET_MS } from '../components/sheet/useSheet'
import type { DrawingStore } from '../drawing/drawingStore'
import { fitAround } from './fit'
import { centredAt, inView } from './geometry'
import { findingsOn } from './onSheet'
import type { CourseFindings } from './courseFindings'
import type { SheetNote } from './SheetPanel'
import { createSheetSteps } from './sheetSteps'
import { useSheetTexts } from './texts'
import { SCALES, SHEET_DEFAULTS, type MapSheet, type Orientation } from './types'

interface Options {
  /** The sheet the competition has; read once, when the drawing opens. */
  initial: MapSheet | null
  /** Gets every changed sheet to store it, null for none; never the one that was opened. */
  onSave?: (sheet: MapSheet | null) => unknown
  store: DrawingStore
  drawing: CourseDrawing
  /** The middle of the map on screen, and whether it is higher than wide. */
  view: () => { centre: LngLat | null; isTall: boolean }
  /** Bring places into view. */
  /** Bring places into view if they are not; with `always` fit the view to them. */
  show: (places: readonly LngLat[], always?: boolean) => void
  /** Open the panel at once: asked for from the photo map. */
  isOpenAtStart?: boolean
  /** Say something to screen readers. */
  say: (text: string) => void
}

/** Every place of a course: its points and the lines between them, which may go around farther. */
const placesOf = ({ points, legs }: CourseDrawing): LngLat[] => [...points.map(({ at }) => at), ...legs.flatMap(({ line }) => line)]

/**
 * The map sheet of a drawing: the sheet itself with its steps, in one line with those of the
 * course; whether its panel is open; and what of the course does not lie well on it.
 */
export function useMapSheet({ initial, onSave, store, drawing, view, show, say, isOpenAtStart = false }: Options) {
  const texts = useSheetTexts(), { t } = texts
  const [steps] = useState(() => createSheetSteps(initial, store))
  const { present: sheet } = useSyncExternalStore(steps.subscribe, steps.get)
  const [isOpen, setOpen] = useState(false)
  const [note, setNote] = useState<SheetNote | null>(null)

  // Stored after every step, also one taken back; looking at a competition stores nothing.
  const stored = useRef(sheet), save = useRef(onSave)
  useEffect(() => { save.current = onSave })
  useEffect(() => {
    if (stored.current === sheet) return
    stored.current = sheet
    void (async () => save.current?.(sheet))().catch((error: unknown) => console.error('[map sheet] the sheet was not saved:', error))
  }, [sheet])

  // Once more when the panel has come up: on a phone it takes the lower half of the map, and
  // the sheet that was in view a moment ago is partly under it.
  const latest = useRef({ sheet, show })
  useEffect(() => { latest.current = { sheet, show } })
  useEffect(() => {
    if (!isOpen) return
    const timer = setTimeout(() => { const now = latest.current; if (now.sheet) now.show(inView(now.sheet)) }, SHEET_MS + 100)
    return () => clearTimeout(timer)
  }, [isOpen])

  const findings = useMemo((): CourseFindings | null => {
    if (!sheet || !drawing.points.length) return null
    const names = pointNames(drawing), legLines = drawing.legs.map(({ line }) => line)
    return {
      ...findingsOn(sheet, drawing.points.map(({ id, at }, i) => ({ id, at, name: names[i] })), legLines),
      legNames: legLines.map((_, i) => `${names[i]} → ${names[i + 1]}`), legLines,
    }
  }, [sheet, drawing])

  /** One step with the sheet. What was said about the step before is no longer true. */
  const change = (next: MapSheet | null, said: string): boolean => {
    setNote(null)
    const isChanged = steps.change(next)
    if (isChanged) say(said)
    return isChanged
  }
  /** Put the sheet around the course and say how it went. */
  const fit = (like: MapSheet) => {
    const { sheet: fitted, fit: how } = fitAround(placesOf(drawing), like)
    change(fitted, t('say.moved'))
    const turned = fitted.orientation === like.orientation ? '' : ` ${t(`fit.turned.${fitted.orientation}`)}`
    const bigger = SCALES.filter((scale) => scale > like.scale).sort((a, b) => a - b).find((scale) => fitAround(placesOf(drawing), { ...like, scale }).fit !== 'no')
    const advice = [...(bigger ? [t('fit.advice.scale', { scale: texts.whole(bigger) })] : []), ...(like.paper === 'a4' ? [t('fit.advice.paper')] : [])].join(` ${t('fit.advice.or')} `) || t('fit.advice.none')
    setNote(how === 'clear' ? { severity: 'success', text: t('fit.clear') + turned }
      : how === 'inMargin' ? { severity: 'warning', text: t('fit.inMargin', { margin: texts.margin(like.marginNm) }) + turned }
        : { severity: 'error', text: t('fit.no', { paper: like.paper.toUpperCase(), scale: texts.whole(like.scale), advice }) })
    show(inView(fitted))
    return fitted
  }
  /** Open the panel. The first time the sheet appears at once: around the course, or in the middle of the view. */
  const open = () => {
    setOpen(true)
    if (sheet) return show(inView(sheet))
    const { centre, isTall } = view(), orientation: Orientation = isTall ? 'portrait' : 'landscape'
    const like: MapSheet = { ...SHEET_DEFAULTS, orientation, lng: centre?.[0] ?? 15, lat: centre?.[1] ?? 50 }
    const laid = drawing.points.length > 1 ? fit(like) : like
    if (laid === like) change(centredAt(like, [like.lng, like.lat]), '')
    // A new sheet is what the user wants to see: on a map of the whole country it would be a speck under its own handle.
    show(inView(laid), true)
    say(t('say.placed', { label: texts.labelOf(laid) }))
  }

  // Asked for before the map was there: opened as soon as the map can say where its middle is.
  const opener = useRef(open)
  useEffect(() => { opener.current = open })
  useEffect(() => {
    if (!isOpenAtStart) return
    let tries = 0
    const timer = setInterval(() => {
      if (view().centre || (tries += 1) > 40) { clearInterval(timer); opener.current() }
    }, 150)
    return () => clearInterval(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, for the drawing that was opened for the sheet
  }, [])

  return {
    sheet, isOpen, note, findings, steps, show,
    /** Fit the view to the sheet. Nothing does it unasked after the sheet was laid: the map is the user's. */
    zoom: () => { if (sheet) show(inView(sheet), true) },
    open,
    close: () => { setOpen(false); setNote(null) },
    /** Another paper, scale or band: the sheet stays where it is. */
    set: (part: Partial<MapSheet>) => { if (sheet) { const next = { ...sheet, ...part }; change(next, t('say.changed', { label: texts.labelOf(next) })) } },
    moveTo: (next: MapSheet) => change(next, t('say.moved')),
    fit: sheet && drawing.points.length ? () => { fit(sheet) } : undefined,
    centre: () => { const { centre } = view(); if (sheet && centre) change(centredAt(sheet, centre), t('say.moved')) },
    remove: () => { change(null, t('say.removed')); setOpen(false) },
  }
}
