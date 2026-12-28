import { useCallback, useEffect, useRef, useState } from 'react'
import { Alert, Box, Button, CircularProgress, Container, Stack, Typography } from '@mui/material'
import MapIcon from '@mui/icons-material/Map'
import PhotoCameraBackIcon from '@mui/icons-material/PhotoCameraBack'
import RefreshIcon from '@mui/icons-material/Refresh'
import type {
  CleanupCandidate,
  CompetitionMetadata,
  CompetitionsIndex,
  Discipline,
  IndexRecovery,
} from '@airq/competitions'
import { countBucket, track, type UsageEvents } from '@airq/shared-usage'
import { useI18n } from './contexts/I18nContext'
import { landingStorage } from './services/landingStorage'
import { alertWithButtonsSx } from './components/alertStyles'
import { AppCard } from './components/AppCard'
import { BrowserSupportGate } from './components/BrowserSupportGate'
import { CleanupBanner } from './components/CleanupBanner'
import { CleanupDialog } from './components/CleanupDialog'
import { CompetitionBar } from './components/CompetitionBar'
import { LanguageSwitcher } from './components/LanguageSwitcher'
import { MeasuringFooter } from './components/MeasuringFooter'
import { RecoveryNotice } from './components/RecoveryNotice'

type SubAppKey = 'photo-helper' | 'map-corridors'
type CompetitionAction = UsageEvents['competition_action_failed']['action']

function buildSubAppUrl(app: SubAppKey, competitionId: string, discipline: Discipline): string {
  const params = new URLSearchParams({ competitionId, discipline })
  return `/${app}/?${params.toString()}`
}

function LandingMain() {
  const { t } = useI18n()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  // Separate from `error`: a failed LOAD replaces the competition bar (an empty
  // bar would read as "you have no competitions") and offers a retry.
  const [loadFailed, setLoadFailed] = useState(false)
  const [recovery, setRecovery] = useState<IndexRecovery | null>(null)
  const [index, setIndex] = useState<CompetitionsIndex | null>(null)
  const [cleanupCandidates, setCleanupCandidates] = useState<CleanupCandidate[]>([])
  const [cleanupDismissed, setCleanupDismissed] = useState(false)
  const [cleanupOpen, setCleanupOpen] = useState(false)
  // The list is reloaded after every change; the offer counts once per visit.
  const cleanupReported = useRef(false)

  const reload = useCallback(async () => {
    setLoading(true)
    try {
      const next = await landingStorage.getIndex()
      setIndex(next)
      setLoadFailed(false)
      const candidates = await landingStorage.getCleanupCandidates(next)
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
      console.error('Failed to load competitions:', e)
      setLoadFailed(true)
      track('list_load_failed')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    reload()
  }, [reload])

  const competitions: CompetitionMetadata[] = index?.competitions ?? []
  // Nothing can be opened while the list is unavailable, even if an earlier load
  // succeeded: the sub-apps would hit the same failing storage.
  const activeId = loadFailed ? null : (index?.activeCompetitionId ?? null)
  const activeComp = competitions.find((c) => c.id === activeId) ?? null
  const discipline: Discipline = (activeComp?.discipline as Discipline | undefined) ?? 'rally'

  /** Show why a change was not stored, in the user's language. */
  const reportActionFailure = useCallback(
    (action: CompetitionAction, e: unknown) => {
      // A delete has a fixed, translated text: the reasons thrown there (files
      // left behind, competition in use) are internal English messages.
      setError(
        action === 'delete'
          ? t('competition.deleteFailed')
          : t('competition.actionFailed', { error: e instanceof Error ? e.message : String(e) }),
      )
      track('competition_action_failed', { action })
    },
    [t],
  )

  const handleSelect = useCallback(
    async (id: string) => {
      try {
        await landingStorage.setActive(id)
        track('competition_selected')
        await reload()
      } catch (e) {
        console.error('Failed to set active:', e)
        reportActionFailure('select', e)
      }
    },
    [reload, reportActionFailure],
  )

  const handleCreate = useCallback(
    async (name: string) => {
      try {
        await landingStorage.createCompetition(name)
        track('competition_created', { total: countBucket(competitions.length + 1) })
        await reload()
      } catch (e) {
        console.error('Failed to create:', e)
        reportActionFailure('create', e)
      }
    },
    [competitions.length, reload, reportActionFailure],
  )

  const handleDelete = useCallback(
    async (id: string) => {
      try {
        await landingStorage.deleteCompetition(id)
        track('competition_deleted')
        await reload()
      } catch (e) {
        console.error('Failed to delete:', e)
        reportActionFailure('delete', e)
      }
    },
    [reload, reportActionFailure],
  )

  const handleDiscipline = useCallback(
    async (id: string, next: Discipline) => {
      try {
        await landingStorage.setDiscipline(id, next)
        track('discipline_changed', { discipline: next })
        await reload()
      } catch (e) {
        console.error('Failed to set discipline:', e)
        reportActionFailure('discipline', e)
      }
    },
    [reload, reportActionFailure],
  )

  const navigate = useCallback(
    (app: SubAppKey) => {
      if (!activeId) return
      track('app_opened', { app: app === 'photo-helper' ? 'photo_helper' : 'map_corridors', discipline })
      window.location.href = buildSubAppUrl(app, activeId, discipline)
    },
    [activeId, discipline],
  )

  return (
    <Box sx={{ position: 'relative' }}>
      <LanguageSwitcher />

      <Box component="header" sx={{ pt: 6, pb: 1, textAlign: 'center', px: 2 }}>
        <Typography variant="h4" sx={{ fontWeight: 700, fontSize: '1.75rem' }}>
          {t('app.title')}
        </Typography>
        <Typography sx={{ color: '#4A5568', mt: 1 }}>{t('app.subtitle')}</Typography>
      </Box>

      <Container maxWidth="md" sx={{ pt: 3, pb: 6 }}>
        <Stack spacing={2}>
          {error && (
            <Alert severity="error" onClose={() => setError(null)}>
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
          ) : (
            <CompetitionBar
              competitions={competitions}
              activeId={activeId}
              loading={index === null}
              onSelect={handleSelect}
              onCreate={handleCreate}
              onDelete={handleDelete}
              onChangeDiscipline={handleDiscipline}
            />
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

          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ mt: 2 }}>
            <Box sx={{ flex: 1 }}>
              <AppCard
                title={t('corridors.title')}
                description={t('corridors.desc')}
                icon={<MapIcon fontSize="large" />}
                disabled={!activeId}
                onClick={() => navigate('map-corridors')}
              />
            </Box>
            <Box sx={{ flex: 1 }}>
              <AppCard
                title={t('helper.title')}
                description={t('helper.desc')}
                icon={<PhotoCameraBackIcon fontSize="large" />}
                disabled={!activeId}
                onClick={() => navigate('photo-helper')}
              />
            </Box>
          </Stack>

          {!activeId && !loading && !loadFailed && (
            <Typography
              variant="body2"
              sx={{ textAlign: 'center', color: '#718096', mt: 2 }}
            >
              {t('competition.selectFirst')}
            </Typography>
          )}
        </Stack>
      </Container>
    </Box>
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
