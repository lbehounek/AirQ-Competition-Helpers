import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Alert, Box, Button, CircularProgress, Paper, Typography } from '@mui/material'
import AddLocationAltIcon from '@mui/icons-material/AddLocationAlt'
import AutoAwesomeIcon from '@mui/icons-material/AutoAwesome'
import CheckIcon from '@mui/icons-material/Check'
import CloseIcon from '@mui/icons-material/Close'
import GavelIcon from '@mui/icons-material/Gavel'
import RedoIcon from '@mui/icons-material/Redo'
import RefreshIcon from '@mui/icons-material/Refresh'
import SystemUpdateAltIcon from '@mui/icons-material/SystemUpdateAlt'
import UndoIcon from '@mui/icons-material/Undo'
import {
  appendPoint, applyProblems, areasOnTheWay, breaches, chooseWay, insertPoint, isKept, isSameCourse, keepAllStraight, keepStraight, limitsOf,
  measureLeg, movePoint, nearestOnLine, newPointId, pointNames, removePoint, setScenic, settled, suggest, suggestWay, type CourseDrawing, type LngLat,
} from '@airq/shared-route-network'
import { MapStyleSelector } from '../components/MapStyleSelector'
import { useMapStyle } from '../hooks/useMapStyle'
import { AirspaceButton, FIRST_GROUPS, groupOf, inOrder, useAirspace, useAirspaceNotice, type AirspaceGroup } from './airspace'
import { middleOf } from './courseFeatures'
import { readCourseData } from './courseData'
import { CourseMap, type CourseMapHandle } from './CourseMap'
import { CoursePanel, type LegView, type Offer, type OffersView } from './CoursePanel'
import { BESIDE, ROOM } from './layout'
import type { LegEnds } from './legSearcher'
import { RulesDialog } from './RulesDialog'
import { useTexts } from './texts'
import { Tool, ToolBar } from './ToolBar'
import type { DrawingModeProps } from './types'
import { useDrawing } from './useDrawing'
import { isSameRules, OPEN_BOX, reasonOf, rowId, rulesName } from './wording'

/** The selected row. A leg is known by the point it starts in, because its number changes. */
type Selected = { kind: 'point'; id: string } | { kind: 'leg'; id: string; at?: LngLat }

const isSamePlace = (a: LngLat, b: LngLat) => a[0] === b[0] && a[1] === b[1]
const endsOf = ({ points }: CourseDrawing, leg: number): LegEnds => ({ from: points[leg].at, to: points[leg + 1].at })

