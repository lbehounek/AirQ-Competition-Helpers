// Phase 7 of photo-map-culling — right-side photo list panel.
// Lists all imported photos grouped by flag. Click an item to fly the
// map to its marker. Auto-hides when there are no photos.

import { createContext, memo, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  Alert,
  Badge,
  Box,
  Button,
  CircularProgress,
  Collapse,
  IconButton,
  List,
  ListItemButton,
  ListItemText,
  MenuItem,
  Paper,
  Stack,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material'
import { alpha } from '@mui/material/styles'
import { Check, ChevronRight, Close, CompareArrows, ContentCut, EditOutlined, ExpandLess, ExpandMore, LocationOff, PanToolAlt, PhotoLibrary, SendOutlined } from '@mui/icons-material'
import type { StorageInterface, DirectoryHandle } from '@airq/shared-storage'
import {
  type CorridorMatch, countTurningPicksToSort, listRouteTpOptions, type NoGpsPhoto, noGpsPhotoDisplayName,
  orderBySet, partitionPicksByRouteTP, type PhotoFlag, type PhotoMarker, photoMarkerDisplayName,
  type RouteWaypoint, setBreakDividerIndex, type SetKey,
} from '@airq/shared-route-core'
import { useDiscipline } from '../contexts/DisciplineContext'
import { useI18n } from '../contexts/I18nContext'
import { usePhotoThumbUrl } from './usePhotoThumbUrl'
import { NO_GPS_PHOTO_DRAG_TYPE } from './NoGpsTray'
import { groupPhotosByFlag } from './groupPhotosByFlag'
import { flagForGroup, canRecategorize, type PanelGroupKey as GroupKey } from '../recategorize/recategorize'
import { coverAt } from '../map/mapRoom'
import { LOW_SCREEN, TOUCH, TOUCH_PX, useLowPhone, useShortScreen, useTouch } from './deviceShape'
import { GROUP_LOOK } from './photoKinds'
import { PhotoRowMenu } from './PhotoRowMenu'
import { normalizeRename, RenamePhotoDialog } from './RenamePhotoDialog'

/** Drag MIME for recategorizing a photo row by dropping it on another group. */
const RECAT_MIME = 'application/x-airq-photo-recat'

const THUMB_W_PX = 40
const THUMB_H_PX = 30

/**
 * Shared stand-in for "no route loaded". `routeWaypoints ?? []` used to mint a
 * fresh array on every render, which invalidated the `setByPhotoId` and
 * `breakOptions` memos and, through them, every row — for a session that has no
 * route at all.
 */
const EMPTY_WAYPOINTS: readonly RouteWaypoint[] = []
/** The same for the matches of a list without them. */
const NO_MATCHES: Readonly<Record<string, CorridorMatch | null>> = {}

/**
 * How far outside the list's scroll box a row starts loading its thumbnail.
 * Enough that a scroll of one screen never shows an empty box, small enough
 * that a 300-photo session does not fetch everything at once.
 */
const THUMB_PREFETCH_MARGIN = '200px'

/**
 * The panel's scrolling element, shared with every row's lazy-thumb observer.
 * Three states: an element (observe against it), `null` (the panel is rendering
 * but its box has not mounted yet — wait, so a row is never observed against
 * the wrong root), and `undefined`, the no-provider default for a row rendered
 * outside the panel, which falls back to the viewport.
 *
 * WHY it exists: `rootMargin` expands only the ROOT's rectangle — intermediate
 * scrolling ancestors still clip the target by their plain rect. With the
 * implicit viewport root, the panel's own `overflow-y: auto` box clipped every
 * row, so the 200 px prefetch never fired and thumbnails only started loading
 * once a row was already visible. Pointing `root` at that box is what makes the
 * margin mean anything.
 *
 * WHY a context and not a prop: rows are built by `renderGroupItems` inside
 * `GroupSection`, so a prop would have to be threaded through two layers that
 * have no other use for it.
 */
const ThumbScrollRootContext = createContext<Element | null | undefined>(undefined)

export interface PhotoListPanelProps {
  markers: readonly PhotoMarker[]
  noGpsPhotos: readonly NoGpsPhoto[]
  storage: StorageInterface | null
  photosDir: DirectoryHandle | null
  /** Called when the user clicks an item whose photo has a placed marker. */
  onMarkerClick: (markerId: string) => void
  /**
   * Phase 9 — click handler for the "Send to editor" footer button.
   * Undefined hides the button entirely (e.g., no active competition).
   * The handler is expected to flush any pending map-picks write before
   * navigating, per ADR-009.
   */
  onSendToEditor?: () => void | Promise<void>
  /**
   * The app is saving before it leaves. The button shows it and takes no more
   * clicks, each of which would start another run of saving and leaving.
   */
  sending?: boolean
  /**
   * Hard-delete a photo from the corridor session entirely. Mirrors the
   * X badge on photo-helper grid tiles. Removes from both `markers` and
   * `noGpsPhotos`, best-effort cleans the file + thumb from storage.
   */
  onPhotoDelete: (photoId: string) => void | Promise<void>
  /**
   * User feedback 2026-05-17: organisers want to rename camera-assigned
   * filenames (e.g. `DSC_0123.JPG`) to something workflow-meaningful
   * (e.g. `TP1`). Persists to the `displayName` field (on `marker` or
   * `noGpsPhoto`) WITHOUT overwriting the original filename — that stays as
   * the list/tray sort key. The custom name flows downstream to KML export
   * and to `map-picks.json` (via `entry.filename = displayName ?? name`), so
   * Photo Helper sees the custom name on its candidate tile without any
   * wire-schema change.
   */
  onPhotoRename: (photoId: string, newName: string) => void | Promise<void>
  /**
   * Phase 12 (variants) — open the compare modal with the user-selected
   * markers. Called when the user clicks the "Srovnat varianty (N)" footer
   * button. Undefined disables the variant workflow entirely (e.g., no
   * active competition / parent didn't opt in).
   *
   * Selection happens in this panel (Ctrl/Cmd+click toggles, Shift+click
   * ranges), then this prop is invoked with the chosen `PhotoMarker[]` in
   * selection order so the modal can show them in a stable layout.
   */
  onCompareVariants?: (markers: readonly PhotoMarker[]) => void
  /**
   * Phase 13 — photoId of the currently active photo (the one whose map popup
   * is open). Its row gets a filled tint and auto-scrolls into view; its group
   * auto-expands. Distinct from the variant-compare `selectedIds` (left
   * border) — a row can be both. `null`/undefined = nothing active.
   */
  activePhotoId?: string | null
  /**
   * Phase 14 — drag-to-recategorize. Set a GPS photo's flag when its row is
   * dropped onto another group section. `null` = neutral (flag cleared).
   */
  onPhotoSetFlag?: (markerId: string, flag: PhotoFlag | null) => void
  /**
   * Phase 14 — click a no-GPS row to start placing it on the map (provisional
   * pin at map center; the photo stays in "Bez GPS" until the user commits a
   * category in the popup). Undefined leaves no-GPS rows non-interactive.
   */
  onNoGpsPhotoClick?: (photoId: string) => void
  /**
   * Double-clicking a photo row opens the full-resolution single-photo
   * preview (lightbox). Receives the photoId. Works for both GPS rows and
   * no-GPS rows. The plain single-clicks that precede the double-click still
   * fire (GPS: select + fly-to + popup; no-GPS: start place-on-map) — that's
   * harmless. Undefined disables the preview path.
   */
  onPreviewPhoto?: (photoId: string) => void
  /**
   * The photoId of the turning point the user designated as the set1↔set2 break
   * (rally only — App passes `null` for precision, which is single-set). When
   * set, the turning-point and track pick groups render a `set1 │ set2` divider
   * at the cut, mirroring the scissors badge on the map. The break itself is
   * still set/moved from the map popup; the panel only visualizes the result.
   * `null`/undefined → no divider. See partitionPicksByRouteTP (single source of
   * truth shared with the handoff writer).
   */
  setBreakWaypointName?: string | null
  /**
   * The route's ordered turning points (SP, TP1…TPn, FP) — the options for the
   * "Sheet 2 starts at" selector and the input to the partition.
   */
  routeWaypoints?: readonly RouteWaypoint[]
  /**
   * The legs the answer sheet prints the photos with, by marker id. They decide
   * the set of a track photo, so without them no track photo has a set.
   */
  trackMatchById?: Readonly<Record<string, CorridorMatch | null>>
  /**
   * Set/clear the set1↔set2 break from the panel's "Sheet 2 starts at" selector,
   * by route-TP waypoint name (`null` clears the split). Provided ONLY for rally
   * (precision is single-set) — when omitted, the selector is hidden entirely.
   */
  onSetBreakChange?: (waypointName: string | null) => void
  /** Folded, the list is a small button in the corner of the map. See openWindow/usePhotoList.ts. */
  isOpen?: boolean
  /** Inside the sheet of a phone (PhotoSheet.tsx), which has the heading and the way to fold it. */
  isInSheet?: boolean
  onOpenChange?: (isOpen: boolean) => void
}

/**
 * Hard cap on how many photos can be compared at once. The user's workflow
 * is "2–3 variants of the same turn point"; the modal layout (side-by-side)
 * stops being legible past 3 columns at typical screen widths. Enforced both
 * by disabling the trigger button when |selection| > MAX and by an early
 * return in `triggerCompare`.
 */
export const MAX_COMPARE_VARIANTS = 3

const GROUP_ORDER: readonly GroupKey[] = ['picksTurning', 'picksTrack', 'neutral', 'rejects', 'noGps']
/** In the sheet of a phone, where they have no window of their own over the map. */
const NO_GPS_FIRST: readonly GroupKey[] = ['noGps', ...GROUP_ORDER.slice(0, -1)]
/** The list fills the sheet under its handle. */
const IN_SHEET = { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', borderRadius: 0 } as const

/**
 * The right-hand photo list.
 *
 * Memoized because App re-renders on state this panel does not read (import
 * progress, snacks, dialogs, the map's active-marker glow), and each of those
 * used to rebuild ~120 MUI rows. App keeps every prop referentially stable, and
 * the rows below are memoized on a closure-free value contract, so a re-render
 * that does reach the panel typically touches only the one or two rows whose
 * highlight changed.
 */
export const PhotoListPanel = memo(function PhotoListPanel(props: PhotoListPanelProps) {
  const { t } = useI18n()
  const { pointName } = useDiscipline()
  const { markers, noGpsPhotos, storage, photosDir, onMarkerClick, onSendToEditor, sending = false, onPhotoDelete, onPhotoRename, onCompareVariants, activePhotoId, onPhotoSetFlag, onNoGpsPhotoClick, onPreviewPhoto, setBreakWaypointName, routeWaypoints, trackMatchById, onSetBreakChange, isOpen = true, isInSheet = false, onOpenChange } = props
  const isTouch = useTouch(), isShort = useShortScreen()
  // Also the only place of the photos without GPS there, see openWindow/usePhotoList.ts.
  const isOfPhone = useLowPhone() || isInSheet
  // The list's own scroll box, published to the rows through
  // ThumbScrollRootContext. A callback ref into state (rather than a plain
  // ref) so mounting it re-renders and the rows' observers pick it up; it
  // goes back to null whenever the panel is collapsed and the box unmounts.
  const [scrollRoot, setScrollRoot] = useState<HTMLDivElement | null>(null)
  // On a phone the list closes to show a photo and opens again after it, at the same place.
  const scrolledTo = useRef(0)
  const attachScrollRoot = useCallback((box: HTMLDivElement | null) => {
    if (box) box.scrollTop = scrolledTo.current
    setScrollRoot(box)
  }, [])
  const [collapsedGroups, setCollapsedGroups] = useState<Record<GroupKey, boolean>>({
    picksTurning: false,
    picksTrack: false,
    neutral: false,
    rejects: true, // default-collapsed — usually fewer items the user revisits less often
    noGps: false,
  })

  // Phase 12 — multi-select for variant compare. Selection holds photoIds
  // in click order so the compare modal can render them in the order the
  // user picked. Anchor ref drives Shift+click range selection. We hold
  // an array (not a Set) so iteration is stable and order survives toggle.
  const [selectedIds, setSelectedIds] = useState<readonly string[]>([])
  // The photo whose new name is being written on a phone. Here and not in its row: turning the
  // phone may fold the list, and the window with the half-written name went away with the row (2027-01-01).
  const [renaming, setRenaming] = useState<{ photoId: string; name: string } | null>(null)
  const askRename = useCallback((photoId: string, name: string) => setRenaming({ photoId, name }), [])
  /** Whatever there is of the list, with the window for a new name always at the same place beside it. */
  const withRename = (list: React.ReactNode) => (
    <>
      {list}
      {renaming && <RenamePhotoDialog key={renaming.photoId} name={renaming.name} onRename={(name) => { void onPhotoRename(renaming.photoId, name) }} onClose={() => setRenaming(null)} />}
    </>
  )
  const lastAnchorRef = useRef<string | null>(null)
  // Phase 14 — which group the row currently being dragged belongs to. Drives
  // both drop validation (canRecategorize) and the drop-target highlight.
  const [dragSourceGroup, setDragSourceGroup] = useState<GroupKey | null>(null)

  // Per-photo set membership from the designated break TP. Shared source of
  // truth with the handoff writer (partitionPicksBySet), so the divider the user
  // sees matches the set the editor receives. Empty map (no break / stale break /
  // precision) → no divider rendered.
  const waypoints = routeWaypoints ?? EMPTY_WAYPOINTS
  const matches = trackMatchById ?? NO_MATCHES
  const setByPhotoId = useMemo(
    () => partitionPicksByRouteTP(markers, waypoints, setBreakWaypointName, matches),
    [markers, waypoints, setBreakWaypointName, matches],
  )
  // Turning-point photos whose name does not say their point: the editor gets no
  // set for them, so the user is told how many are left to sort by hand.
  const turningToSort = useMemo(
    () => countTurningPicksToSort(markers, waypoints, setBreakWaypointName, setByPhotoId),
    [markers, waypoints, setBreakWaypointName, setByPhotoId],
  )
  // Ordered here and not where the rows are drawn, so that Shift+click selects
  // the same range the user sees.
  const groups = useMemo(() => {
    const byFlag = groupPhotosByFlag(markers, noGpsPhotos)
    return { ...byFlag, picksTurning: orderBySet(byFlag.picksTurning, setByPhotoId) }
  }, [markers, noGpsPhotos, setByPhotoId])
  // Route turning points (TP1…TPn) — the options for the "Sheet 2 starts at"
  // selector.
  const breakOptions = useMemo(() => listRouteTpOptions(waypoints), [waypoints])
  // Guard the Select value against a stale break name (route reloaded without
  // that TP) so MUI doesn't warn about an out-of-range value.
  const breakValue = breakOptions.some(o => o.name === setBreakWaypointName) ? (setBreakWaypointName ?? '') : ''
  // All picks (turning-point + track) — the send button counts/enables on this,
  // since "Poslat do editoru" sends every pick regardless of category.
  const pickCount = groups.picksTurning.length + groups.picksTrack.length

  // Visible-order index of every selectable row (GPS markers only — noGps
  // rows have no marker to compare). Drives Shift+click range expansion.
  const orderedSelectableIds = useMemo(() => {
    const ids: string[] = []
    // Visual order matches GROUP_ORDER (turning picks, then track picks, …).
    for (const m of groups.picksTurning) if (m.photoId) ids.push(m.photoId)
    for (const m of groups.picksTrack) if (m.photoId) ids.push(m.photoId)
    for (const m of groups.neutral) if (m.photoId) ids.push(m.photoId)
    for (const m of groups.rejects) if (m.photoId) ids.push(m.photoId)
    return ids
  }, [groups])

  // Prune selection if a selected photo disappears (deleted, or its marker
  // demoted). Without this, a stale photoId could leak into the compare
  // modal and crash on lookup.
  useEffect(() => {
    setSelectedIds(prev => {
      if (prev.length === 0) return prev
      const valid = new Set(orderedSelectableIds)
      const next = prev.filter(id => valid.has(id))
      if (next.length === prev.length) return prev
      if (lastAnchorRef.current && !valid.has(lastAnchorRef.current)) {
        lastAnchorRef.current = next.length > 0 ? next[next.length - 1] : null
      }
      return next
    })
  }, [orderedSelectableIds])

  // Phase 13 — when a photo becomes active (e.g. its marker was clicked on
  // the map), expand its group so the highlighted row is reachable. The row
  // itself handles scrollIntoView; this only un-collapses. No-op for no-GPS
  // photos (they have no marker and can't be active).
  useEffect(() => {
    if (!activePhotoId) return
    const key = groupKeyForPhotoId(groups, activePhotoId)
    if (!key) return
    setCollapsedGroups(prev => (prev[key] ? { ...prev, [key]: false } : prev))
  }, [activePhotoId, groups])

  const clearSelection = useCallback(() => {
    setSelectedIds([])
    lastAnchorRef.current = null
  }, [])

  // Latest visible row order, read INSIDE the click handler rather than closed
  // over, so the handler itself stays referentially stable — otherwise every
  // grouping change would hand all memoized rows a new onRowClick and re-render
  // the whole list. useLayoutEffect (not useEffect) because it runs
  // synchronously inside commit: a click can never observe the previous render's
  // order, not even when the render that changed it was non-discrete (an OPFS
  // load resolving, say).
  const orderedIdsRef = useRef<readonly string[]>([])
  useLayoutEffect(() => { orderedIdsRef.current = orderedSelectableIds }, [orderedSelectableIds])

  const handleRowClick = useCallback((photoId: string, markerId: string, e: React.MouseEvent) => {
    if (e.shiftKey && lastAnchorRef.current) {
      const anchor = lastAnchorRef.current
      setSelectedIds(prev => computeRangeSelection(orderedIdsRef.current, anchor, photoId, prev))
      return
    }
    if (e.ctrlKey || e.metaKey) {
      setSelectedIds(prev => toggleSelection(prev, photoId))
      lastAnchorRef.current = photoId
      return
    }
    // Plain click: fly to marker and clear any selection so the user
    // doesn't stay in selection mode without an obvious cue.
    clearSelection()
    onMarkerClick(markerId)
  }, [clearSelection, onMarkerClick])

  // Stable counterpart to the inline `() => setDragSourceGroup(null)` the rows
  // used to receive; `setDragSourceGroup` itself is already stable and is passed
  // straight through as onRowDragStart.
  const handleRowDragEnd = useCallback(() => setDragSourceGroup(null), [])

  // Double-click a row → open the full-res single-photo preview. Keyed on
  // photoId so it works for GPS and no-GPS rows alike. The single-clicks that
  // precede it are harmless.
  const handleRowDoubleClick = useCallback((photoId: string) => {
    onPreviewPhoto?.(photoId)
  }, [onPreviewPhoto])

  const selectedMarkers = useMemo(() => {
    const byPhotoId = new Map<string, PhotoMarker>()
    for (const m of markers) if (m.photoId) byPhotoId.set(m.photoId, m)
    const out: PhotoMarker[] = []
    for (const pid of selectedIds) {
      const m = byPhotoId.get(pid)
      if (m) out.push(m)
    }
    return out
  }, [selectedIds, markers])

  const triggerCompare = useCallback(() => {
    if (!onCompareVariants) return
    if (selectedMarkers.length < 2 || selectedMarkers.length > MAX_COMPARE_VARIANTS) return
    onCompareVariants(selectedMarkers)
    clearSelection()
  }, [onCompareVariants, selectedMarkers, clearSelection])

  if (groups.total === 0) return null

  const toggleGroup = (key: GroupKey) => {
    setCollapsedGroups(prev => ({ ...prev, [key]: !prev[key] }))
  }

  const compareDisabled = selectedMarkers.length < 2 || selectedMarkers.length > MAX_COMPARE_VARIANTS
  const compareTooltip = selectedMarkers.length > MAX_COMPARE_VARIANTS
    ? t('photo.list.compareLimitTip', { max: MAX_COMPARE_VARIANTS })
    : ''

  // No-GPS photos still sitting in the tray are not picks and will NOT transfer to the
  // editor until dropped on the map. Surfacing the count stops the export from looking
  // "one fewer than expected" with no explanation (feedback 2026-06-19).
  const notPlaced = groups.noGps.length > 0 && (
    <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block', mt: 0.75, lineHeight: 1.3 }}>
      {t(isTouch ? 'photo.list.noGpsNotPlacedTouch' : 'photo.list.noGpsNotPlaced', { count: groups.noGps.length })}
    </Typography>
  )

  const setBreakChoice = onSetBreakChange && breakOptions.length > 0 && (
    <Box sx={{ px: 1, py: 0.75, borderBottom: '1px solid', borderColor: 'divider', bgcolor: 'grey.50', [LOW_SCREEN]: { py: 0.5 } }}>
      {/* On a low screen every line here takes the place of a photo. */}
      <Typography variant="caption" sx={{ display: 'block', fontWeight: 600, color: 'text.secondary', mb: 0.5, [LOW_SCREEN]: { mb: 0.25 } }}>
        {t('photo.list.setBreakLabel')}
      </Typography>
      <TextField
        select
        size="small"
        fullWidth
        value={breakValue}
        onChange={(e) => onSetBreakChange(e.target.value === '' ? null : e.target.value)}
        slotProps={{
          htmlInput: { 'aria-label': t('photo.list.setBreakLabel') },
          select: { displayEmpty: true }
        }}>
        <MenuItem value="">{t('photo.list.setBreakNone')}</MenuItem>
        {breakOptions.map(o => (
          <MenuItem key={o.name} value={o.name}>{pointName(o.name)}</MenuItem>
        ))}
      </TextField>
      {/* Speaks only about names. It must never say or hint that a photo
          does not look like its point: finding that out is the task of
          the crew (docs/RALLY_TP_PHOTOS.md). */}
      {turningToSort > 0 && (
        <Alert
          severity="info"
          data-testid="turning-photos-to-sort"
          sx={{ mt: 0.75, px: 1, py: 0, fontSize: 12, overflowWrap: 'anywhere', '& .MuiAlert-icon': { mr: 0.75, fontSize: 18 } }}
        >
          {t('photo.list.setBreakUnsorted', { count: turningToSort, example: breakValue })}
        </Alert>
      )}
    </Box>
  )

  if (!isOpen && isInSheet) return withRename(null)
  if (!isOpen) {
    return withRename(
      <Button
        variant="outlined" startIcon={<PhotoLibrary />} aria-expanded={false} title={t('photo.list.expand')} data-tour="photos" {...coverAt('top-right')}
        onClick={() => onOpenChange?.(true)}
        sx={{
          position: 'absolute', top: 12, right: 12, zIndex: 3, minWidth: 0, minHeight: 36, px: 1.5, py: 0.5, fontSize: 13, boxShadow: 2,
          bgcolor: '#fff', color: 'text.primary', borderColor: 'grey.300', '&:hover': { bgcolor: 'grey.100' }, [TOUCH]: { minHeight: TOUCH_PX },
        }}
      >
        {t('photo.list.title')}&nbsp;{groups.total}
      </Button>,
    )
  }

  return withRename(
    <Paper
      {...(isInSheet ? { elevation: 0 } : { elevation: 4, 'data-tour': 'photos', ...coverAt('right') })}
      sx={isInSheet ? IN_SHEET : {
        position: 'absolute',
        top: 12,
        right: 12,
        // Above the credits of the map.
        bottom: 36,
        zIndex: 25,
        width: 280,
        maxWidth: { md: '24vw' },
        bgcolor: 'rgba(255,255,255,0.97)',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
        // On a phone held sideways it stands beside the map: over it, there was no room for a single photo.
        [LOW_SCREEN]: { position: 'relative', inset: 'auto', flexShrink: 0, width: 'min(288px, 46%)', maxWidth: 'none', height: '100%', borderRadius: 0 },
      }}
    >
      {!isInSheet && <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center', px: 1, py: 0.5, borderBottom: '1px solid', borderColor: 'divider' }}>
        <PhotoLibrary fontSize="small" sx={{ color: 'text.secondary', mr: 0.5 }} />
        <Typography variant="caption" sx={{ fontWeight: 600, color: 'text.secondary', flex: 1 }}>{t('photo.list.title')}</Typography>
        {/* As in the line of the sheet; there is no window on the map that would say it. */}
        {isOfPhone && groups.noGps.length > 0 && <Typography variant="caption" data-tour="nogps" sx={{ display: 'flex', alignItems: 'center', gap: 0.5, mr: 1 }}>
          <LocationOff fontSize="small" sx={{ color: 'text.secondary' }} />{t('photo.sheet.noGps', { count: groups.noGps.length })}
        </Typography>}
        <Badge badgeContent={groups.total} max={999} color="primary" sx={{ '& .MuiBadge-badge': { position: 'static', transform: 'none' } }} />
        <Tooltip title={t('photo.list.collapse')}>
          <IconButton size="small" onClick={() => onOpenChange?.(false)} aria-label={t('photo.list.collapse')} sx={{ [TOUCH]: { width: TOUCH_PX, height: TOUCH_PX } }}>
            <ChevronRight fontSize="small" />
          </IconButton>
        </Tooltip>
      </Stack>}
      {/* The rows' scrolling ancestor, handed to their lazy-thumbnail observers as the
          IntersectionObserver root so THUMB_PREFETCH_MARGIN actually prefetches (see
          ThumbScrollRootContext). Held in state, not a ref, because those observers must
          re-run once the element exists. */}
        <ThumbScrollRootContext.Provider value={scrollRoot}>
          <Box ref={attachScrollRoot} onScroll={(event) => { scrolledTo.current = event.currentTarget.scrollTop }} sx={{ flex: 1, minHeight: 0, overflowY: 'auto' }}>
            {/* "Sheet 2 starts at" selector — rally only (onSetBreakChange wired)
                and only once the route has turning points. The chosen route TP
                becomes the start of set 2: track photos from it on (along the
                route) and turning-point photos named by it or a later point go to
                set 2, the editor fills the sheets accordingly, and the pick groups
                below show a "Sheet 2" divider at the cut. */}
            {!(isOfPhone && isShort) && setBreakChoice}
            {(isOfPhone && groups.noGps.length > 0 ? NO_GPS_FIRST : GROUP_ORDER).map(key => (
              <GroupSection
                key={key}
                groupKey={key}
                title={t(`photo.list.${key}`)}
                count={groupCount(groups, key)}
                collapsed={collapsedGroups[key]}
                onToggle={() => toggleGroup(key)}
                // Phase 14 — drop target for drag-to-recategorize. Highlight only
                // when a drag is in progress from a different, valid group.
                isDropTarget={!!onPhotoSetFlag && dragSourceGroup !== null && canRecategorize(dragSourceGroup, key)}
                onDropPhoto={(markerId) => {
                  const flag = flagForGroup(key)
                  if (flag !== undefined) onPhotoSetFlag?.(markerId, flag)
                }}
                recatMime={RECAT_MIME}
                items={renderGroupItems(groups, key, {
                  storage,
                  photosDir,
                  onRowClick: handleRowClick,
                  onRowDoubleClick: onPreviewPhoto ? handleRowDoubleClick : undefined,
                  selectedIds,
                  activePhotoId: activePhotoId ?? null,
                  onPhotoDelete,
                  onPhotoRename,
                  onAskRename: askRename,
                  deleteTooltip: t('photo.deleteTooltip'),
                  renameTooltip: t('photo.renameTooltip'),
                  renamePlaceholder: t('photo.renamePlaceholder'),
                  renameSaveAria: t('photo.renameSaveAria'),
                  // Phase 14 — recat drag (GPS rows) + no-GPS click-to-place.
                  recatMime: RECAT_MIME,
                  recatEnabled: !!onPhotoSetFlag,
                  onRowDragStart: setDragSourceGroup,
                  onRowDragEnd: handleRowDragEnd,
                  onNoGpsPhotoClick,
                  setByPhotoId,
                  setBreakLabel: t('photo.list.setBreakDivider'),
                  turningToSort,
                  toSortLabel: t('photo.list.setBreakToSort'),
                  isTouch,
                })}
              />
            ))}
            {/* Above the photos there was no room left for one of them on a small phone. */}
            {isOfPhone && isShort && setBreakChoice}
            {/* Under the button it would leave no room for a photo on a low screen. */}
            {isShort && notPlaced && <Box sx={{ px: 1, pb: 1 }}>{notPlaced}</Box>}
          </Box>
        </ThumbScrollRootContext.Provider>
      {onCompareVariants && selectedMarkers.length >= 1 && (
        <Box sx={{ p: 1, borderTop: '1px solid', borderColor: 'divider', display: 'flex', gap: 1 }}>
          <Tooltip title={compareTooltip} placement="top" disableHoverListener={!compareTooltip}>
            {/* Tooltip needs a non-disabled wrapper to fire on a disabled
                Button — span gets the hover, Button gets the disable. */}
            <span style={{ flex: 1 }}>
              <Button
                fullWidth
                variant="contained"
                size="small"
                color="secondary"
                startIcon={<CompareArrows fontSize="small" />}
                disabled={compareDisabled}
                onClick={triggerCompare}
              >
                {t('photo.list.compareSelected', { count: selectedMarkers.length })}
              </Button>
            </span>
          </Tooltip>
          <Tooltip title={t('photo.list.clearSelection')} placement="top">
            <IconButton size="small" onClick={clearSelection} aria-label={t('photo.list.clearSelection')}>
              <Close fontSize="small" />
            </IconButton>
          </Tooltip>
        </Box>
      )}
      {/* On a phone every line counts, and with nothing chosen the button does nothing. */}
      {onSendToEditor && (!isOfPhone || pickCount > 0 || sending) && (
        <Box sx={{ p: 1, borderTop: '1px solid', borderColor: 'divider' }}>
          <Button
            fullWidth
            variant="contained"
            size="small"
            startIcon={sending ? <CircularProgress size={16} color="inherit" /> : <SendOutlined fontSize="small" />}
            disabled={pickCount === 0 || sending}
            onClick={() => { void onSendToEditor() }}
            data-tour="send"
            sx={{ [TOUCH]: { minHeight: TOUCH_PX } }}
          >
            {sending ? t('save.saving') : t('photo.list.sendToEditor', { count: pickCount })}
          </Button>
          {!isShort && notPlaced}
        </Box>
      )}
    </Paper>,
  )
})

/**
 * Toggle a photoId in the selection list. Append on first click, remove on
 * second. Exported for unit testing — keeps the multi-select event handler
 * pure and lets a single test pin the ordering rules:
 *
 *  - First click on a new id → append to the end (preserves click order).
 *  - Click on an already-selected id → remove (no shuffle of other ids).
 */
export function toggleSelection(
  prev: readonly string[],
  id: string,
): readonly string[] {
  return prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
}

/**
 * Shift+click range selection. Builds the union of the previous selection
 * with every id between `anchor` and `target` in the visible row order, so
 * a user can extend an existing selection without losing prior picks.
 * Returns `prev` unchanged when either id isn't in the ordered list (a
 * defensive no-op against stale anchors from photos that were just deleted).
 *
 * Exported for unit testing — drives the variant-compare workflow.
 */
export function computeRangeSelection(
  orderedIds: readonly string[],
  anchor: string,
  target: string,
  prev: readonly string[],
): readonly string[] {
  const a = orderedIds.indexOf(anchor)
  const b = orderedIds.indexOf(target)
  if (a < 0 || b < 0) return prev
  const [lo, hi] = a <= b ? [a, b] : [b, a]
  const range = orderedIds.slice(lo, hi + 1)
  const seen = new Set(prev)
  const next = [...prev]
  for (const id of range) {
    if (!seen.has(id)) {
      next.push(id)
      seen.add(id)
    }
  }
  return next
}

function groupCount(g: ReturnType<typeof groupPhotosByFlag>, key: GroupKey): number {
  return g[key].length
}

/**
 * Which marker group (turning/track picks, neutral, rejects) a photoId lives
 * in, or `null` if it isn't a GPS marker (unknown id, or a no-GPS tray photo —
 * those have no marker and can't be the active photo). Exported for unit
 * testing; drives the Phase-13 auto-expand of the active photo's group.
 */
export function groupKeyForPhotoId(
  g: ReturnType<typeof groupPhotosByFlag>,
  photoId: string,
): Exclude<GroupKey, 'noGps'> | null {
  if (g.picksTurning.some(m => m.photoId === photoId)) return 'picksTurning'
  if (g.picksTrack.some(m => m.photoId === photoId)) return 'picksTrack'
  if (g.neutral.some(m => m.photoId === photoId)) return 'neutral'
  if (g.rejects.some(m => m.photoId === photoId)) return 'rejects'
  return null
}

function GroupSection(props: {
  groupKey: GroupKey
  title: string
  count: number
  collapsed: boolean
  onToggle: () => void
  items: React.ReactNode
  // Phase 14 — drag-to-recategorize drop target.
  isDropTarget: boolean
  onDropPhoto: (markerId: string) => void
  recatMime: string
}) {
  const { groupKey, title, count, collapsed, onToggle, items, isDropTarget, onDropPhoto, recatMime } = props
  const [dragOver, setDragOver] = useState(false)

  // Drop handlers live on the whole section (header + body) so an empty or
  // collapsed group still accepts a dropped row. preventDefault on dragOver is
  // what makes the element a valid drop target.
  const handleDragOver = (e: React.DragEvent) => {
    if (!isDropTarget) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
    if (!dragOver) setDragOver(true)
  }
  const handleDrop = (e: React.DragEvent) => {
    setDragOver(false)
    if (!isDropTarget) return
    const markerId = e.dataTransfer.getData(recatMime)
    if (markerId) {
      e.preventDefault()
      onDropPhoto(markerId)
    }
  }

  return (
    <Box
      onDragOver={handleDragOver}
      onDragLeave={() => setDragOver(false)}
      onDrop={handleDrop}
      sx={dragOver ? { outline: '2px dashed', outlineColor: 'primary.main', outlineOffset: '-2px', bgcolor: 'action.hover' } : undefined}
    >
      <ListItemButton
        onClick={onToggle}
        sx={{ py: 0.5, px: 1.5, gap: 1, bgcolor: 'grey.50', [TOUCH]: { minHeight: TOUCH_PX } }}
        aria-expanded={count === 0 ? undefined : !collapsed}
      >
        <Box aria-hidden sx={{ display: 'flex', color: GROUP_LOOK[groupKey].color, '& svg': { fontSize: 18 } }}>{GROUP_LOOK[groupKey].icon}</Box>
        <ListItemText
          primary={`${title} (${count})`}
          slotProps={{
            primary: { variant: 'body2', sx: { fontWeight: 600 } }
          }}
        />
        {/* An empty group has nothing to unfold. */}
        {count > 0 && (collapsed ? <ExpandMore fontSize="small" /> : <ExpandLess fontSize="small" />)}
      </ListItemButton>
      <Collapse in={!collapsed}>
        {count === 0 ? null : <List dense disablePadding>{items}</List>}
      </Collapse>
    </Box>
  );
}

function renderGroupItems(
  g: ReturnType<typeof groupPhotosByFlag>,
  key: GroupKey,
  ctx: {
    storage: StorageInterface | null
    photosDir: DirectoryHandle | null
    onRowClick: (photoId: string, markerId: string, e: React.MouseEvent) => void
    onRowDoubleClick?: (photoId: string) => void
    selectedIds: readonly string[]
    activePhotoId: string | null
    onPhotoDelete: (photoId: string) => void | Promise<void>
    onPhotoRename: (photoId: string, newName: string) => void | Promise<void>
    /** Opens the window for a new name, on a touch screen. */
    onAskRename: (photoId: string, name: string) => void
    deleteTooltip: string
    renameTooltip: string
    renamePlaceholder: string
    renameSaveAria: string
    recatMime: string
    recatEnabled: boolean
    onRowDragStart: (group: GroupKey) => void
    onRowDragEnd: () => void
    onNoGpsPhotoClick?: (photoId: string) => void
    /** Per-photo set membership (set1/set2) from the TP break; empty when none. */
    setByPhotoId: ReadonlyMap<string, SetKey>
    /** Localized caption for the set1│set2 divider row. */
    setBreakLabel: string
    /** Number of turning-point photos without a set; they are the last rows of their group. */
    turningToSort: number
    /** Localized caption for the divider above those rows. */
    toSortLabel: string
    isTouch: boolean
  },
): React.ReactNode {
  const commonRenameCtx = {
    onRename: ctx.onPhotoRename,
    onAskRename: ctx.onAskRename,
    renameTooltip: ctx.renameTooltip,
    renamePlaceholder: ctx.renamePlaceholder,
    renameSaveAria: ctx.renameSaveAria,
    isTouch: ctx.isTouch,
  }
  const selectedSet = new Set(ctx.selectedIds)
  if (key === 'noGps') {
    return g.noGps.map(p => (
      <PhotoListItem
        key={p.photoId}
        photoId={p.photoId}
        displayName={noGpsPhotoDisplayName(p)}
        originalFilename={p.filename}
        storage={ctx.storage}
        photosDir={ctx.photosDir}
        // Phase 14 — clicking a no-GPS row starts placing it on the map
        // (provisional pin at map center). Distinct from the drag below: a
        // drag fires only on motion, a click only without it.
        onNoGpsClick={ctx.onNoGpsPhotoClick}
        // Double-click opens the full-res preview (same as GPS rows).
        onRowDoubleClick={ctx.onRowDoubleClick}
        selected={false}
        active={false}
        // Drag the row straight onto the map to place it — same drag type the
        // bottom tray uses, so it lands at the drop point as a Track pick via
        // the map's existing NO_GPS_PHOTO_DRAG_TYPE drop handler. NOT the
        // recategorise drag (that's GPS-rows-only, drops onto panel groups), so
        // we deliberately pass no `dragGroup` and no `onRowDragEnd`: a drag
        // from here must never touch the group-highlight state.
        dragMime={NO_GPS_PHOTO_DRAG_TYPE}
        dragData={p.photoId}
        onDelete={ctx.onPhotoDelete}
        deleteTooltip={ctx.deleteTooltip}
        {...commonRenameCtx}
      />
    ))
  }
  const list = g[key]
  // Set1│set2 divider — only inside the two pick groups, and only when this
  // group straddles the break (has set1 photos followed by set2 photos). The
  // index is computed from the SAME partition the editor receives.
  const dividerIndex = (key === 'picksTurning' || key === 'picksTrack')
    ? setBreakDividerIndex(list.map(m => m.photoId!), ctx.setByPhotoId)
    : -1
  // Without this line the photos nobody decided about would read as set 2.
  const toSortIndex = key === 'picksTurning' && ctx.turningToSort > 0 ? list.length - ctx.turningToSort : -1
  const rows: React.ReactNode[] = []
  list.forEach((m, i) => {
    if (i === dividerIndex) {
      rows.push(<SetBreakDivider key="set-break-divider" icon={<ContentCut sx={{ fontSize: 12 }} />} label={ctx.setBreakLabel} />)
    }
    if (i === toSortIndex) {
      rows.push(<SetBreakDivider key="to-sort-divider" icon={<PanToolAlt sx={{ fontSize: 12 }} />} label={ctx.toSortLabel} />)
    }
    rows.push(
      <PhotoListItem
        key={m.id}
        photoId={m.photoId!}
        markerId={m.id}
        displayName={photoMarkerDisplayName(m)}
        originalFilename={m.name}
        storage={ctx.storage}
        photosDir={ctx.photosDir}
        onRowClick={ctx.onRowClick}
        onRowDoubleClick={ctx.onRowDoubleClick}
        selected={selectedSet.has(m.photoId!)}
        active={m.photoId === ctx.activePhotoId}
        // Recat drag payload as two plain strings so the memo can compare it by
        // value; both undefined when the parent didn't wire onPhotoSetFlag.
        dragMime={ctx.recatEnabled ? ctx.recatMime : undefined}
        dragData={ctx.recatEnabled ? m.id : undefined}
        dragGroup={key}
        onRowDragStart={ctx.onRowDragStart}
        onRowDragEnd={ctx.onRowDragEnd}
        onDelete={ctx.onPhotoDelete}
        deleteTooltip={ctx.deleteTooltip}
        {...commonRenameCtx}
      />
    )
  })
  return rows
}

/**
 * Thin labelled separator within a pick group: where set 2 begins (scissors, as
 * on the break TP's badge on the map) and where the photos to sort by hand begin.
 */
function SetBreakDivider(props: { icon: React.ReactNode; label: string }) {
  return (
    <Box
      sx={{
        display: 'flex',
        alignItems: 'center',
        gap: 0.75,
        px: 1,
        py: 0.25,
        color: 'primary.main',
        '&::before, &::after': {
          content: '""',
          flex: 1,
          height: '1px',
          bgcolor: (theme) => alpha(theme.palette.primary.main, 0.4),
        },
      }}
    >
      {props.icon}
      <Typography variant="caption" sx={{ fontWeight: 600, whiteSpace: 'nowrap', fontSize: 10, textTransform: 'uppercase', letterSpacing: 0.5 }}>
        {props.label}
      </Typography>
    </Box>
  )
}

/* ──────────────────────────────────────────────────────────────────────
 *  Static row chrome. These `sx` objects contain no per-row value, so they are
 *  hoisted to module scope: MUI hashes an sx object into a class on every
 *  render it sees, and a 120-row list re-created five of them per row.
 * ────────────────────────────────────────────────────────────────────── */

/** Row root — hover reveals the rename/delete buttons (photo-helper tile parity). */
const ROW_ROOT_SX = {
  position: 'relative',
  '&:hover .photo-row-delete': { opacity: 1 },
  '&:hover .photo-row-rename': { opacity: 1 },
} as const

/** Fixed-size thumbnail well; stays grey while the thumb is missing/loading. */
const ROW_THUMB_SX = {
  width: THUMB_W_PX,
  height: THUMB_H_PX,
  flexShrink: 0,
  bgcolor: 'grey.100',
  borderRadius: 0.5,
  overflow: 'hidden',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
} as const

const ROW_SAVE_BTN_SX = {
  position: 'absolute',
  top: '50%',
  right: 4,
  transform: 'translateY(-50%)',
  width: 24,
  height: 24,
  bgcolor: 'success.main',
  color: 'white',
  opacity: 1,
  '&:hover': { bgcolor: 'success.dark' },
} as const

const ROW_RENAME_BTN_SX = {
  position: 'absolute',
  top: '50%',
  right: 32, // sits left of the X
  transform: 'translateY(-50%)',
  width: 24,
  height: 24,
  bgcolor: 'rgba(25, 118, 210, 0.85)',
  color: 'white',
  opacity: 0.6,
  transition: 'opacity 0.15s ease, background-color 0.15s ease',
  '&:hover': {
    bgcolor: 'rgba(21, 101, 192, 1)',
    opacity: 1,
  },
} as const

const ROW_DELETE_BTN_SX = {
  position: 'absolute',
  top: '50%',
  right: 4,
  transform: 'translateY(-50%)',
  width: 24,
  height: 24,
  bgcolor: 'rgba(220, 53, 69, 0.92)', // Same red as photo-helper grid tiles
  color: 'white',
  opacity: 0.6, // Visible at rest — discoverable without hover
  transition: 'opacity 0.15s ease, background-color 0.15s ease',
  '&:hover': {
    bgcolor: 'rgba(200, 35, 51, 1)',
    opacity: 1,
  },
} as const

/**
 * A row's inputs, deliberately closure-free: every member is a primitive or a
 * reference the panel keeps stable across renders, so `memo` below can compare
 * them by value. The row identifies ITSELF back to the panel (it passes its own
 * photoId/markerId into the shared handlers) rather than being handed
 * per-row lambdas, which is what used to defeat memoization here.
 */
type PhotoListItemProps = {
  photoId: string
  /** GPS rows: the marker id handed to `onRowClick` and used as the recat drag
   *  payload. Undefined for no-GPS rows, which have no marker. */
  markerId?: string
  /** Custom name if set, else the original filename — the primary label + edit seed. */
  displayName: string
  /** Original camera filename. Shown as a secondary line only when renamed. */
  originalFilename: string
  storage: StorageInterface | null
  photosDir: DirectoryHandle | null
  /**
   * GPS rows only. Receives (photoId, markerId, event) so the panel can branch
   * on modifier keys (Ctrl/Cmd → toggle in variant selection, Shift → range
   * select, plain click → fly to marker). Undefined = no single-click action.
   */
  onRowClick?: (photoId: string, markerId: string, e: React.MouseEvent) => void
  /** No-GPS rows only — click-to-place (provisional pin at map center). */
  onNoGpsClick?: (photoId: string) => void
  /**
   * Double-click opens the full-res preview. Independent of the single click;
   * the preceding single-clicks still fire. Undefined disables it.
   */
  onRowDoubleClick?: (photoId: string) => void
  /** Whether this row is part of the variant-compare selection. */
  selected: boolean
  /**
   * Whether this is the active photo (its map popup is open). Renders a
   * filled tint and scrolls the row into view. Independent of `selected`.
   */
  active: boolean
  /** HTML5 drag MIME + payload, as two strings so memo compares them by value.
   *  Both undefined = the row is not draggable. */
  dragMime?: string
  dragData?: string
  /**
   * The group this row is dragged FROM, driving the recategorize drop-target
   * highlight. Undefined for the no-GPS map-drop drag, which must NOT touch
   * that highlight (see the no-GPS branch of renderGroupItems).
   */
  dragGroup?: GroupKey
  onRowDragStart?: (group: GroupKey) => void
  onRowDragEnd?: () => void
  onDelete: (photoId: string) => void | Promise<void>
  deleteTooltip: string
  onRename: (photoId: string, newName: string) => void | Promise<void>
  onAskRename: (photoId: string, name: string) => void
  renameTooltip: string
  renamePlaceholder: string
  renameSaveAria: string
  /** One big button with a menu instead of the two small ones, which a finger cannot tell apart. */
  isTouch: boolean
}

const PhotoListItem = memo(function PhotoListItem(props: PhotoListItemProps) {
  const {
    photoId, markerId, displayName, originalFilename, storage, photosDir,
    onRowClick, onNoGpsClick, onRowDoubleClick, selected, active, onDelete, deleteTooltip,
    onRename, onAskRename, renameTooltip, renamePlaceholder, renameSaveAria, isTouch,
    dragMime, dragData, dragGroup, onRowDragStart, onRowDragEnd,
  } = props
  const rowRef = useRef<HTMLDivElement | null>(null)
  const [editing, setEditing] = useState(false)

  // Thumbnail I/O is deferred until the row is (nearly) on screen. Every mounted
  // row used to fetch at mount — including rows inside the default-collapsed
  // "rejects" group, which <Collapse> keeps mounted — and on Electron each fetch
  // is an IPC round-trip plus a synchronous readFileSync + base64 on the main
  // process (desktop/main.js `storage-get-photo`). usePhotoThumbUrl already
  // treats a null storage as "missing" and reloads once it becomes non-null, so
  // gating its inputs changes nothing the user sees once the row is visible.
  // No IntersectionObserver (jsdom, very old viewers) → treat the row as visible
  // so the fallback is exactly today's eager behaviour.
  const [thumbWanted, setThumbWanted] = useState(() => typeof IntersectionObserver === 'undefined')
  const scrollRoot = useContext(ThumbScrollRootContext)
  useEffect(() => {
    if (thumbWanted) return
    const el = rowRef.current
    if (!el) return
    // Inside the panel, wait for its scroll box rather than observing against
    // the viewport for one commit and immediately re-observing.
    if (scrollRoot === null) return
    // The root is that scroll box, because `rootMargin` expands only the ROOT's
    // rectangle: with the viewport as root the panel clipped each row to its
    // plain rect and the 200 px prefetch did nothing at all. The spec still
    // clips by every scrolling ancestor, so rows inside a height-0 Collapse
    // correctly do NOT intersect.
    const io = new IntersectionObserver(entries => {
      if (entries.some(e => e.isIntersecting)) {
        setThumbWanted(true)
        io.disconnect()
      }
    }, { root: scrollRoot, rootMargin: THUMB_PREFETCH_MARGIN })
    io.observe(el)
    return () => io.disconnect()
  }, [thumbWanted, scrollRoot])
  const { url, state } = usePhotoThumbUrl(thumbWanted ? storage : null, thumbWanted ? photosDir : null, photoId)

  // Bring the active row into view when it becomes active (e.g. the user
  // clicked its marker on the map). `block: 'nearest'` avoids yanking the
  // scroll when the row is already visible.
  useEffect(() => {
    if (active) rowRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [active])
  // `draft` is the in-progress text. Seeded with the current display value on
  // every entry into edit mode so a previous cancel doesn't leak into the
  // next session.
  const [draft, setDraft] = useState(displayName)
  // Show the camera filename underneath only when a custom name is in effect —
  // otherwise the row would print the same string twice.
  const showOriginal = displayName !== originalFilename

  // GPS rows route through onRowClick (which needs the marker id); no-GPS rows
  // through onNoGpsClick. A row with neither has no single-click action at all.
  const handleClick = onRowClick && markerId !== undefined
    ? (e: React.MouseEvent) => onRowClick(photoId, markerId, e)
    : onNoGpsClick
      ? () => onNoGpsClick(photoId)
      : undefined
  const handleDoubleClick = onRowDoubleClick ? () => onRowDoubleClick(photoId) : undefined

  // Phase 14 — drag. Disabled while editing so the rename field stays
  // text-selectable. Click/selection still work (a drag only fires on real
  // motion). The thumbnail <img> sets draggable={false} so the photo itself
  // isn't what gets dragged.
  const canDrag = dragMime !== undefined && dragData !== undefined && !editing
  const handleDragStart = (e: React.DragEvent) => {
    e.dataTransfer.setData(dragMime!, dragData!)
    e.dataTransfer.effectAllowed = 'move'
    // Only the recategorize drag arms the group highlight; the no-GPS map-drop
    // drag carries no group and must leave that state alone.
    if (dragGroup !== undefined) onRowDragStart?.(dragGroup)
  }

  const beginEdit = () => {
    setDraft(displayName)
    setEditing(true)
  }
  const commit = () => {
    const next = normalizeRename(draft, displayName)
    setEditing(false)
    if (next !== null) void onRename(photoId, next)
  }
  const cancel = () => {
    setEditing(false)
  }

  return (
    <Box
      ref={rowRef}
      draggable={canDrag}
      onDragStart={canDrag ? handleDragStart : undefined}
      // Mirrors the pre-WP2f gating exactly: a row in edit mode, and any no-GPS
      // row (no dragGroup), never registers a drag-end, so a drag from them
      // cannot clear a highlight another row armed.
      onDragEnd={canDrag && dragGroup !== undefined ? onRowDragEnd : undefined}
      sx={ROW_ROOT_SX}
    >
      <ListItemButton
        onClick={editing ? undefined : handleClick}
        onDoubleClick={editing ? undefined : handleDoubleClick}
        // A disabled button swallows dblclick too, so only disable when the
        // row has neither a click nor a double-click action.
        disabled={!editing && !handleClick && !handleDoubleClick}
        selected={selected}
        // Edit mode renders as a div so the inner TextField isn't nested
        // inside a <button> (a11y violation + focus contention). Spread
        // `component` conditionally — MUI's overload typing rejects
        // `component={undefined}`.
        {...(editing ? { component: 'div' as const } : {})}
        // Two icon-buttons live in the right pad (rename + delete) when
        // not editing; one (save) when editing. pr: 7 covers the wider case.
        // Left border accent on selected rows so the variant selection is
        // obvious even on rejected rows (which would otherwise have only
        // the subtle MUI `selected` highlight to lean on).
        sx={{
          py: 0.5,
          gap: 1,
          pr: 7,
          [TOUCH]: { minHeight: 48 },
          ...(selected && {
            borderLeft: '3px solid',
            borderLeftColor: 'secondary.main',
            pl: 0.625, // standard ListItemButton pl is 16px; offset by border so text doesn't shift
          }),
          // Active photo (map popup open): filled primary tint. Distinct from
          // the variant `selected` left-border accent so a row can show both.
          ...(active && {
            backgroundColor: (theme) => alpha(theme.palette.primary.main, 0.14),
            '&:hover': { backgroundColor: (theme) => alpha(theme.palette.primary.main, 0.2) },
          }),
        }}
      >
        <Box sx={ROW_THUMB_SX}>
          {state === 'ready' && url && (
            <img
              src={url}
              alt={displayName}
              draggable={false}
              style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }}
            />
          )}
        </Box>
        {editing ? (
          <TextField
            value={draft}
            onChange={e => setDraft(e.target.value)}
            // `autoFocus` + `selectOnFocus` (via inputProps onFocus) makes
            // the user-typed first character REPLACE the camera filename
            // rather than appending — the whole point of rename is to
            // replace, not extend.
            autoFocus
            onFocus={e => e.target.select()}
            onKeyDown={e => {
              if (e.key === 'Enter') {
                e.preventDefault()
                commit()
              } else if (e.key === 'Escape') {
                e.preventDefault()
                cancel()
              }
              // stopPropagation prevents ListItemButton from re-interpreting
              // Space/Enter as activation while the user is typing.
              e.stopPropagation()
            }}
            onBlur={commit}
            onClick={e => e.stopPropagation()}
            placeholder={renamePlaceholder}
            size="small"
            variant="standard"
            fullWidth
            slotProps={{
              htmlInput: { 'aria-label': renameTooltip, maxLength: 200, style: { fontSize: 12 } }
            }}
          />
        ) : (
          <ListItemText
            primary={displayName}
            // Original camera filename underneath, but only when renamed —
            // gives the user the workflow name (TP1) AND the camera reference.
            secondary={showOriginal ? originalFilename : undefined}
            slotProps={{
              primary: { variant: 'body2', noWrap: true, sx: { fontSize: 12 } },
              secondary: { variant: 'caption', noWrap: true, sx: { fontSize: 10 } }
            }} />
        )}
      </ListItemButton>
      {editing ? (
        <Tooltip title={renameSaveAria} placement="left" enterDelay={400}>
          <IconButton
            // MouseDown on the save button would otherwise blur the input
            // and fire commit() via onBlur BEFORE this onClick — meaning we
            // commit on the OLD draft and then this handler runs on stale
            // state. Stopping mousedown keeps focus, so onClick is the
            // single commit path.
            onMouseDown={e => e.preventDefault()}
            onClick={e => {
              e.stopPropagation()
              commit()
            }}
            aria-label={renameSaveAria}
            size="small"
            sx={ROW_SAVE_BTN_SX}
          >
            <Check sx={{ fontSize: 14 }} />
          </IconButton>
        </Tooltip>
      ) : isTouch ? (
        <PhotoRowMenu
          name={displayName}
          onRename={() => onAskRename(photoId, displayName)}
          onDelete={() => { void onDelete(photoId) }}
          onPreview={handleDoubleClick}
        />
      ) : (
        <>
          <Tooltip title={renameTooltip} placement="left" enterDelay={400}>
            <IconButton
              className="photo-row-rename"
              onMouseDown={e => e.stopPropagation()}
              onClick={e => {
                e.stopPropagation()
                beginEdit()
              }}
              aria-label={renameTooltip}
              size="small"
              sx={ROW_RENAME_BTN_SX}
            >
              <EditOutlined sx={{ fontSize: 14 }} />
            </IconButton>
          </Tooltip>
          <Tooltip title={deleteTooltip} placement="left" enterDelay={400}>
            <IconButton
              className="photo-row-delete"
              // stopPropagation so the row's click (fly to marker) doesn't
              // fire when the user clicks the X. `MouseDown` is also stopped
              // because ListItemButton has its own ripple-effect handler that
              // can swallow the click otherwise.
              onMouseDown={e => e.stopPropagation()}
              onClick={e => {
                e.stopPropagation()
                void onDelete(photoId)
              }}
              aria-label={deleteTooltip}
              size="small"
              sx={ROW_DELETE_BTN_SX}
            >
              <Close sx={{ fontSize: 14 }} />
            </IconButton>
          </Tooltip>
        </>
      )}
    </Box>
  );
})
