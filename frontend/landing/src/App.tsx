import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Alert, Box, Button, CircularProgress, Container, Stack, Typography } from '@mui/material'
import AddIcon from '@mui/icons-material/Add'
import type {
  CleanupCandidate,
  CompetitionMetadata,
  CompetitionsIndex,
  Discipline,
} from '@airq/competitions'
import { openTool, takeBackupRequest, type RecoveryNotices, type ToolName } from '@airq/shared-platform'
import type { PickedFile } from '@airq/shared-project-file'
import { OpenProjectDialog, SaveProjectDialog, StartNewDialog, } from '@airq/shared-project-file/screens'
import { shellText, type ShellStep } from '@airq/shared-shell'
import { DeletionCancelledError, isLockBusy } from '@airq/shared-storage'
import { countBucket, track, type UsageEvents } from '@airq/shared-usage'
import { useI18n } from './contexts/I18nContext'
import { PRIVACY_PAGE, useDrive } from './services/drive'
import { forgetPhotos, keepFacts } from './services/keepFacts'
import { describeLoadFailure, type LoadFailure } from './services/loadFailure'
import { platform } from './services/platform'
import { nextStep, type EditorProgress, type MapProgress } from './services/progress'
import type { CompetitionProgress } from './services/readProgress'
import { useNextFocus } from './useNextFocus'
import { BrowserSupportGate } from './components/BrowserSupportGate'
import { CleanupBanner } from './components/CleanupBanner'
import { CleanupDialog } from './components/CleanupDialog'
import { CompetitionHeader } from './components/CompetitionHeader'
import { CompetitionLibrary } from './components/CompetitionLibrary'
import { DeleteDialog } from './components/DeleteDialog'
import { FileDrop } from './components/FileDrop'
import { LandingBar } from './components/LandingBar'
import { LoadFailedAlert } from './components/LoadFailedAlert'
import { MeasuringFooter } from './components/MeasuringFooter'
import { NewCompetitionForm } from './components/NewCompetitionForm'
import { OpenFileButton } from './components/OpenFileButton'
import { OlderCompetitions } from './components/OlderCompetitions'
import { ConfigNotice, RecoveryNotice } from './components/RecoveryNotice'
import { StepCard, type Fact } from './components/StepCard'
import { PhotosPicture, RoutePicture } from './components/StepPictures'

type AppStep = Exclude<ShellStep, 'home'>
/** Renaming is not among the reported actions: the relay takes only a fixed list. */
type CompetitionAction = UsageEvents['competition_action_failed']['action'] | 'rename'
type Translate = ReturnType<typeof useI18n>['t']

const { storage } = platform

/**
 * How long the list waits for the clean-up of interrupted openings. It takes a few
 * milliseconds, or a second when another tab is just opening a competition.
 */
const CLEAN_UP_MS = 2000

/** Shown for a competition whose progress could not be read: its cards still open the tools. */
const UNKNOWN_PROGRESS: CompetitionProgress = { map: null, editor: null, thumbs: [], isEmpty: false }

/**
 * Run a step that only adds something to the list already on the page. When it fails,
 * `fallback` stands in: one competition that cannot be read used to turn a loaded list into
 * "could not be loaded" (2026-12-31).
 */
async function orElse<T>(what: string, step: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await step()
  } catch (e) {
    console.error(`${what} could not be read:`, e)
    return fallback
  }
}

/** Where each step lives and what it is called in the usage reports. */
const APPS = {
  map: { path: 'map-corridors', event: 'map_corridors' },
  editor: { path: 'photo-helper', event: 'photo_helper' },
} as const satisfies Record<AppStep, { path: ToolName; event: UsageEvents['app_opened']['app'] }>

/** A line per count that is not zero. */
const counted = (t: Translate, kind: Fact['kind'], key: string, count: number): Fact[] =>
  count > 0 ? [{ kind, text: t(`progress.${key}`, { count }) }] : []

