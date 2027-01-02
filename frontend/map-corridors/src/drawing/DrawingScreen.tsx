import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Alert, Box, Button, CircularProgress, Paper, Stack, Typography, type SxProps } from '@mui/material'
import AddLocationAltIcon from '@mui/icons-material/AddLocationAlt'
import AltRouteIcon from '@mui/icons-material/AltRoute'
import CheckIcon from '@mui/icons-material/Check'
import CloseIcon from '@mui/icons-material/Close'
import GavelIcon from '@mui/icons-material/Gavel'
import PlaceIcon from '@mui/icons-material/Place'
import RedoIcon from '@mui/icons-material/Redo'
import RefreshIcon from '@mui/icons-material/Refresh'
import SystemUpdateAltIcon from '@mui/icons-material/SystemUpdateAlt'
import UndoIcon from '@mui/icons-material/Undo'
import {
  appendPoint, applyProblems, areasOnTheWay, breaches, chooseWay, insertPoint, isInside, isKept, isSameCourse, keepAllStraight, keepStraight, leaves, limitsOf,
  measureLeg, movePoint, nearestOnLine, newPointId, pointNames, removePoint, setScenic, settled, type CourseDrawing, type LngLat,
} from '@airq/shared-route-network'
import { MapStyleSelector } from '../components/MapStyleSelector'
import { SheetHandle } from '../components/sheet/SheetHandle'
import { useIsNarrow } from '../components/sheet/useIsNarrow'
import { SHEET_MS, useSheet } from '../components/sheet/useSheet'
import { useMapStyle } from '../hooks/useMapStyle'
import { useAirspaceChoice } from '../airspaceChoice/useAirspaceChoice'
import { SheetInDrawing, SheetInList } from '../mapSheet/inDrawing'
import { useSheetInDrawing } from '../mapSheet/useSheetInDrawing'
import { AirspaceChoice, AirspaceIcon, areasAt, groupOf, inOrder, useAirspace, useAirspaceNotice } from './airspace'
import { middleOf } from './courseFeatures'
import { readCourseData } from './courseData'
import { CourseMap, type CourseMapHandle } from './CourseMap'
import { CoursePanel, CourseSummary, type LegNote, type LegView, type Offer, type OffersView } from './CoursePanel'
import { interpretDrawingKey, type DrawingKey } from './drawingKeys'
import { BESIDE, FINGER_BUTTONS, NARROW_PX, ROOM } from './layout'
import type { LegEnds, LegNear } from './legSearcher'
import { speedOf } from './legNumbers'
import type { LinesView } from './LineMoves'
import type { Wanted } from './legWorker'
import { jumpsOf, linesAt, moveOnto, stepsFor, tryStep, type Leads, type LineMove } from './ontoLine'
import { RulesDialog } from './RulesDialog'
import { changeBy, isLeft, isLeftAsOlder, legToMove, pointsOff, stillThere, suggestedWays, withSuggestion, type SuggestedWay } from './suggestion'
import { useTexts } from './texts'
import { Tool, ToolBar } from './ToolBar'
import type { DrawingModeProps } from './types'
import { useDrawing } from './useDrawing'
import { useRemembered } from './useRemembered'
import { isSameRules, movedText, OPEN_BOX, reasonOf, rowId, rulesName } from './wording'

/** The selected row. A leg is known by the point it starts in, because its number changes. */
type Selected = { kind: 'point'; id: string } | { kind: 'leg'; id: string; at?: LngLat }

/** A button that is pointed at under the selected leg: a way, or with `isMove` a step that puts points onto a line. */
interface Hint { leg: string; along: Offer['along']; isMove?: boolean }

const isSamePlace = (a: LngLat, b: LngLat) => a[0] === b[0] && a[1] === b[1]
const endsOf = ({ points }: CourseDrawing, leg: number): LegEnds => ({ from: points[leg].at, to: points[leg + 1].at })

