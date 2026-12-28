import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Alert, Box, Button, CircularProgress, Container, Stack, Typography } from '@mui/material'
import AddIcon from '@mui/icons-material/Add'
import RefreshIcon from '@mui/icons-material/Refresh'
import type {
  CleanupCandidate,
  CompetitionMetadata,
  CompetitionsIndex,
  Discipline,
  IndexRecovery,
} from '@airq/competitions'
import { shellText, type ShellStep } from '@airq/shared-shell'
import { countBucket, track, type UsageEvents } from '@airq/shared-usage'
import { useI18n } from './contexts/I18nContext'
import { landingStorage, type CompetitionProgress } from './services/landingStorage'
import { nextStep, type EditorProgress, type MapProgress } from './services/progress'
import { alertWithButtonsSx } from './components/alertStyles'
import { BrowserSupportGate } from './components/BrowserSupportGate'
import { CleanupBanner } from './components/CleanupBanner'
import { CleanupDialog } from './components/CleanupDialog'
import { CompetitionHeader } from './components/CompetitionHeader'
import { DeleteDialog } from './components/DeleteDialog'
import { LandingBar } from './components/LandingBar'
import { MeasuringFooter } from './components/MeasuringFooter'
import { NewCompetitionForm } from './components/NewCompetitionForm'
import { OlderCompetitions } from './components/OlderCompetitions'
import { RecoveryNotice } from './components/RecoveryNotice'
import { StepCard, type Fact } from './components/StepCard'
import { PhotosPicture, RoutePicture } from './components/StepPictures'

type AppStep = Exclude<ShellStep, 'home'>
/** Renaming is not among the reported actions: the relay takes only a fixed list. */
type CompetitionAction = UsageEvents['competition_action_failed']['action'] | 'rename'
type Translate = ReturnType<typeof useI18n>['t']

/** Where each step lives and what it is called in the usage reports. */
const APPS = {
  map: { path: 'map-corridors', event: 'map_corridors' },
  editor: { path: 'photo-helper', event: 'photo_helper' },
} as const satisfies Record<AppStep, { path: string; event: UsageEvents['app_opened']['app'] }>

/** Address of an app with the competition it should open. */
function buildSubAppUrl(step: AppStep, competitionId: string, discipline: Discipline): string {
  const params = new URLSearchParams({ competitionId, discipline })
  return `/${APPS[step].path}/?${params.toString()}`
}

/** A line per count that is not zero. */
const counted = (t: Translate, kind: Fact['kind'], key: string, count: number): Fact[] =>
  count > 0 ? [{ kind, text: t(`progress.${key}`, { count }) }] : []