/** The whole drawing mode: tools, map and the list of the course. Fills its parent. */
export default function DrawingScreen({
  initial, photos, discipline, behind, onDraft, onApply, onClose, mapStyleId, onMapStyleChange, readData = readCourseData, reload = () => window.location.reload(),
}: DrawingModeProps) {
  const texts = useTexts(), { t, km } = texts
  const { store, worker, drawing, canUndo, canRedo } = useDrawing(initial, readData, onDraft)
  // A click must not add a point to a course somebody has just opened to look at.
  const [adding, setAdding] = useState(initial.course === null || !initial.points.length)
  const [selected, setSelected] = useState<Selected | null>(null)
  const [aiming, setAiming] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const [message, setMessage] = useState<{ severity: 'info' | 'error'; text: string } | null>(null)
  const [said, setSaid] = useState('')
  const [isRulesOpen, setRulesOpen] = useState(false)
  const [suggesting, setSuggesting] = useState<{ legs: readonly LegEnds[] } | null>(null)
  const [busy, setBusy] = useState<'applying' | 'reloading' | null>(null)
  const airspace = useAirspace(readData)
  const [groups, setGroups] = useState<readonly AirspaceGroup[]>(FIRST_GROUPS)
  const [styleId, setStyleId, styles] = useMapStyle({ preferredId: mapStyleId, onChange: onMapStyleChange ?? (() => {}) })
  const map = useRef<CourseMapHandle>(null)
  const panel = useRef<HTMLDivElement>(null)
  /** Where the focus goes after the next render: to what was just edited. */
  const focusNext = useRef<string | null>(null)

  const names = pointNames(drawing)
  const indexOf = (id: string) => drawing.points.findIndex((point) => point.id === id)
  const selectedLeg = selected?.kind === 'leg' && indexOf(selected.id) < drawing.legs.length ? indexOf(selected.id) : -1
  const selectedPoint = selected?.kind === 'point' && indexOf(selected.id) >= 0 ? selected.id : null
  const leg = drawing.legs[selectedLeg] as CourseDrawing['legs'][number] | undefined

  // ---- What the panel and the map show about the legs
  const areas = useMemo(() => inOrder(airspace.file?.areas ?? []), [airspace.file])
  /** Only the map can leave some out. A leg that hides one it crosses would be read as a leg that crosses none. */
  const drawnAreas = useMemo(() => areas.filter((area) => groups.includes(groupOf(area))), [areas, groups])
  const measured = useMemo(() => drawing.legs.map(({ line }) => measureLeg(line)), [drawing.legs])
  const crossed = useMemo(() => drawing.legs.map(({ line }) => areasOnTheWay(line, areas)), [drawing.legs, areas])
  const isSettled = drawing.legs.every(({ state }) => state === 'done')
  const broken = useMemo(() => {
    const limits = limitsOf(drawing.rules)
    return limits && isSettled ? breaches(measured, limits) : null
  }, [drawing.rules, isSettled, measured])
  const legViews: LegView[] = measured.map(({ lengthM }, i) => ({ lengthM, areas: crossed[i], breaches: broken?.filter((breach) => 'at' in breach && breach.at === i) ?? [] }))

  // ---- The ways of the selected leg, and of all legs while a course is being suggested
  const active = leg ? endsOf(drawing, selectedLeg) : null
  const wantedKey = JSON.stringify([...(active ? [active] : []), ...(suggesting?.legs ?? [])])
  useEffect(() => { worker.want(JSON.parse(wantedKey) as LegEnds[]) }, [worker, wantedKey])
  const found = active ? worker.offers(active) : undefined
  const offers = offersOf(drawing, selectedLeg, initial, found?.options)
  const offersView: OffersView = {
    offers,
    state: found ? (found.hasData ? 'known' : 'abroad') : active && worker.hasFailed(active) ? 'failed' : 'searching',
  }

  // ---- Saying what happened
  /** An alert, so screen readers say it by themselves; the next edit takes it away. */
  const tellUser = (severity: 'info' | 'error', text: string) => setMessage({ severity, text })
  const latestTexts = useRef(texts)
  useEffect(() => { latestTexts.current = texts })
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
          : say('say.lost', { ...between, reason: reasonOf(one, latestTexts.current) })]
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
  }, [selectedRow])

  // ---- Edits
  /** One step of the user. What was said about the step before it is no longer true. */
  const edit = (change: (now: CourseDrawing) => CourseDrawing, say?: string): boolean => {
    setMessage(null)
    setNote(null)
    const isChanged = store.edit(change)
    if (isChanged && say) setSaid(say)
    return isChanged
  }
  const addPoint = (at: LngLat) => {
    const id = newPointId(), last = drawing.points.at(-1)
    edit((now) => appendPoint(now, { id, at }), t('say.added', { name: drawing.points.length ? 'FP' : 'SP' }))
    // The ways of the new leg are what the user wants to see next.
    setSelected(last ? { kind: 'leg', id: last.id } : null)
  }
  const move = (id: string, at: LngLat) => {
    if (edit((now) => movePoint(now, id, at), t('say.moved', { name: names[indexOf(id)] }))) setSelected({ kind: 'point', id })
  }
  const insertInto = (index: number, at: LngLat, withFocus: boolean) => {
    const id = newPointId()
    if (!edit((now) => insertPoint(now, index + 1, { id, at }))) return
    setSaid(t('say.added', { name: pointNames(store.get().present)[index + 1] }))
    setSelected({ kind: 'point', id })
    if (withFocus) focusNext.current = rowId('point', id)
  }
  const remove = (id: string) => {
    const index = indexOf(id), neighbour = drawing.points[index - 1] ?? drawing.points[index + 1]
    if (!edit((now) => removePoint(now, id), t('say.deleted', { name: names[index] }))) return
    setSelected(null)
    if (neighbour) focusNext.current = rowId('point', neighbour.id)
  }
  const choose = (offer: Offer) => {
    const { present } = store.get(), wasScenic = leg?.scenic
    const take = (now: CourseDrawing) => chooseWay(now, selectedLeg, offer, found?.dataVersion)
    if (offer.along === leg?.along && isSameCourse(take(present), present)) {
      // The way it has already. Nothing to undo, but from now on it is the user's own choice.
      store.settle((now) => (now === present ? take(now) : now))
      return
    }
    if (!edit(take)) return
    const isScenic = store.get().present.legs[selectedLeg]?.scenic
    const change = isScenic === wasScenic ? '' : t(isScenic ? 'leg.scenicNow' : 'leg.corridorNow')
    setNote(change || null)
    setSaid(`${t(`along.${offer.along}`)}, ${km(offer.lengthM)}. ${change}`)
  }
  const straighten = (index: number) => {
    const { id } = drawing.points[index]
    if (!edit((now) => keepStraight(now, index), `${t('along.straight')}. ${t('leg.corridorNow')}`)) return
    setSelected({ kind: 'leg', id })
    setNote(t('leg.corridorNow'))
    focusNext.current = rowId('leg', id)
  }
  const insertAt = leg ? nearestOnLine(leg.line, selected?.kind === 'leg' && selected.at ? selected.at : middleOf(leg.line)).at : null

  /** One step back or forth. */
  const step = useCallback((direction: 'undo' | 'redo') => {
    if (!store[direction]()) return
    setMessage(null)
    setNote(null)
    setSaid(latestTexts.current.t(direction === 'undo' ? 'say.undone' : 'say.redone'))
  }, [store])
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return
      const key = event.key.toLowerCase(), target = event.target instanceof HTMLElement ? event.target : null
      const direction = key === 'z' ? (event.shiftKey ? 'redo' : 'undo') : key === 'y' ? 'redo' : null
      // In a field these keys belong to its text, and an open window hides the drawing.
      if (!direction || target?.closest('input:not([type=checkbox]), textarea, [role="dialog"]')) return
      event.preventDefault()
      step(direction)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [step])

  // ---- Longer work
  const suggestion = useRef<object | null>(null)
  const stopSuggesting = () => { suggestion.current = null; setSuggesting(null) }
  const suggestCourse = async () => {
    const { points } = drawing, ends = drawing.legs.map((_, i) => endsOf(drawing, i))
    /** What the legs the user decided about go along; null for those to suggest something for. */
    const kept = drawing.legs.map((one) => (isKept(one) ? one.along : null))
    const legs = ends.filter((_, i) => !kept[i]), run = { legs }
    setMessage(null)
    if (!legs.length) return tellUser('info', t('suggest.allKept'))
    suggestion.current = run
    setSuggesting(run)
    worker.retry() // what failed before may work now
    await worker.whenFound(legs)
    if (suggestion.current !== run) return // stopped, or closed in the meantime
    stopSuggesting()
    const known = ends.map((leg, i) => (kept[i] ? undefined : worker.offers(leg)))
    if (!known.some(Boolean)) return tellUser('error', t('suggest.failed'))
    const ways = suggest(known.map((one) => one?.options ?? []), kept)
    // The user may have gone on drawing: only legs that still go between the same places get
    // their way, and `suggestWay` leaves out those he has decided about in the meantime.
    const isChanged = edit((now) => ways.reduce((made, way, i) => {
      const at = made.points.findIndex(({ id }) => id === points[i].id), from = made.points[at], to = made.points[at + 1]
      const isThere = way && from && to?.id === points[i + 1].id && isSamePlace(from.at, ends[i].from) && isSamePlace(to.at, ends[i].to)
      return isThere ? suggestWay(made, at, way, known[i]?.dataVersion) : made
    }, now))
    const outcome = t(isChanged ? 'suggest.done' : 'suggest.same')
    tellUser('info', kept.some(Boolean) ? `${outcome} ${t('suggest.kept')}` : outcome)
  }
  useEffect(() => () => { suggestion.current = null }, [])

  const problems = applyProblems(drawing)
  const apply = async () => {
    const ready = settled(drawing)
    if (busy) return
    if (!ready) return document.getElementById(OPEN_BOX)?.focus()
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
      {message && <Notice severity={message.severity} onClose={() => setMessage(null)}>{message.text}</Notice>}
    </>
  )

  return (
    <Box sx={{ ...ROOM, height: '100%', width: '100%', minHeight: 0, minWidth: 0 }}>
      <Box sx={{ height: '100%', display: 'flex', flexDirection: 'column', bgcolor: '#fff', color: 'text.primary' }}>
        <ToolBar ends={(
          <>
            <Tool
              isMain label={t(busy === 'applying' ? 'bar.applying' : initial.course === null ? 'bar.apply' : 'bar.applyChange')}
              icon={busy === 'applying' ? <CircularProgress size={18} color="inherit" /> : <CheckIcon />}
              // Not `disabled`: pressing it leads to the list of what is left.
              aria-disabled={problems.length > 0 || busy !== null} onClick={() => void apply()}
            />
            <Tool name="close" icon={<CloseIcon />} label={t('bar.close')} title={t('bar.closeHint')} disabled={busy !== null} onClick={onClose} />
          </>
        )}>
          <Tool icon={<AddLocationAltIcon />} label={t('bar.add')} isOn={adding} aria-pressed={adding} disabled={busy !== null} onClick={() => setAdding(!adding)} />
          <Tool icon={<UndoIcon />} label={t('bar.undo')} title="Ctrl+Z" disabled={!canUndo || busy !== null} onClick={() => step('undo')} />
          <Tool icon={<RedoIcon />} label={t('bar.redo')} title="Ctrl+Shift+Z" disabled={!canRedo || busy !== null} onClick={() => step('redo')} />
          <Tool icon={<AutoAwesomeIcon />} label={t('bar.suggest')} disabled={!drawing.legs.length || suggesting !== null || busy !== null} onClick={() => void suggestCourse()} />
          <AirspaceButton airspace={airspace} shown={groups} onChange={setGroups} onReload={() => void saveAndReload()} note={t('airspace.onlyMap')} button={(props) => <Tool {...props} />} />
          <Tool
            icon={<GavelIcon />} label={t('bar.rules')} detail={drawing.rules ? `: ${rulesName(drawing.rules, t)}` : undefined}
            isOn={drawing.rules !== null} aria-haspopup="dialog" disabled={busy !== null} onClick={() => setRulesOpen(true)}
          />
        </ToolBar>
        {/* The cursor belongs to an element that is not inert itself. */}
        <Box sx={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', cursor: busy ? 'progress' : undefined, [BESIDE]: { flexDirection: 'row' } }}>
          <Box inert={busy !== null} sx={{ position: 'relative', flex: '57 1 0', minHeight: 0, minWidth: 0, [BESIDE]: { flex: '1 1 0' } }}>
            <CourseMap
              ref={map} drawing={drawing} selectedLeg={selectedLeg} selectedPoint={selectedPoint}
              // While points are being added, a plus on each new leg would only catch the clicks meant for the next one.
              insertAt={adding && !(selected?.kind === 'leg' && selected.at) ? null : insertAt}
              offered={found?.options ?? []} airspace={drawnAreas} photos={photos} behind={behind} mapStyleId={styleId} adding={adding} aiming={aiming} onAiming={setAiming}
              onPlace={(at) => { if (adding) addPoint(at); else setSelected(null) }}
              onAddAtCentre={() => { const at = map.current?.centre(); if (at) addPoint(at) }}
              onPickLeg={(index, at) => { setNote(null); setSelected({ kind: 'leg', id: drawing.points[index].id, at }) }}
              onPickPoint={(id) => { setNote(null); setSelected({ kind: 'point', id }) }}
              onMove={move} onInsert={(at) => insertInto(selectedLeg, at, false)}
              notices={airspaceNotice ? [airspaceNotice] : []}
              tools={onMapStyleChange && <MapStyleSelector mapStyle={styleId} setMapStyle={setStyleId} availableStyles={styles} />}
            />
          </Box>
          <Paper ref={panel} inert={busy !== null} square elevation={3} sx={{ position: 'relative', flex: '43 1 0', minHeight: 0, overflowY: 'auto', overflowX: 'hidden', zIndex: 2, borderRadius: 0, [BESIDE]: { flex: '0 0 min(400px, 46%)' } }}>
            <CoursePanel
              drawing={drawing} adding={adding} selected={selected} legs={legViews} offers={offersView} note={note} messages={messages} airspaceIs={airspace.file ? 'known' : airspace.failure ? 'missing' : 'loading'}
              totalM={measured.reduce((sum, { lengthM }) => sum + lengthM, 0)} courseBreaches={broken?.filter((breach) => !('at' in breach)) ?? null}
              onSelect={(kind, id) => {
                setNote(null)
                setSelected(selected?.kind === kind && selected.id === id ? null : { kind, id })
                const index = indexOf(id)
                map.current?.show(kind === 'point' ? [drawing.points[index].at] : drawing.legs[index].line)
              }}
              onMoveToCentre={(id) => { const at = map.current?.centre(); if (at) move(id, at) }}
              onDelete={remove} onChoose={choose} onInsert={() => { if (insertAt) insertInto(selectedLeg, insertAt, true) }}
              onScenic={(scenic) => edit((now) => setScenic(now, selectedLeg, scenic), t(scenic ? 'leg.scenic' : 'leg.corridorNow'))}
              onKeepStraight={straighten} onKeepAllStraight={() => { edit(keepAllStraight, t('open.keepAll')); focusNext.current = rowId('point', drawing.points[0].id) }}
              onRetry={isOutdated ? undefined : worker.retry} onAiming={setAiming}
            />
          </Paper>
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

/** A message at the top of the panel, with what can be done about it under the text. */
function Notice({ severity, icon, action, onClose, children }: { severity: 'info' | 'warning' | 'error'; icon?: ReactNode; action?: ReactNode; onClose?: () => void; children: ReactNode }) {
  return (
    <Alert severity={severity} icon={icon} onClose={onClose} sx={{ mb: 1, py: 0, px: 1.25, '& .MuiAlert-message': { minWidth: 0, flex: 1 } }}>
      {children}{action && <Box sx={{ mt: 0.25 }}>{action}</Box>}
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
  const offers: Offer[] = [...(searched ?? [{ ...measureLeg([from.at, to.at]), along: 'straight', gapM: 0 }])]
  const at = initial.points.findIndex(({ id }) => id === from.id), filed = initial.legs[at]
  if (filed?.along === 'own' && filed.state === 'done' && initial.points[at + 1].id === to.id
    && isSamePlace(initial.points[at].at, from.at) && isSamePlace(initial.points[at + 1].at, to.at)) {
    // With the corridor it had there, or a scenic leg would come back as another one.
    offers.push({ ...measureLeg(filed.line), along: 'own', gapM: 0, source: filed.source, scenic: filed.scenic })
  }
  if (now.state === 'done' && !offers.some(({ along }) => along === now.along)) offers.push({ ...measureLeg(now.line), along: now.along, gapM: 0, ...('source' in now && { source: now.source }) })
  return offers
}
