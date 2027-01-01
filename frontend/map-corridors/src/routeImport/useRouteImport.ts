import { useCallback, useEffect, useRef, useState } from 'react'
import type { GeoJSON } from 'geojson'
import { computeRoute, type CourseWarning, type DisciplineConfig } from '@airq/shared-route-core'
import type { Discipline } from '@airq/shared-discipline'
import type { AppMessage } from '../components/MessageSnackbar'
import { useI18n } from '../contexts/I18nContext'
import type { CorridorSessionStore } from '../hooks/useCorridorSessionOPFS'
import { reportRouteImported, reportRouteRefused } from '../usageReports'
import { prepareRoute, type PreparedRoute, type RouteFailureReason } from './prepareRoute'
import type { useCourseChange } from './useCourseChange'

/** What the user has to know about the route itself, shown until it is closed. */
export type RouteNotice = Pick<AppMessage, 'severity' | 'text'>

/** How loading a file ended: in the app and on the disk, not at all, or the user said no when he was asked. */
export type RouteImportOutcome = 'stored' | 'failed' | 'cancelled'

/**
 * Load a route file, and compute the route again when its rules change. Holds what the
 * user is told about it: the file being loaded, the outcome, and the course warnings.
 * `rememberSourceDir` is called with the file of every route that was loaded, `onTrouble`
 * whenever a file or a part of it was not loaded, which the user has to read.
 */
export function useRouteImport({
  geojson, discipline, use1NmAfterSp, config, changeCourse, setComputedData, rememberSourceDir, onTrouble,
}: Pick<CorridorSessionStore, 'setComputedData'> & Pick<ReturnType<typeof useCourseChange>, 'changeCourse'> & {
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
  const [routeLoading, setRouteLoading] = useState<File | null>(null)
  const [routeNotice, setRouteNotice] = useState<RouteNotice | null>(null)

  /**
   * Load the first of the given route files. Nothing about the current route
   * changes until the new one has been parsed and built and the user has agreed to
   * what it takes with it, and every failure is shown. `stored` only when the route is
   * loaded AND stored.
   */
  const importRoute = useCallback(async (files: File[]): Promise<RouteImportOutcome> => {
    const [file, ...ignored] = files
    if (!file) return 'failed'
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
    let prepared: PreparedRoute | null = null
    try {
      const outcome = await changeCourse(async () => {
        // Said here and not before, because another file may still be loading.
        setRouteNotice(null)
        setRouteLoading(file)
        // Rally honors the `use1NmAfterSp` flag; see `effectiveConfig` in App.tsx.
        prepared ??= await prepareRoute(file, config)
        return prepared.ok ? { source: 'file', route: prepared.route, originalKml: prepared.originalKml, drawing: null } : null
      })
      // Assigned only inside the callback, so TypeScript still believes it is null here.
      const read = prepared as PreparedRoute | null
      if (!read) return outcome === 'cancelled' ? 'cancelled' : 'failed'
      if (!read.ok) {
        console.error(`Route import failed (${read.reason}):`, read.error)
        fail(read.reason)
        return 'failed'
      }
      if (outcome === 'cancelled') return 'cancelled'
      if (outcome === 'rejected') {
        fail('storage')
        return 'failed'
      }
      reportRouteImported(file, read.warnings.length)
      setCourseWarnings(read.warnings)
      setWarningsDismissed(false)
      rememberSourceDir(file)
      // `not-saved` needs no notice of its own: the route is on the map and the
      // "not saved" banner, with its retry, covers it like any other edit.
      const notices = [
        ...(ignoredNames ? [t('route.ignoredLoaded', { name: file.name, ignored: ignoredNames })] : []),
        ...(read.ignoredPins > 0 ? [t('route.ignoredPins', { name: file.name, count: read.ignoredPins })] : []),
      ]
      if (notices.length > 0) {
        onTrouble()
        setRouteNotice({ severity: ignoredNames ? 'warning' : 'info', text: notices.join(' ') })
      }
      return outcome === 'saved' ? 'stored' : 'failed'
    } catch (err) {
      console.error('Route import failed:', err)
      fail('storage')
      return 'failed'
    } finally {
      // The next file may be loading already; its name stays.
      setRouteLoading(loading => (loading === file ? null : loading))
    }
  }, [changeCourse, config, rememberSourceDir, onTrouble, t])

  // Recompute when discipline or the rally 1NM toggle changes
  useEffect(() => {
    if (!geojson) {
      // The course was taken back to none; what was said about it goes with it.
      setCourseWarnings(before => (before.length > 0 ? [] : before))
      return
    }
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

  const dismissWarnings = useCallback(() => setWarningsDismissed(true), [])

  return {
    importRoute,
    /** The name of the file being loaded. Also while the user is being asked about it. */
    routeLoading: routeLoading?.name ?? null,
    routeNotice,
    setRouteNotice,
    /** The warnings to show; empty once the user has closed them. */
    courseWarnings: warningsDismissed ? [] : courseWarnings,
    dismissWarnings,
  }
}