/** What is done on the map and what is left. */
function mapFacts(t: Translate, map: MapProgress | null): Fact[] {
  if (!map) return [{ kind: 'info', text: t('progress.unknown') }]
  return [
    map.hasRoute ? { kind: 'done', text: t('progress.route') } : { kind: 'info', text: t('progress.noRoute') },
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

function LandingMain() {
  const { t, locale } = useI18n()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  // Separate from `error`: a failed LOAD replaces the competition (an empty form
  // would read as "you have no competitions") and offers a retry.
  const [loadFailed, setLoadFailed] = useState(false)
  const [recovery, setRecovery] = useState<IndexRecovery | null>(null)
  const [index, setIndex] = useState<CompetitionsIndex | null>(null)
  /** Tied to its competition, so that it is never shown under another one. */
  const [progress, setProgress] = useState<{ id: string; data: CompetitionProgress } | null>(null)
  const [creating, setCreating] = useState(false)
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

  const reload = useCallback(async () => {
    const run = ++latestLoad.current
    const outdated = () => run !== latestLoad.current
    setLoading(true)
    try {
      const next = await landingStorage.getIndex()
      if (outdated()) return
      setIndex(next)
      setLoadFailed(false)
      const openId = next.activeCompetitionId
      if (openId) {
        const data = await landingStorage.getProgress(openId)
        if (outdated()) return
        setProgress({ id: openId, data })
      }
      // After the open competition is on screen: it needs a look into every folder.
      const dated = await landingStorage.withRealDates(next)
      if (outdated()) return
      setIndex(dated)
      const candidates = await landingStorage.getCleanupCandidates(dated)
      if (outdated()) return
      setCleanupCandidates(candidates)
      if (candidates.length > 0 && !cleanupReported.current) {
        cleanupReported.current = true
        track('cleanup_offered', { count: countBucket(candidates.length) })
      }
      // Only ever set, never cleared here: the notice stays until dismissed, not
      // until the next reload that happens to find a healthy index.
      const repaired = landingStorage.takeRecovery()
      if (repaired) {
        setRecovery(repaired)
        track('recovery_shown', { cause: repaired.cause, count: countBucket(repaired.competitionCount) })
      }
    } catch (e) {
      if (outdated()) return
      console.error('Failed to load competitions:', e)
      setLoadFailed(true)
      track('list_load_failed')
    } finally {
      if (!outdated()) setLoading(false)
    }
  }, [])

  useEffect(() => {
    reload()
  }, [reload])

  // The browser's Back button may bring this page back exactly as it was left:
  // with the spinner of the opened step and with the counts from before.
  useEffect(() => {
    const onShow = (e: PageTransitionEvent) => {
      if (!e.persisted) return
      setLeavingTo(null)
      setCreating(false)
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

  /** Leave for a step. The button shows it until the browser has the next page. */
  const open = (step: AppStep, id: string, kind: Discipline) => {
    setLeavingTo(step)
    track('app_opened', { app: APPS[step].event, discipline: kind })
    window.location.href = buildSubAppUrl(step, id, kind)
  }

  // The message is at the top, the button may have been in the list at the bottom.
  const errorRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView?.({ block: 'center' })
  }, [error])

  /** Show why a change was not stored, in the user's language. */
  const reportActionFailure = (action: CompetitionAction, e: unknown) => {
    // A delete has a fixed, translated text: the reasons thrown there (files
    // left behind, competition in use) are internal English messages.
    setError(
      action === 'delete'
        ? t('competition.deleteFailed')
        : t('competition.actionFailed', { error: e instanceof Error ? e.message : String(e) }),
    )
    if (action !== 'rename') track('competition_action_failed', { action })
  }

  /** Whether another tab deleted it. Not being able to tell counts as no. */
  const isGone = async (id: string): Promise<boolean> => {
    try {
      return !(await landingStorage.getIndex()).competitions.some((c) => c.id === id)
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

  const create = async (name: string, kind: Discipline) => {
    setError(null)
    try {
      const created = await landingStorage.createCompetition(name, kind)
      track('competition_created', { total: countBucket(competitions.length + 1) })
      open('map', created.id, kind)
      return true
    } catch (e) {
      console.error('Failed to create:', e)
      reportActionFailure('create', e)
      return false
    }
  }

  /** A step card; both are built the same way. */
  const card = (step: AppStep, position: number, facts: Fact[], picture: ReactNode, started: boolean) => {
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
        action={t(!isNext ? 'progress.open' : started ? 'progress.continue' : 'progress.begin')}
        opening={leavingTo === step}
        disabled={leavingTo !== null}
        onOpen={() => open(step, active.id, discipline)}
      />
    )
  }

  const olderList = (
    <OlderCompetitions
      // Mounted anew when the open competition changes: the list closes again.
      // Prefixed: the header next to it is keyed by the same id, and with two equal
      // keys React kept the header of the previous competition on the page.
      key={`older-${activeId}`}
      competitions={competitions.filter((c) => c.id !== activeId)}
      busy={loading || leavingTo !== null}
      defaultExpanded={!active}
      onOpen={(id) => change('select', id, () => landingStorage.setActive(id), () => { track('competition_selected'); setCreating(false) })}
      onDelete={setToDelete}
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
            <Alert ref={errorRef} severity="error" onClose={() => setError(null)}>
              {error}
            </Alert>
          )}

          {recovery && <RecoveryNotice recovery={recovery} onDismiss={() => setRecovery(null)} />}

          {loadFailed ? (
            <Alert
              severity="error"
              sx={alertWithButtonsSx}
              action={
                <Button
                  color="error"
                  variant="contained"
                  size="small"
                  disabled={loading}
                  startIcon={
                    loading ? <CircularProgress size={16} color="inherit" /> : <RefreshIcon />
                  }
                  onClick={reload}
                  sx={{ whiteSpace: 'nowrap' }}
                >
                  {t(loading ? 'competition.retrying' : 'competition.retry')}
                </Button>
              }
            >
              {t('competition.loadFailed')}
            </Alert>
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
                onCancel={active ? () => setCreating(false) : undefined}
              />
              {olderList}
            </>
          ) : (
            <>
              <CompetitionHeader
                key={active.id}
                competition={active}
                discipline={discipline}
                onRename={(name) => change('rename', active.id, () => landingStorage.rename(active.id, name))}
                onDiscipline={async (next) => {
                  await change('discipline', active.id, () => landingStorage.setDiscipline(active.id, next), () => track('discipline_changed', { discipline: next }))
                }}
                onDelete={() => setToDelete(active)}
              />
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2.5} sx={{ alignItems: 'stretch' }}>
                {card('map', 1, mapFacts(t, shown!.map), <RoutePicture sketch={shown!.map?.sketch ?? null} />,
                  Boolean(shown!.map && (shown!.map.hasRoute || shown!.map.placed + shown!.map.withoutPosition > 0)))}
                {card('editor', 2, editorFacts(t, shown!.editor), <PhotosPicture thumbs={shown!.thumbs} />,
                  Boolean(shown!.editor && shown!.editor.track + shown!.editor.turning + shown!.editor.waiting > 0))}
              </Stack>
              <Box>
                <Button variant="outlined" startIcon={<AddIcon />} disabled={leavingTo !== null} onClick={() => setCreating(true)}>
                  {t('competition.new')}
                </Button>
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
              onDelete={(candidate) => landingStorage.cleanUpCompetition(candidate)}
              onDeleted={reload}
              onClose={() => setCleanupOpen(false)}
            />
          )}

          {toDelete && (
            <DeleteDialog
              name={toDelete.name}
              onConfirm={async () => {
                await change('delete', toDelete.id, () => landingStorage.deleteCompetition(toDelete.id), () => track('competition_deleted'))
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
