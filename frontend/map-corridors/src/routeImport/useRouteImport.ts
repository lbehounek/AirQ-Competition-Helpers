import { useCallback, useEffect, useRef, useState } from 'react'
import type { GeoJSON } from 'geojson'
import { computeRoute, type CourseWarning, type DisciplineConfig } from '@airq/shared-route-core'
import type { Discipline } from '@airq/shared-discipline'
import type { AppMessage } from '../components/MessageSnackbar'
import { useI18n } from '../contexts/I18nContext'
import type { CorridorSessionStore } from '../hooks/useCorridorSessionOPFS'
import { useSerialQueue } from '../hooks/useSerialQueue'
import { reportRouteImported, reportRouteRefused } from '../usageReports'
import { prepareRoute, type RouteFailureReason } from './prepareRoute'

/** What the user has to know about the route itself, shown until it is closed. */
export type RouteNotice = Pick<AppMessage, 'severity' | 'text'>

/**
 * Load a route file, and compute the route again when its rules change. Holds what the
 * user is told about it: the file being loaded, the outcome, and the course warnings.
 * `rememberSourceDir` is called with the file of every route that was loaded, `onTrouble`
 * whenever a file was refused or not used, which the user has to read.
 */
export function useRouteImport({
  geojson, discipline, use1NmAfterSp, config, commitRoute, setComputedData, rememberSourceDir, onTrouble,
}: Pick<CorridorSessionStore, 'commitRoute' | 'setComputedData'> & {
  /** The stored route, as it came from the file. */
  geojson: GeoJSON | null | undefined
  discipline: Discipline
  use1NmAfterSp: boolean
  /** The rules for the discipline and the option above. */
  config: DisciplineConfig
  rememberSourceDir: (file: File) => void
  onTrouble: () => void
}) {
  const { t } = useI18n()

  // Avoid infinite recompute loops by memoizing last compute signature
  const lastComputeSigRef = useRef<{ geojson: GeoJSON; discipline: Discipline; use1NmAfterSp: boolean } | null>(null)

  // Everything the corridor builder had to work around in this course. Held in
  // its own persistent banner rather than the snackbar: these decide whether
  // the printed map is trustworthy, and a toast that fades after six seconds is
  // exactly how the MZB 2026 rally shipped with five wrong legs unnoticed.
  const [courseWarnings, setCourseWarnings] = useState<CourseWarning[]>([])
  const [warningsDismissed, setWarningsDismissed] = useState(false)
  // Route import: the file being processed, and what went wrong with the last
  // one. The notice is a banner for the same reason as the course warnings: the
  // snackbar is shared with the photo import, whose summary could replace it.
  const [routeLoading, setRouteLoading] = useState<string | null>(null)
  const [routeNotice, setRouteNotice] = useState<RouteNotice | null>(null)
  // `commitRoute` must not overlap, and the last dropped route must win.
  const enqueueRouteImport = useSerialQueue()

  /**
   * Load the first of the given route files. Nothing about the current route
   * changes until the new one has been parsed and built, and every failure is
   * shown. Resolves with whether the route is loaded AND stored.
   */
  const importRoute = useCallback((files: File[]): Promise<boolean> => enqueueRouteImport(async () => {
    const [file, ...ignored] = files
    if (!file) return false
    setRouteNotice(null)
    setRouteLoading(file.name)
    // The map shows one route. Said together with whatever happened to the first
    // file, so that a dropped RED + BLUE pair is never half-loaded in silence.
    const ignoredNames = ignored.map(f => f.name).join(', ')
    const fail = (reason: RouteFailureReason | 'storage') => {
      reportRouteRefused(file, reason)
      onTrouble()
      setRouteNotice({
        severity: 'error',
        text: t(`route.failed.${reason}`, { name: file.name })
          + (ignoredNames ? ` ${t('route.ignored', { ignored: ignoredNames })}` : ''),
      })
    }
    try {
      // Rally honors the `use1NmAfterSp` flag; see `effectiveConfig` in App.tsx.
      const prepared = await prepareRoute(file, config)
      if (!prepared.ok) {
        console.error(`Route import failed (${prepared.reason}):`, prepared.error)
        fail(prepared.reason)
        return false
      }
      const outcome = await commitRoute(prepared.route, prepared.originalKml)
      if (outcome === 'rejected') {
        fail('storage')
        return false
      }
      reportRouteImported(file, prepared.warnings.length)
      setCourseWarnings(prepared.warnings)
      setWarningsDismissed(false)
      rememberSourceDir(file)
      // `not-saved` needs no notice of its own: the route is on the map and the
      // "not saved" banner, with its retry, covers it like any other edit.
      const notices = [
        ...(ignoredNames ? [t('route.ignoredLoaded', { name: file.name, ignored: ignoredNames })] : []),
        ...(prepared.ignoredPins > 0 ? [t('route.ignoredPins', { name: file.name, count: prepared.ignoredPins })] : []),
      ]
      if (ignoredNames) onTrouble()
      if (notices.length > 0) {
        setRouteNotice({ severity: ignoredNames ? 'warning' : 'info', text: notices.join(' ') })
      }
      return outcome === 'saved'
    } finally {
      setRouteLoading(null)
    }
  }), [enqueueRouteImport, commitRoute, config, rememberSourceDir, onTrouble, t])

  // Recompute when discipline or the rally 1NM toggle changes
  useEffect(() => {
    if (!geojson) return
    const last = lastComputeSigRef.current
    // Only recompute when input, discipline, or the 1NM flag changed
    if (last && last.geojson === geojson && last.discipline === discipline && last.use1NmAfterSp === use1NmAfterSp) return
    try {
      const { route, warnings } = computeRoute(geojson, config)
      setCourseWarnings(warnings)
      setWarningsDismissed(false)
      setComputedData(route)
    } catch (err) {
      console.error('buildPreciseCorridorsAndGates failed on recompute:', err)
      setCourseWarnings([{ key: 'failed', error: err instanceof Error ? err.message : String(err) }])
      setWarningsDismissed(false)
      setComputedData({ geojson, gates: null, points: null, exactPoints: null, leftSegments: null, rightSegments: null })
    } finally {
      lastComputeSigRef.current = { geojson, discipline, use1NmAfterSp }
    }
  }, [geojson, discipline, use1NmAfterSp, config])

  /** Resolves once every route import started so far has finished. */
  const whenRouteImported = useCallback(() => enqueueRouteImport(async () => {}), [enqueueRouteImport])
  const dismissWarnings = useCallback(() => setWarningsDismissed(true), [])

  return {
    importRoute,
    whenRouteImported,
    routeLoading,
    routeNotice,
    setRouteNotice,
    /** The warnings to show; empty once the user has closed them. */
    courseWarnings: warningsDismissed ? [] : courseWarnings,
    dismissWarnings,
  }
}