/** What is done on the map and what is left. */
function mapFacts(t: Translate, map: MapProgress | null): Fact[] {
  if (!map) return [{ kind: 'info', text: t('progress.unknown') }]
  return [
    ...(map.hasRoute ? [{ kind: 'done' as const, text: t('progress.route') }] : []),
    ...(map.hasDraft ? [{ kind: 'todo' as const, text: t(map.hasRoute ? 'progress.draftChange' : 'progress.draft') }] : []),
    ...(map.hasRoute || map.hasDraft ? [] : [{ kind: 'info' as const, text: t('progress.noRoute') }]),
    ...(map.placed + map.withoutPosition === 0 ? [{ kind: 'info' as const, text: t('progress.noPhotos') }] : []),
    ...counted(t, 'done', 'placed', map.placed),
    ...counted(t, 'todo', 'withoutPosition', map.withoutPosition),
  ]
}

/** What is on the printed sheets and what is not. */
function editorFacts(t: Translate, editor: EditorProgress | null): Fact[] {
  if (!editor) return [{ kind: 'info', text: t('progress.unknown') }]
  const { track: onTrack, turning, waiting } = editor
  if (onTrack + turning + waiting === 0) return [{ kind: 'info', text: t('progress.noPhotos') }]
  return [
    ...counted(t, 'done', 'track', onTrack),
    ...counted(t, 'done', 'turning', turning),
    ...counted(t, 'todo', 'waiting', waiting),
  ]
}

/** Outside the component, so that the dialog asks once and not at every render. */
const openElsewhere = (id: string) => storage.openElsewhere(id)
/** For the backup that runs by itself: work another tab has not saved yet would be missing in it. */
const isOpenElsewhere = async (id: string) => (await storage.openElsewhere(id)).length > 0
/** After signing out; the user has chosen what to delete, and Drive has just confirmed its backup. */
const deleteBackedUp = async (id: string) => { await storage.deleteCompetition(id) }


/** Where the page starts again after a change: the open competition, or the form when there is none. */
const start = () => document.querySelector<HTMLElement>('main form input') ?? document.querySelector<HTMLElement>('main h1')

/** The Delete button next to that of `id`, for deleting several one after another. */
function neighbourDelete(id: string): HTMLElement | null | undefined {
  const row = document.querySelector(`[data-competition="${id}"]`)
  const beside = row?.nextElementSibling ?? row?.previousElementSibling
  return beside?.querySelector<HTMLElement>('[data-action="delete"]')
}