/** The whole drawing mode: tools, map and the list of the course. Fills its parent. */
export default function DrawingScreen({
  initial, photos, discipline, corridorConfig, behind, onDraft, onApply, onClose, mapStyleId, onMapStyleChange, readData = readCourseData, reload = () => window.location.reload(),
  sheet: openedSheet = null, onSheet, isSheetAsked = false, competitionName = null, folder = null,
}: DrawingModeProps) {
  const texts = useTexts(), { t, km, addedKm, count } = texts
  const { store, worker, drawing } = useDrawing(initial, readData, onDraft)
  // A click must not add a point to a course somebody has just opened to look at.
  const [adding, setAdding] = useState(initial.course === null || !initial.points.length)
  const [selected, setSelected] = useState<Selected | null>(null)
  const [aiming, setAiming] = useState(false)
  const [note, setNote] = useState<LegNote | null>(null)
  /** `showsLeg`: with a button to the first leg whose points can be moved onto a line, as soon as one is known. */
  const [message, setMessage] = useState<{ severity: 'info' | 'error'; text: string; canTakeBack?: boolean; showsLeg?: boolean } | null>(null)
  const [said, setSaid] = useState('')
  const [isRulesOpen, setRulesOpen] = useState(false)
  /** The choice of airspace lies over the list of the course, never over the map it changes. */
  const [isAirspaceOpen, setAirspaceOpen] = useState(false)
  /** The place whose airspace the card on the map lists. */
  const [askedAt, setAskedAt] = useState<LngLat | null>(null)
  const [hint, setHint] = useState<Hint | null>(null)
  const [suggesting, setSuggesting] = useState<{ legs: readonly LegEnds[] } | null>(null)
  /** What was suggested and waits for a yes. It is no part of the drawing yet. */
  const [suggested, setSuggested] = useState<readonly SuggestedWay[] | null>(null)
  const [busy, setBusy] = useState<'applying' | 'reloading' | null>(null)
  const airspace = useAirspace(readData)
  const [groups, setGroups] = useAirspaceChoice()
  const [showsCorridors, setShowsCorridors] = useRemembered('airq.drawing.corridors', (stored) => stored !== 'false')
  // In this browser and not with the course: a stored drawing has a form of its own that older
  // versions of the app read as well, and another speed is no change of the course.
  const [speed, setSpeed] = useRemembered('airq.drawing.speedKt', speedOf)
  const [styleId, setStyleId, styles] = useMapStyle({ preferredId: mapStyleId, onChange: onMapStyleChange ?? (() => {}) })
  // On a phone the list is a sheet over the lower part of the map, at first only its line.
  const room = useRef<HTMLDivElement>(null)
  const isSheet = useIsNarrow(room, NARROW_PX)
  // The choice of airspace needs room, whatever the list has.
  const map = useRef<CourseMapHandle>(null)
  /** The map sheet of the competition; its steps are taken back in one line with those of the drawing. */
  const paper = useSheetInDrawing({ initial: openedSheet, onSave: onSheet, store, drawing, room, map, say: setSaid, isOpenAtStart: isSheetAsked && !!onSheet })
  const canUndo = paper.steps.canUndo(), canRedo = paper.steps.canRedo()
  const sheet = useSheet({ isRaised: isAirspaceOpen || paper.isOpen, onRoom: () => map.current?.fillRoom() })
  const isFolded = isSheet && sheet.isFolded
  const panel = useRef<HTMLDivElement>(null)
  const airspaceButton = useRef<HTMLButtonElement>(null)
  /** Where the focus goes after the next render: to what was just edited. */
  const focusNext = useRef<string | null>(null)

  const names = pointNames(drawing)
  const indexOf = (id: string) => drawing.points.findIndex((point) => point.id === id)
  const selectedLeg = selected?.kind === 'leg' && indexOf(selected.id) < drawing.legs.length ? indexOf(selected.id) : -1
  const selectedPoint = selected?.kind === 'point' && indexOf(selected.id) >= 0 ? selected.id : null
  const leg = drawing.legs[selectedLeg] as CourseDrawing['legs'][number] | undefined

  /** Select a row, or nothing. What was open over the list or the map belonged to what was done before. */
  const select = (next: Selected | null) => {
    setSelected(next)
    setAskedAt(null)
    if (next) { setAirspaceOpen(false); paper.close() }
  }

  /** Picked on the map: what can be done with it is in the list, so that comes up. */
  const pick = (next: Selected, at: LngLat) => {
    setNote(null)
    select(next)
    if (!isFolded) return
    sheet.setHeight('half')
    // The map gets lower, and what was picked must not end under the list.
    setTimeout(() => map.current?.keep(at), SHEET_MS + 50)
  }

  // ---- What the panel and the map show about the legs
  const areas = useMemo(() => inOrder(airspace.file?.areas ?? []), [airspace.file])
  /** Only the map can leave some out. A leg that hides one it crosses would be read as a leg that crosses none. */
  const drawnAreas = useMemo(() => areas.filter((area) => groups.includes(groupOf(area))), [areas, groups])
  /** All of them, also of kinds the map does not show: nobody must read the card as "nothing else is here". */
  const asked = useMemo(() => (askedAt ? { at: askedAt, areas: areasAt(askedAt, areas) } : null), [askedAt, areas])
  const measured = useMemo(() => drawing.legs.map(({ line }) => measureLeg(line)), [drawing.legs])
  const crossed = useMemo(() => drawing.legs.map(({ line }) => areasOnTheWay(line, areas)), [drawing.legs, areas])
  /** How far the data about airspace reach; null while nobody knows, also in files made before 2027-01-01. */
  const covered = airspace.file?.covered?.length ? airspace.file.covered : null
  const isOutside = useMemo(() => drawing.legs.map(({ line }) => covered !== null && leaves(line, covered)), [drawing.legs, covered])
  const allCrossed = useMemo(() => [...new Set(crossed.flat())], [crossed])
  const totalM = measured.reduce((sum, { lengthM }) => sum + lengthM, 0)
  const isSettled = drawing.legs.every(({ state }) => state === 'done')
  const broken = useMemo(() => {
    const limits = limitsOf(drawing.rules)
    return limits && isSettled ? breaches(measured, limits) : null
  }, [drawing.rules, isSettled, measured])
  // The tiles of the map data reach over the border, and there they are empty. So a place abroad
  // is told by the border as well, or the reason would be that nothing leads there.
  const isAbroad = (at: LngLat) => covered !== null && !isInside(at, covered)
  /** What lies near the ends of a lost leg, undefined while or where nobody knows. */
  const nearLost = (of: CourseDrawing, i: number): LegNear | undefined => {
    const { state, along } = of.legs[i], ends = endsOf(of, i)
    return state === 'lost' && along !== 'own' && !isAbroad(ends.from) && !isAbroad(ends.to) ? worker.near(ends, along) : undefined
  }
  const legViews: LegView[] = measured.map(({ lengthM }, i) => ({ lengthM, near: nearLost(drawing, i), areas: crossed[i], isOutside: isOutside[i], breaches: broken?.filter((breach) => 'at' in breach && breach.at === i) ?? [] }))

  // ---- The ways of the selected leg, and of all legs while a course is being suggested
  const active = leg ? endsOf(drawing, selectedLeg) : null
  const found = active ? worker.offers(active) : undefined
  const offers = offersOf(drawing, selectedLeg, initial, found?.options)
  const hinted = hint && !hint.isMove && hint.leg === selected?.id ? offers.find(({ along }) => along === hint.along) ?? null : null
  const hasOnlyStraight = offers.length === 1 && active !== null && (isAbroad(active.from) || isAbroad(active.to))
  const near = found?.hasData && active && !isAbroad(active.from) && !isAbroad(active.to) ? found.near : null
  const nowLeg = drawing.legs[selectedLeg]
  const leads: Leads = (way) => { const known = worker.way(way, way.along); return known === undefined ? (worker.hasFailed(way) ? 'failed' : undefined) : known !== null }
  const nearby = near && nowLeg ? linesAt(drawing, selectedLeg, near, offers.map(({ along }) => along), leads) : null
  const own = near && nowLeg && nowLeg.along !== 'straight' && nowLeg.along !== 'own' ? tryStep(drawing, stepsFor(drawing, selectedLeg, near, nowLeg.along), leads) : null
  const steps = [...(own?.wanted ?? []), ...(nearby?.wanted ?? [])], isTrying = steps.length > 0
  const lines: LinesView | null = near && nowLeg && nearby && !isTrying ? { ...nearby, jumps: jumpsOf(nowLeg, near), own: own?.move ?? null } : null
  /** What a suggestion goes by: the offers of each leg, undefined for those not searched and those it leaves alone. */
  const offersIn = (of: CourseDrawing) => of.legs.map((one, i) => { const known = worker.offers(endsOf(of, i)); return isLeft(one, known) ? undefined : known })
  const leavesOlder = (of: CourseDrawing) => of.legs.some((one, i) => isLeftAsOlder(one, worker.offers(endsOf(of, i))))
  const toMove = message?.showsLeg ? legToMove(drawing, offersIn(drawing), isAbroad, leads) : null
  // Why a leg is lost is not stored with it, so for a drawing that is opened again it is looked up, last of all.
  const unexplained = drawing.legs.flatMap((one, i) => (one.state === 'lost' && one.along !== 'own' && !worker.near(endsOf(drawing, i), one.along) ? [endsOf(drawing, i)] : []))
  const wantedKey = JSON.stringify([...(active ? [active] : []), ...steps, ...(suggesting?.legs ?? []), ...(toMove?.wanted ?? []), ...unexplained])
  useEffect(() => { worker.want(JSON.parse(wantedKey) as Wanted[]) }, [worker, wantedKey])
  const hintedMove = (hint?.isMove && hint.leg === selected?.id && lines
    && [...(lines.own ? [lines.own] : []), ...lines.moves].find(({ along }) => along === hint.along)) || null
  const offersView: OffersView = {
    offers, lines,
    state: isTrying ? 'searching' : found ? (found.hasData && !hasOnlyStraight ? 'known' : 'abroad') : active && worker.hasFailed(active) ? 'failed' : 'searching',
  }

  /** Always of the drawing as it is now: the user may go on drawing before the answer. */
  const change = useMemo(() => (suggested ? changeBy(drawing, suggested) : null), [drawing, suggested])
  const suggestedLines = useMemo(() => change?.legs.map(({ along, line }) => ({ along, points: line })) ?? NOTHING, [change])

  /** So many points no suggestion can lead through. */
  const suggestedOff = change ? pointsOff(drawing, offersIn(drawing), isAbroad).length : 0

  // ---- Saying what happened
  /** An alert, so screen readers say it by themselves; the next edit takes it away. */
  const tellUser = (severity: 'info' | 'error', text: string, more: { canTakeBack?: boolean; showsLeg?: boolean } = {}) => setMessage({ severity, text, ...more })
  const latestTexts = useRef(texts), latestNear = useRef(nearLost)
  useEffect(() => { latestTexts.current = texts; latestNear.current = nearLost })
  useEffect(() => {
    // The end of a search comes by itself, so somebody who does not see the list has to hear it.
    let before = store.get().present
    return store.subscribe(() => {
      const now = store.get().present, was = before
      before = now
      const { t: say, km: length } = latestTexts.current, pointsNow = pointNames(now)
      const ended = now.legs.flatMap((one, i) => {
        const old = was.points[i]?.id === now.points[i].id ? was.legs[i] : undefined
        if (old?.state !== 'searching' || one.state === 'searching') return []
        const between = { from: pointsNow[i], to: pointsNow[i + 1] }
        return [one.state === 'done'
          ? say('say.found', { ...between, length: length(measureLeg(one.line).lengthM) })
          : say('say.lost', { ...between, reason: reasonOf(one, between, latestNear.current(now, i), latestTexts.current) })]
      })
      if (ended.length) setSaid(ended.join(' '))
    })
  }, [store])

  useEffect(() => {
    const id = focusNext.current
    focusNext.current = null
    if (id) document.getElementById(id)?.focus()
  })
  const selectedRow = selected && rowId(selected.kind, selected.id)
  useEffect(() => {
    // Picked on the map, it may be far down in the list. Its head goes to the top, because
    // what opens under it is often higher than the whole panel of a phone.
    const head = selectedRow && document.getElementById(selectedRow), list = panel.current
    if (!head || !list) return
    const row = head.parentElement!.getBoundingClientRect(), view = list.getBoundingClientRect()
    if (row.top < view.top || row.bottom > view.bottom) list.scrollTop += head.getBoundingClientRect().top - view.top - list.querySelector('[data-messages]')!.clientHeight - 4
  }, [selectedRow, isFolded])

  // ---- Edits
  /** One step of the user. What was said about the step before it is no longer true. */
  const edit = (change: (now: CourseDrawing) => CourseDrawing, say?: string): boolean => {
    setMessage(null)
    setNote(null)
    const isChanged = store.edit(change)
    if (isChanged) paper.steps.drawingStepped()
    if (isChanged && say) setSaid(say)
    return isChanged
  }
  const addPoint = (at: LngLat) => {
    const id = newPointId(), last = drawing.points.at(-1)
    edit((now) => appendPoint(now, { id, at }), t('say.added', { name: drawing.points.length ? 'FP' : 'SP' }))
    // The ways of the new leg are what the user wants to see next.
    select(last ? { kind: 'leg', id: last.id } : null)
  }
  const move = (id: string, at: LngLat) => {
    if (edit((now) => movePoint(now, id, at), t('say.moved', { name: names[indexOf(id)] }))) select({ kind: 'point', id })
  }
  const insertInto = (index: number, at: LngLat, withFocus: boolean) => {
    const id = newPointId()
    if (!edit((now) => insertPoint(now, index + 1, { id, at }))) return
    setSaid(t('say.added', { name: pointNames(store.get().present)[index + 1] }))
    select({ kind: 'point', id })
    if (withFocus) focusNext.current = rowId('point', id)
  }
  /** `withFocus`: the focus was in the list, so it goes on to the neighbour and not to the top of the page. */
  const remove = (id: string, withFocus: boolean) => {
    const index = indexOf(id), neighbour = drawing.points[index - 1] ?? drawing.points[index + 1]
    if (!edit((now) => removePoint(now, id), t('say.deleted', { name: names[index] }))) return
    select(null)
    if (neighbour && withFocus) focusNext.current = rowId('point', neighbour.id)
  }
  /** What the last edit did to the corridor of the selected leg, in words; empty for nothing. */
  const corridorSince = (before: CourseDrawing): string => {
    const was = before.legs[selectedLeg]?.scenic, is = store.get().present.legs[selectedLeg]?.scenic
    return is === was ? '' : t(is ? 'leg.scenicNow' : 'leg.corridorNow')
  }
  const choose = (offer: Offer) => {
    setHint(null)
    const { present } = store.get()
    const take = (now: CourseDrawing) => chooseWay(now, selectedLeg, offer, found?.dataVersion)
    if (offer.along === leg?.along && isSameCourse(take(present), present)) {
      // The way it has already. Nothing to undo, but from now on it is the user's own choice.
      store.settle((now) => (now === present ? take(now) : now))
      return
    }
    if (!edit(take)) return
    const change = corridorSince(present)
    setNote(change ? { text: change } : null)
    setSaid(`${t(`along.${offer.along}`)}, ${km(offer.lengthM)}. ${change}`)
  }
  /** Put the points of the leg onto a line, and the leg along it: what the button says, in one step. */
  const moveToLine = (move: LineMove) => {
    setHint(null)
    const { present } = store.get()
    if (!edit((now) => moveOnto(now, move))) return
    const text = [movedText(move, texts), corridorSince(present)].filter(Boolean).join(' ')
    setSaid(text)
    setNote({ text, canTakeBack: true })
    // The button is gone with what it did.
    focusNext.current = rowId('leg', move.leg)
  }
  const straighten = (index: number) => {
    const { id } = drawing.points[index]
    if (!edit((now) => keepStraight(now, index), `${t('along.straight')}. ${t('leg.corridorNow')}`)) return
    select({ kind: 'leg', id })
    setNote({ text: t('leg.corridorNow') })
    focusNext.current = rowId('leg', id)
  }
  const insertAt = leg ? nearestOnLine(leg.line, selected?.kind === 'leg' && selected.at ? selected.at : middleOf(leg.line)).at : null

  /** One step back or forth. */
  const step = useCallback((direction: 'undo' | 'redo') => {
    if (!paper.steps[direction]()) return
    setMessage(null)
    setNote(null)
    setSaid(latestTexts.current.t(direction === 'undo' ? 'say.undone' : 'say.redone'))
  }, [paper.steps])
  const setAddingTo = (isOn: boolean) => {
    setAdding(isOn)
    setAskedAt(null)
    if (!isOn) setSaid(t('say.addingEnded'))
  }
  const closeAirspace = () => {
    setAirspaceOpen(false)
    airspaceButton.current?.focus()
  }
  /** The buttons of a suggestion go away with it, so the focus goes back to where it was asked for. */
  const dropSuggestion = () => {
    setSuggested(null)
    focusNext.current = SUGGEST_BUTTON
  }
  /** One step out: what is open over the drawing, then the selection, then adding points. */
  const escape = () => {
    if (askedAt) setAskedAt(null)
    else if (paper.isOpen) paper.close()
    else if (isAirspaceOpen) closeAirspace()
    else if (change) dropSuggestion()
    else if (selected) select(null)
    else if (adding) setAddingTo(false)
  }
  /** Do what a key means; false when it means nothing now, and then the browser may have it. */
  const press = (key: DrawingKey, target: EventTarget | null): boolean => {
    if (busy) return false
    if (key === 'undo' || key === 'redo') step(key)
    else if (key === 'escape') escape()
    else if (key === 'finish' && adding) setAddingTo(false)
    else if (key === 'delete' && selectedPoint) remove(selectedPoint, target instanceof Node && panel.current!.contains(target))
    else return false
    return true
  }
  const latestPress = useRef(press)
  useEffect(() => { latestPress.current = press })
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      // The tour covers the screen; its keys are its own.
      const key = document.body.classList.contains('driver-active') ? null : interpretDrawingKey(event)
      if (key && latestPress.current(key, event.target)) event.preventDefault()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  // ---- Longer work
  const suggestion = useRef<object | null>(null)
  const stopSuggesting = () => { suggestion.current = null; setSuggesting(null); setSuggested(null) }
  const suggestCourse = async () => {
    const ends = drawing.legs.map((_, i) => endsOf(drawing, i))
    const legs = ends.filter((_, i) => !isKept(drawing.legs[i])), run = { legs }
    setMessage(null)
    setSuggested(null)
    if (!legs.length) return tellUser('info', t('suggest.allKept'))
    suggestion.current = run
    setSuggesting(run)
    worker.retry() // what failed before may work now
    await worker.whenFound(legs)
    if (suggestion.current !== run) return // stopped, or closed in the meantime
    stopSuggesting()
    if (!legs.some(worker.offers)) return tellUser('error', t('suggest.failed'))
    const known = offersIn(drawing)
    /** What the legs that stay as they are go along; null for those to suggest something for. */
    const kept = drawing.legs.map((one, i) => (isLeft(one, worker.offers(ends[i])) ? one.along : null))
    const ways = suggestedWays(drawing, known, kept), { present } = store.get(), found = changeBy(present, ways)
    if (!found) {
      // The user may have gone on drawing: a point that is gone or elsewhere now is not counted.
      const off = stillThere(pointsOff(drawing, known, isAbroad), present).length, why = off ? t('suggest.off', { points: count('off', off) }) : t('suggest.rule')
      return tellUser('info', [t('suggest.same'), why, ...(present.legs.some(isKept) && !off ? [t('suggest.kept')] : []), ...(leavesOlder(present) ? [t('suggest.older')] : [])].join(' '), { showsLeg: true })
    }
    setSuggested(ways)
    map.current?.show(found.legs.flatMap(({ line }) => line))
  }
  const acceptSuggestion = () => {
    if (!suggested || !edit((now) => withSuggestion(now, suggested))) return
    dropSuggestion()
    tellUser('info', t('suggest.done'), { canTakeBack: true })
  }
  useEffect(() => () => { suggestion.current = null }, [])

  const problems = applyProblems(drawing)
  const apply = async () => {
    const ready = settled(drawing)
    if (busy) return
    if (!ready) {
      // In a folded list there is nothing to lead to yet.
      if (isFolded) { focusNext.current = OPEN_BOX; sheet.setHeight('half') } else document.getElementById(OPEN_BOX)?.focus()
      return
    }
    setBusy('applying')
    setMessage(null)
    // What the user made now would be in the drawing but not in the course, and would go away
    // with the drawing. So would a suggestion that ends meanwhile.
    store.hold(true)
    stopSuggesting()
    try {
      await onApply(ready)
    } catch (error) {
      console.error('[drawing] the course was not used:', error)
      tellUser('error', t('apply.failed'))
    }
    store.hold(false)
    setBusy(null)
  }
  const saveAndReload = async () => {
    if (busy) return
    setBusy('reloading')
    store.hold(true)
    stopSuggesting()
    try {
      // What was opened and not changed is stored already, or was never meant to be. Held until
      // the page is gone, unless something could not be stored.
      if ((drawing === initial || await onDraft(drawing) !== false) && await reload() !== false) return
    } catch (error) {
      console.error('[drawing] the page was not loaded anew:', error)
    }
    store.hold(false)
    setBusy(null)
    tellUser('error', t('data.saveFailed'))
  }

  const airspaceNotice = useAirspaceNotice(airspace, () => void saveAndReload())
  const failure = worker.failure()
  const legToShow = toMove?.leg !== undefined ? indexOf(toMove.leg) : -1
  /** Open a leg in the list and on the map, from a message about it. */
  const showLeg = (index: number) => {
    setMessage(null)
    setNote(null)
    select({ kind: 'leg', id: drawing.points[index].id })
    if (isFolded) sheet.setHeight('half')
    map.current?.show(drawing.legs[index].line)
    focusNext.current = rowId('leg', drawing.points[index].id)
  }
  const isOutdated = failure === 'missing' || airspace.failure === 'missing'
  const messages = (
    <>
      {isOutdated && (
        <Notice severity="warning" icon={<SystemUpdateAltIcon fontSize="small" />} action={(
          <Button size="small" color="inherit" disabled={busy !== null} startIcon={busy === 'reloading' ? <CircularProgress size={16} color="inherit" /> : <RefreshIcon />} onClick={() => void saveAndReload()}>
            {t(busy === 'reloading' ? 'data.reloading' : 'data.reload')}
          </Button>
        )}>{t('data.updated')}</Notice>
      )}
      {failure && failure !== 'missing' && (
        <Notice severity="warning" action={<Button size="small" color="inherit" startIcon={<RefreshIcon />} onClick={worker.retry}>{t('data.retry')}</Button>}>{t('data.failed')}</Notice>
      )}
      {suggesting && (
        <Notice severity="info" icon={<CircularProgress size={18} />} action={<Button size="small" color="inherit" startIcon={<CloseIcon />} onClick={stopSuggesting}>{t('suggest.stop')}</Button>}>
          {t('suggest.working', { done: suggesting.legs.filter((ends) => worker.offers(ends) || worker.hasFailed(ends)).length, all: suggesting.legs.length })}
        </Notice>
      )}
      {change && (
        <Notice severity="info" icon={<AltRouteIcon fontSize="small" />} action={(
          <Stack direction="row" useFlexGap sx={{ flexWrap: 'wrap', gap: 1, mb: 0.75 }}>
            <Button size="small" variant="contained" startIcon={<CheckIcon />} onClick={acceptSuggestion}>{t('suggest.use')}</Button>
            <Button size="small" color="inherit" startIcon={<CloseIcon />} onClick={dropSuggestion}>{t('suggest.stop')}</Button>
          </Stack>
        )}>
          <b>{t('suggest.offer', {
            legs: count('legs', change.legs.length), change: addedKm(change.addedM),
            corridor: change.scenic === change.legs.length ? t('suggest.allScenic') : change.scenic ? t('suggest.someScenic', { count: change.scenic }) : '',
          })}</b>
          {drawing.legs.some(isKept) && ` ${t('suggest.keeps')}`}
          {leavesOlder(drawing) && ` ${t('suggest.older')}`}
          {suggestedOff > 0 && ` ${t('suggest.off', { points: count('off', suggestedOff) })}`}
        </Notice>
      )}
      <SheetInList paper={paper} />
      {message && (
        // The next step takes the message away, so its button always takes back what it talks about.
        <Notice severity={message.severity} onClose={() => setMessage(null)} isActionLate={message.showsLeg} action={
          message.canTakeBack ? <Button size="small" color="inherit" startIcon={<UndoIcon />} onClick={() => { focusNext.current = SUGGEST_BUTTON; step('undo') }}>{t('suggest.takeBack')}</Button>
            : legToShow >= 0 && <Button size="small" color="inherit" startIcon={<PlaceIcon />} onClick={() => showLeg(legToShow)}>{t('suggest.showLeg', { from: names[legToShow], to: names[legToShow + 1] })}</Button>
              || (toMove !== null && toMove.wanted.length > 0 && <Button size="small" color="inherit" disabled startIcon={<CircularProgress size={16} color="inherit" />}>{t('suggest.seeking')}</Button>)
        }>
          {message.text}
        </Notice>
      )}
    </>
  )

  return (
    <Box ref={room} sx={{ ...ROOM, ...FINGER_BUTTONS, height: '100%', width: '100%', minHeight: 0, minWidth: 0 }}>
      <Box sx={{ height: '100%', display: 'flex', flexDirection: 'column', bgcolor: '#fff', color: 'text.primary' }}>
        <ToolBar ends={(
          <>
            <Tool
              isMain data-tour="draw-use" label={t(busy === 'applying' ? 'bar.applying' : initial.course === null ? 'bar.apply' : 'bar.applyChange')}
              icon={busy === 'applying' ? <CircularProgress size={18} color="inherit" /> : <CheckIcon />}
              // Not `disabled`: pressing it leads to the list of what is left.
              aria-disabled={problems.length > 0 || busy !== null} onClick={() => void apply()}
            />
            <Tool name="close" icon={<CloseIcon />} label={t('bar.close')} title={t('bar.closeHint')} disabled={busy !== null} onClick={onClose} />
          </>
        )}>
          <Tool icon={<AddLocationAltIcon />} label={t('bar.add')} title={t('bar.addHint')} data-tour="draw-add" isOn={adding} aria-pressed={adding} disabled={busy !== null} onClick={() => setAddingTo(!adding)} />
          <Tool icon={<UndoIcon />} label={t('bar.undo')} title="Ctrl+Z" disabled={!canUndo || busy !== null} onClick={() => step('undo')} />
          <Tool icon={<RedoIcon />} label={t('bar.redo')} title="Ctrl+Shift+Z" disabled={!canRedo || busy !== null} onClick={() => step('redo')} />
          <Tool id={SUGGEST_BUTTON} icon={<AltRouteIcon />} label={t('bar.suggest')} title={t('bar.suggestHint')} disabled={!drawing.legs.length || suggesting !== null || busy !== null} onClick={() => void suggestCourse()} />
          <Tool
            ref={airspaceButton} icon={<AirspaceIcon airspace={airspace} />} label={t('bar.airspace')} isOn={isAirspaceOpen}
            aria-haspopup="dialog" aria-expanded={isAirspaceOpen} onClick={() => { paper.close(); setAirspaceOpen(!isAirspaceOpen) }}
          />
          <Tool
            icon={<GavelIcon />} label={t('bar.rules')} detail={`: ${rulesName(drawing.rules, t)}`}
            isOn={drawing.rules !== null} aria-haspopup="dialog" disabled={busy !== null} onClick={() => setRulesOpen(true)}
          />
        </ToolBar>
        {/* The cursor belongs to an element that is not inert itself. */}
        <Box sx={{ position: 'relative', flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', cursor: busy ? 'progress' : undefined, [BESIDE]: { flexDirection: 'row' } }}>
          <Box inert={busy !== null} data-tour="draw-map" sx={{ position: 'relative', flex: '57 1 0', minHeight: 0, minWidth: 0, [BESIDE]: { flex: '1 1 0' }, ...(isSheet && sheet.aboveSx) }}>
            <CourseMap
              ref={map} drawing={drawing} selectedLeg={selectedLeg} selectedPoint={selectedPoint}
              // While points are being added, a plus on each new leg would only catch the clicks meant for the next one.
              insertAt={adding && !(selected?.kind === 'leg' && selected.at) ? null : insertAt}
              offered={found?.options ?? NOTHING} hinted={hinted} moves={hintedMove?.points ?? NOTHING} suggested={suggestedLines} airspace={drawnAreas} crossed={allCrossed} corridors={showsCorridors ? corridorConfig : null} asked={asked} onCloseAsked={() => setAskedAt(null)} photos={photos} readData={readData} behind={behind} mapStyleId={styleId} adding={adding} aiming={aiming} onAiming={setAiming}
              onPlace={(at) => {
                if (adding) return addPoint(at)
                select(null)
                // Of an area that is not drawn there is nothing to click.
                if (areasAt(at, drawnAreas).length) setAskedAt(at)
              }}
              onAddAtCentre={() => { const at = map.current?.centre(); if (at) addPoint(at) }}
              onPickLeg={(index, at) => pick({ kind: 'leg', id: drawing.points[index].id, at }, at)}
              onPickPoint={(id) => pick({ kind: 'point', id }, drawing.points[indexOf(id)].at)}
              onMove={move} onInsert={(leg, at) => insertInto(leg, at, false)}
              notices={airspaceNotice ? [airspaceNotice] : []}
              tools={onMapStyleChange && <MapStyleSelector mapStyle={styleId} setMapStyle={setStyleId} availableStyles={styles} />}
              {...(onSheet && paper.onTheMap(() => { setAirspaceOpen(false); select(null) }))}
            />
          </Box>
          <Box inert={busy !== null} data-tour="draw-list" sx={{
            position: 'relative', flex: '43 1 0', minHeight: 0, zIndex: 2, boxShadow: 3, [BESIDE]: { flex: '0 0 min(400px, 46%)' },
            ...(isSheet && sheet.sheetSx),
          }}>
            {isSheet && (
              <SheetHandle sheet={sheet} titles={{ summary: t('sheet.summary'), half: t('sheet.half'), full: t('sheet.full') }}>
                <CourseSummary drawing={drawing} adding={adding} totalM={totalM} speed={speed} legs={legViews} />
              </SheetHandle>
            )}
            {isAirspaceOpen && (
              <Paper
                square elevation={0} sx={{ ...PANEL, zIndex: 2 }}
                onKeyDown={(event) => { if (event.key === 'Escape') { event.preventDefault(); closeAirspace() } }}
              >
                <AirspaceChoice airspace={airspace} shown={groups} onChange={setGroups} onReload={() => void saveAndReload()} note={t('airspace.onlyMap')} onClose={closeAirspace} />
              </Paper>
            )}
            {paper.isOpen && (
              <Paper square elevation={0} sx={{ ...PANEL, zIndex: 2 }}>
                <SheetInDrawing paper={paper} drawing={drawing} corridors={corridorConfig} styleId={styleId} competitionName={competitionName} folder={folder} />
              </Paper>
            )}
            {/* It stays under the choice, so that it is where it was when that is closed. */}
            <Paper ref={panel} inert={isAirspaceOpen || paper.isOpen} square elevation={0} sx={isSheet ? sheet.contentSx : PANEL}>
              <CoursePanel
                drawing={drawing} adding={adding} selected={selected} legs={legViews} offers={offersView} note={note} messages={messages} airspaceIs={airspace.file ? (covered ? 'known' : 'noBorder') : airspace.failure ? 'missing' : 'loading'}
                showsCorridors={showsCorridors} onShowCorridors={setShowsCorridors}
                totalM={totalM} speed={speed} onSpeed={setSpeed} sheet={isSheet ? (isFolded ? 'folded' : 'open') : null} courseBreaches={broken?.filter((breach) => !('at' in breach)) ?? null}
                onSelect={(kind, id) => {
                  setNote(null)
                  select(selected?.kind === kind && selected.id === id ? null : { kind, id })
                  // Nearly the whole map is under a list that is all the way up.
                  if (isSheet && sheet.height === 'full') sheet.setHeight('half')
                  const index = indexOf(id)
                  map.current?.show(kind === 'point' ? [drawing.points[index].at] : drawing.legs[index].line)
                }}
                onMoveToCentre={(id) => { const at = map.current?.centre(); if (at) move(id, at) }}
                onDelete={(id) => remove(id, true)} onChoose={choose} onHint={(along) => setHint(along && selected ? { leg: selected.id, along } : null)}
                onMoveOnto={moveToLine} onHintMove={(move) => setHint(move && { leg: move.leg, along: move.along, isMove: true })} onUndo={() => {
                  // The button goes away with the note, and the focus must not go with it.
                  focusNext.current = selected && rowId(selected.kind, selected.id)
                  step('undo')
                }} onInsert={() => { if (insertAt) insertInto(selectedLeg, insertAt, true) }}
                onScenic={(scenic) => edit((now) => setScenic(now, selectedLeg, scenic), t(scenic ? 'leg.scenic' : 'leg.corridorNow'))}
                onKeepStraight={straighten} onKeepAllStraight={() => { edit(keepAllStraight, t('open.keepAll')); focusNext.current = rowId('point', drawing.points[0].id) }}
                onRetry={isOutdated ? undefined : worker.retry} onAiming={setAiming}
              />
            </Paper>
          </Box>
        </Box>
        <Typography component="div" role="status" aria-live="polite" sx={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clipPath: 'inset(50%)', whiteSpace: 'nowrap' }}>{said}</Typography>
      </Box>
      {isRulesOpen && (
        <RulesDialog
          rules={drawing.rules} discipline={discipline}
          onClose={(rules) => { setRulesOpen(false); if (!isSameRules(rules, drawing.rules)) edit((now) => ({ ...now, rules })) }}
        />
      )}
    </Box>
  )
}

/** The list of the course and the choice of airspace fill the same room and scroll in it. */
const PANEL: SxProps = { position: 'absolute', inset: 0, overflowY: 'auto', overflowX: 'hidden' }
/** The button that asks for a suggestion, for the focus. */
const SUGGEST_BUTTON = 'course-suggest'
/** The same empty list every time, or the map would get new data with every render. */
const NOTHING: readonly never[] = []

/**
 * A message at the top of the panel, with what can be done about it under the text. An action
 * that comes only after the text is not part of the alert, or a screen reader would read all
 * of it again.
 */
function Notice({ severity, icon, action, isActionLate = false, onClose, children }: { severity: 'info' | 'warning' | 'error'; icon?: ReactNode; action?: ReactNode; isActionLate?: boolean; onClose?: () => void; children: ReactNode }) {
  return (
    <Alert role={isActionLate ? 'presentation' : 'alert'} severity={severity} icon={icon} onClose={onClose} sx={{ mb: 1, py: 0, px: 1.25, '& .MuiAlert-message': { minWidth: 0, flex: 1 } }}>
      {isActionLate ? <div role="alert">{children}</div> : children}{action && <Box sx={{ mt: 0.25 }}>{action}</Box>}
    </Alert>
  )
}

/**
 * What can be chosen for a leg: straight at least, also before the search has ended. Then the
 * way it has now even when the search does not list it, and the track of the file it was
 * opened with, for as long as the leg goes between the same places.
 */
function offersOf({ points, legs }: CourseDrawing, leg: number, initial: CourseDrawing, searched?: readonly Offer[]): Offer[] {
  const now = legs[leg]
  if (!now) return []
  const from = points[leg], to = points[leg + 1]
  const offers: Offer[] = [...(searched ?? [{ ...measureLeg([from.at, to.at]), along: 'straight' }])]
  const at = initial.points.findIndex(({ id }) => id === from.id), filed = initial.legs[at]
  if (filed?.along === 'own' && filed.state === 'done' && initial.points[at + 1].id === to.id
    && isSamePlace(initial.points[at].at, from.at) && isSamePlace(initial.points[at + 1].at, to.at)) {
    // With the corridor it had there, or a scenic leg would come back as another one.
    offers.push({ ...measureLeg(filed.line), along: 'own', source: filed.source, scenic: filed.scenic })
  }
  if (now.state === 'done' && !offers.some(({ along }) => along === now.along)) offers.push({ ...measureLeg(now.line), along: now.along, ...('source' in now && { source: now.source }) })
  return offers
}