function LandingMain() {
  const { t, locale } = useI18n()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  // Separate from `error`: a failed LOAD replaces the competition (an empty form
  // would read as "you have no competitions") and offers a retry.
  const [loadFailure, setLoadFailure] = useState<LoadFailure | null>(null)
  const loadFailed = loadFailure !== null
  const [recovery, setRecovery] = useState<RecoveryNotices>({})
  /** The new competition had to be created without the chosen folder (Windows). */
  const [folderDropped, setFolderDropped] = useState(false)
  const [index, setIndex] = useState<CompetitionsIndex | null>(null)
  /** Tied to its competition, so that it is never shown under another one. */
  const [progress, setProgress] = useState<{ id: string; data: CompetitionProgress } | null>(null)
  const [creating, setCreating] = useState(false)
  /** The user is asked whether to save the open competition before a new one is started. */
  const [askingToSave, setAskingToSave] = useState(false)
  const [toSave, setToSave] = useState<CompetitionMetadata | null>(null)
  const [toOpen, setToOpen] = useState<PickedFile | null>(null)
  /**
   * Ids of what was opened from a file just now, and on the web of the competition open
   * until then. Not the names: both can be renamed, deleted or opened again while the
   * message is on the page, which then said what was no longer true (2026-12-30).
   */
  const [opened, setOpened] = useState<{ id: string; previousId?: string; fromDrive?: boolean } | null>(null)
  const [toDelete, setToDelete] = useState<CompetitionMetadata | null>(null)
  const [leavingTo, setLeavingTo] = useState<AppStep | null>(null)
  const [cleanupCandidates, setCleanupCandidates] = useState<CleanupCandidate[]>([])
  const [cleanupDismissed, setCleanupDismissed] = useState(false)
  const [cleanupOpen, setCleanupOpen] = useState(false)
  // The list is reloaded after every change; the offer counts once per visit.
  const cleanupReported = useRef(false)

  // Loads overlap when the user changes something before the first one has looked
  // into every folder. The last one started wins; an older one would bring back
  // the competition just deleted, or a spinner that never ends (2026-12-28).
  const latestLoad = useRef(0)
  const focusNext = useNextFocus()

  /** All that is shown about the loaded list. Never rejects: the list is usable without it. */
  const loadFacts = useCallback(async (next: CompetitionsIndex, outdated: () => boolean) => {
    const openId = next.activeCompetitionId
    if (openId) {
      const data = await orElse('The progress', () => storage.getProgress(openId), UNKNOWN_PROGRESS)
      if (outdated()) return
      setProgress({ id: openId, data })
    }
    // After the open competition is on screen: it needs a look into every folder.
    const uncounted = { ...next, competitions: next.competitions.map((c) => ({ ...c, photosRead: false })) }
    const dated = await orElse('The last changes', () => storage.withRealDates(next), uncounted)
    if (outdated()) return
    setIndex(dated)
    const candidates = await orElse('What to clean up', () => storage.getCleanupCandidates(dated), [])
    if (outdated()) return
    setCleanupCandidates(candidates)
    if (candidates.length > 0 && !cleanupReported.current) {
      cleanupReported.current = true
      track('cleanup_offered', { count: countBucket(candidates.length) })
    }
  }, [])

  const reload = useCallback(async () => {
    const run = ++latestLoad.current
    const outdated = () => run !== latestLoad.current
    setLoading(true)
    try {
      const next = await storage.getIndex()
      if (outdated()) return
      setIndex((shown) => keepFacts(next, shown))
      setLoadFailure(null)
      await loadFacts(next, outdated)
      if (outdated()) return
    } catch (e) {
      if (outdated()) return
      console.error('Failed to load competitions:', e)
      setLoadFailure(describeLoadFailure(e))
      track('list_load_failed')
    }
    // Asked for after a failure too: the settings may have been repaired although
    // the list is unavailable. Only ever added, never cleared here: a notice stays
    // until dismissed, not until the next reload that finds everything healthy.
    const repaired = await storage.takeRecovery()
    setRecovery((shown) => ({ ...shown, ...repaired }))
    if (repaired.index) {
      const { cause, competitionCount } = repaired.index
      track('recovery_shown', { cause, count: countBucket(competitionCount) })
    }
    if (!outdated()) setLoading(false)
  }, [loadFacts])

  /** Take a notice off the page; the Windows app then stops keeping it. */
  const dismissRecovery = (kind: keyof RecoveryNotices) => {
    setRecovery((shown) => ({ ...shown, [kind]: undefined }))
    // Not worth an error on the page: the notice only comes back at the next start.
    storage.dismissRecovery(kind).catch((e) => console.error('Failed to dismiss a notice:', e))
  }

  useEffect(() => {
    // First of all, so that a competition written only in part is not shown for a moment.
    // Not at any price: the clean-up waits for the locks of other tabs, and a list that is
    // in order must not wait with it (2026-12-31). A rebuilt list leaves such ones out itself.
    void (async () => {
      let isClean = false
      const cleanUp = storage.removeInterruptedOpenings()
        .catch((e: unknown) => console.error('Interrupted openings were not removed:', e))
        .then(() => { isClean = true })
      await Promise.race([cleanUp, new Promise((done) => setTimeout(done, CLEAN_UP_MS))])
      const wasClean = isClean
      await reload()
      if (wasClean) return
      // It may have taken something out of the list that is on the page now.
      await cleanUp
      await reload()
    })()
  }, [reload])

  // The browser's Back button may bring this page back exactly as it was left:
  // with the spinner of the opened step and with the numbers from before the visit.
  useEffect(() => {
    const onShow = (e: PageTransitionEvent) => {
      if (!e.persisted) return
      setLeavingTo(null)
      setCreating(false)
      setIndex((shown) => shown && forgetPhotos(shown))
      reload()
    }
    window.addEventListener('pageshow', onShow)
    return () => window.removeEventListener('pageshow', onShow)
  }, [reload])

  const competitions: CompetitionMetadata[] = index?.competitions ?? []
  // Nothing can be opened while the list is unavailable, even if an earlier load
  // succeeded: the sub-apps would hit the same failing storage.
  const activeId = loadFailed ? null : (index?.activeCompetitionId ?? null)
  const active = competitions.find((c) => c.id === activeId) ?? null
  const discipline: Discipline = active?.discipline ?? 'rally'
  const shown = active && progress?.id === active.id ? progress.data : null

  /** Leave for a step. The button shows it until the next page is here. Resolves to false when it failed. */
  const open = async (step: AppStep, id: string, kind: Discipline) => {
    setLeavingTo(step)
    track('app_opened', { app: APPS[step].event, discipline: kind })
    try {
      await openTool(APPS[step].path, { competitionId: id, discipline: kind })
      return true
    } catch (e) {
      console.error('Failed to open an app:', e)
      setLeavingTo(null)
      setError(t('competition.openFailed'))
      return false
    }
  }

  // The message is at the top, the button may have been in the list at the bottom.
  const errorRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView?.({ block: 'center' })
  }, [error])

  /** Show why a change was not stored, in the user's language. */
  const reportActionFailure = (action: CompetitionAction, e: unknown) => {
    const isDelete = action === 'delete'
    // A delete has a fixed, translated text: the reasons thrown there (files
    // left behind, competition in use) are internal English messages.
    setError(
      isLockBusy(e) ? t(isDelete ? 'competition.deleteBusy' : 'competition.actionBusy')
        : isDelete ? t('competition.deleteFailed')
        : t('competition.actionFailed', { error: e instanceof Error ? e.message : String(e) }),
    )
    if (action !== 'rename') track('competition_action_failed', { action })
  }

  /** Whether another tab deleted it. Not being able to tell counts as no. */
  const isGone = async (id: string): Promise<boolean> => {
    try {
      return !(await storage.getIndex()).competitions.some((c) => c.id === id)
    } catch {
      return false
    }
  }

  /** Run a change of `id`, then show the new state. Resolves to false when it failed. */
  const change = async (action: CompetitionAction, id: string, run: () => Promise<unknown>, done?: () => void) => {
    setError(null)
    try {
      await run()
      done?.()
    } catch (e) {
      // The user's own decision; the page shows what it showed before.
      if (e instanceof DeletionCancelledError) return false
      console.error(`Competition action failed (${action}):`, e)
      if (await isGone(id)) {
        // Trying again could never work, so the page shows the list as it is now.
        setError(t('competition.gone'))
        await reload()
        return false
      }
      reportActionFailure(action, e)
      return false
    }
    await reload()
    return true
  }

  /** Create a competition and go on to the map. Resolves to false when it failed. */
  const create = async (name: string, kind: Discipline, folder?: string) => {
    setError(null)
    try {
      const created = await storage.createCompetition(name, kind, folder)
      track('competition_created', { total: countBucket(competitions.length + 1) })
      // Without the folder it was meant to have, stay: on the map nobody would learn
      // of it. The competition exists either way, so the form has done its work even
      // when the map does not open, and trying again would create a second one.
      if (created.workingDirRejected) setFolderDropped(true)
      if (created.workingDirRejected || !(await open('map', created.id, kind))) {
        await reload()
        setCreating(false)
      }
      return true
    } catch (e) {
      console.error('Failed to create:', e)
      reportActionFailure('create', e)
      return false
    }
  }

  /** A step card; both are built the same way. */
  const card = (step: AppStep, position: number, facts: Fact[], picture: ReactNode, started: boolean | null) => {
    if (!active || !shown) return null
    const isNext = nextStep(shown.map, shown.editor) === step
    return (
      <StepCard
        step={step}
        position={position}
        title={shellText(locale, step)}
        facts={facts}
        picture={picture}
        isNext={isNext}
        // Null: could not be read. "Start" would say that nothing is there yet.
        action={t(!isNext || started === null ? 'progress.open' : started ? 'progress.continue' : 'progress.begin')}
        opening={leavingTo === step}
        disabled={leavingTo !== null}
        onOpen={() => open(step, active.id, discipline)}
      />
    )
  }

  /** Show the form. The web first offers to keep the open competition in a file. */
  const startNew = async () => {
    if (platform.isDesktop || !active || !shown) return setCreating(true)
    // Empty when this page was loaded; another tab may have filled it since (2026-12-29).
    const isEmpty = shown.isEmpty && (await storage.getProgress(active.id).then((now) => now.isEmpty, () => false))
    if (isEmpty) setCreating(true)
    else setAskingToSave(true)
  }

  /** A file was chosen or dropped, or fetched from Drive; the dialog takes over. */
  const openFile = (file: PickedFile) => {
    setError(null)
    setOpened(null)
    setToOpen(file)
  }

  const drive = useDrive({
    locale,
    storage: platform.files,
    isDesktop: platform.isDesktop,
    competitions,
    openId: activeId,
    version: index,
    busy: loading || leavingTo !== null,
    privacyHref: PRIVACY_PAGE,
    isOpenElsewhere,
    onOpenFile: (file) => {
      openingFromDrive.current = true
      openFile(file)
    },
    onDelete: deleteBackedUp,
    onListChanged: reload,
  })
  /** Whether the file in the dialog came from Drive; read when it has been opened. */
  const openingFromDrive = useRef(false)

  // The map and the editor send here for the backup: their menu item asks for it and leaves.
  // Asked once for the life of the page: the answer forgets the wish.
  const backupRequest = useRef<Promise<boolean> | null>(null)
  backupRequest.current ??= takeBackupRequest()
  const [askedToBackUp, setAskedToBackUp] = useState(false)
  useEffect(() => {
    let isCurrent = true
    void backupRequest.current!.then((asked) => {
      if (isCurrent && asked) setAskedToBackUp(true)
    })
    return () => { isCurrent = false }
  }, [])
  const backUpOpen = drive.backUp
  useEffect(() => {
    if (!askedToBackUp || !active || loading) return
    setAskedToBackUp(false)
    backUpOpen(active.id)
  }, [askedToBackUp, active, loading, backUpOpen])

  /** The dialog stays until the page shows the competition, so that nothing jumps. */
  const showOpened = async (competition: CompetitionMetadata) => {
    setCreating(false)
    const fromDrive = openingFromDrive.current
    openingFromDrive.current = false
    // Before the list is loaded again, so that the page shows it as backed up at once.
    await drive.tieOpened(competition.id)
    await reload()
    setOpened({ id: competition.id, previousId: platform.isDesktop ? undefined : active?.id, fromDrive })
    setToOpen(null)
    document.documentElement.scrollTop = 0
    focusNext(start)
  }

  /** A file from this computer: whatever was fetched from Drive before is forgotten. */
  const pickedFile = (file: PickedFile) => {
    drive.forgetPicked()
    openingFromDrive.current = false
    openFile(file)
  }

  const openFileButton = (
    <OpenFileButton
      competitionId={activeId}
      disabled={leavingTo !== null}
      onPicked={pickedFile}
      onFailed={() => setError(t('competition.openFileFailed'))}
    />
  )

  const others = competitions.filter((c) => c.id !== activeId)
  /** Still in the list, and not open again: only then it is where the message says. */
  const previous = others.find((c) => c.id === opened?.previousId)
  /** Open another competition here, on the start page. */
  const select = async (id: string) => {
    const selected = await change('select', id, () => storage.setActive(id), () => { track('competition_selected'); setCreating(false) })
    if (selected) focusNext(start)
    return selected
  }
  const olderList = platform.isDesktop ? (
    <CompetitionLibrary
      // Mounted anew like the list below, which here empties the search field.
      key={`library-${activeId}`}
      competitions={others}
      busy={loading || leavingTo !== null}
      onOpen={async (id) => {
        // The opened competition is at the top, which a long list has pushed away.
        if (await select(id)) document.documentElement.scrollTop = 0
      }}
      onSaveFile={setToSave}
      onDelete={setToDelete}
      statusOf={drive.line}
    />
  ) : (
    <OlderCompetitions
      // Mounted anew when the open competition changes: the list closes again.
      // Prefixed: the header next to it is keyed by the same id, and with two equal
      // keys React kept the header of the previous competition on the page.
      key={`older-${activeId}`}
      competitions={others}
      busy={loading || leavingTo !== null}
      defaultExpanded={!active}
      onOpen={select}
      onSaveFile={setToSave}
      onDelete={setToDelete}
      statusOf={drive.line}
    />
  )

  return (
    <>
      <LandingBar
        competition={active && { name: active.name, discipline }}
        // Not "New competition" while it is not known whether there is one.
        competitionUnknown={loadFailed || index === null}
        leavingTo={leavingTo}
        onNavigate={(step) => { if (active && step !== 'home') open(step, active.id, discipline) }}
      />

      <Container component="main" maxWidth="md" sx={{ pt: { xs: 3, sm: 5 }, pb: 6 }}>
        <Stack spacing={3} useFlexGap>
          {error && (
            <Alert ref={errorRef} severity="error" onClose={() => setError(null)} closeText={t('app.close')}>
              {error}
            </Alert>
          )}

          {recovery.index && <RecoveryNotice recovery={recovery.index} onDismiss={() => dismissRecovery('index')} />}
          {recovery.config && <ConfigNotice recovery={recovery.config} onDismiss={() => dismissRecovery('config')} />}
          {folderDropped && (
            <Alert severity="warning" onClose={() => setFolderDropped(false)} closeText={t('app.close')}>
              {t('folder.dropped')}
            </Alert>
          )}

          {active && active.id === opened?.id && (
            <Alert severity="success" onClose={() => setOpened(null)} closeText={t('app.close')} sx={{ '& .MuiAlert-message': { minWidth: 0, overflowWrap: 'anywhere' } }}>
              {t(opened.fromDrive ? 'competition.openedFromDrive' : 'competition.openedFromFile', { name: active.name })}
              {previous && ` ${t('competition.openedKeepsOld', { name: previous.name })}`}
            </Alert>
          )}

          {loadFailure ? (
            <LoadFailedAlert failure={loadFailure} loading={loading} onRetry={reload} />
          ) : index === null || (active && !shown) ? (
            <Box role="status" sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 1.5, py: 6 }}>
              <CircularProgress size={24} />
              {t('competition.loading')}
            </Box>
          ) : !active || creating ? (
            <>
              {competitions.length === 0 && (
                <Box sx={{ textAlign: 'center' }}>
                  <Typography variant="h4" component="h1">{t('app.title')}</Typography>
                  <Typography sx={{ mt: 1 }}>{t('app.intro')}</Typography>
                </Box>
              )}
              <NewCompetitionForm
                replaces={active?.name ?? null}
                onCreate={create}
                onCancel={active ? () => {
                  setCreating(false)
                  focusNext(() => document.querySelector<HTMLElement>('[data-action="new"]'))
                } : undefined}
              />
              <Box sx={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', alignItems: 'center', gap: 1.5 }}>
                <Typography>{t('competition.openFileHint')}</Typography>
                {openFileButton}
              </Box>
              {drive.card}
              {olderList}
            </>
          ) : (
            <>
              <CompetitionHeader
                key={active.id}
                competition={active}
                discipline={discipline}
                onRename={(name) => change('rename', active.id, () => storage.rename(active.id, name))}
                onDiscipline={async (next) => {
                  await change('discipline', active.id, () => storage.setDiscipline(active.id, next), () => track('discipline_changed', { discipline: next }))
                }}
                onSaveFile={() => setToSave(active)}
                onDelete={() => setToDelete(active)}
              />
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2.5} sx={{ alignItems: 'stretch' }}>
                {card('map', 1, mapFacts(t, shown!.map), <RoutePicture sketch={shown!.map?.sketch ?? null} />,
                  shown!.map && (shown!.map.hasRoute || shown!.map.hasDraft || shown!.map.placed + shown!.map.withoutPosition > 0))}
                {card('editor', 2, editorFacts(t, shown!.editor), <PhotosPicture thumbs={shown!.thumbs} />,
                  shown!.editor && shown!.editor.track + shown!.editor.turning + shown!.editor.waiting > 0)}
              </Stack>
              {drive.card}
              <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1.5 }}>
                <Button data-action="new" variant="outlined" startIcon={<AddIcon />} disabled={leavingTo !== null} onClick={startNew}>
                  {t('competition.new')}
                </Button>
                {openFileButton}
              </Box>
              {olderList}
            </>
          )}

          {!cleanupDismissed && !loadFailed && (
            <CleanupBanner
              candidates={cleanupCandidates}
              totalCount={competitions.length}
              onReview={() => setCleanupOpen(true)}
              onDismiss={() => {
                setCleanupDismissed(true)
                track('cleanup_cancelled', { at: 'banner' })
              }}
            />
          )}

          {cleanupOpen && (
            <CleanupDialog
              candidates={cleanupCandidates}
              onDelete={(candidate) => storage.cleanUpCompetition(candidate).catch((e: unknown) => {
                // The dialog only names what is left; the reason is on the page behind it.
                if (isLockBusy(e)) reportActionFailure('delete', e)
                throw e
              })}
              onDeleted={reload}
              onClose={() => {
                setCleanupOpen(false)
                // The banner with the button is gone once nothing is left to clean up.
                focusNext(() => document.querySelector<HTMLElement>('[data-action="cleanup"]') ?? start())
              }}
            />
          )}

          <FileDrop
            // Not over a dialog, and not while there is no list a competition could go into.
            disabled={loadFailed || index === null || leavingTo !== null || askingToSave || cleanupOpen || drive.isDialogOpen || Boolean(toOpen || toSave || toDelete)}
            onDropped={pickedFile}
            onTooMany={() => setError(t('competition.dropOne'))}
          />

          {askingToSave && active && (
            <StartNewDialog
              locale={locale}
              storage={platform.files}
              competition={active}
              onContinue={() => {
                setAskingToSave(false)
                setCreating(true)
                focusNext(start)
              }}
              onClose={() => setAskingToSave(false)}
            />
          )}

          {toSave && (
            <SaveProjectDialog locale={locale} storage={platform.files} competitionId={toSave.id} onClose={() => setToSave(null)} />
          )}

          {toOpen && (
            <OpenProjectDialog
              locale={locale}
              storage={platform.files}
              file={toOpen}
              onOpened={showOpened}
              onClose={() => {
                drive.forgetPicked()
                openingFromDrive.current = false
                setToOpen(null)
              }}
            />
          )}

          {drive.dialogs}

          {toDelete && (
            <DeleteDialog
              // Its entry of now: the real last change may have been read meanwhile.
              competition={competitions.find((c) => c.id === toDelete.id) ?? toDelete}
              openElsewhere={openElsewhere}
              onConfirm={async (wait) => {
                // Looked up while the row is still there; none when the open one is deleted.
                const beside = neighbourDelete(toDelete.id)
                if (await change('delete', toDelete.id, () => storage.deleteCompetition(toDelete.id, wait), () => track('competition_deleted'))) {
                  focusNext(() => (beside?.isConnected ? beside : start()))
                }
              }}
              onClose={() => setToDelete(null)}
            />
          )}
        </Stack>
      </Container>
    </>
  )
}

export default function App() {
  // The Windows app always has its storage and is not measured: no gate, no footer.
  if (platform.isDesktop) return <LandingMain />
  return (
    // The footer stays at the bottom of a short page and is there for an
    // unsupported browser too, because that visit is measured as well.
    <Box sx={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      <Box sx={{ flexGrow: 1 }}>
        <BrowserSupportGate>
          <LandingMain />
        </BrowserSupportGate>
      </Box>
      <MeasuringFooter />
    </Box>
  )
}
