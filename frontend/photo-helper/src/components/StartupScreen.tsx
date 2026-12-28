import { Alert, AlertTitle, Box, Button, CircularProgress, Container, Typography } from '@mui/material';
import { Home, Refresh } from '@mui/icons-material';
import { ShellBar, type ShellLocale } from '@airq/shared-shell';
import { useI18n } from '../contexts/I18nContext';
import type { StartupFailure } from '../hooks/useCompetitionSystem';
import type { Discipline } from '../utils/parseDiscipline';

/** Locale keys per failure. A Record, so a new reason cannot ship without texts. */
const FAILURE_TEXT: Record<StartupFailure, { title: string; body: string }> = {
  'not-found': { title: 'startup.notFound.title', body: 'startup.notFound.body' },
  unreadable: { title: 'startup.unreadable.title', body: 'startup.unreadable.body' },
  unsupported: { title: 'startup.unsupported.title', body: 'startup.unsupported.body' },
  storage: { title: 'startup.storage.title', body: 'startup.storage.body' },
};

interface StartupScreenProps {
  /** Null while start-up is still running. */
  failure: StartupFailure | null;
  discipline: Discipline;
  onLocaleChange: (locale: ShellLocale) => void;
  onRetry: () => void;
  onGoToStart: () => void;
  onGoToPlacement: () => void;
}

/** Whether the address names a competition; its name is not known here yet. */
const addressNamesCompetition = (): boolean =>
  Boolean(new URLSearchParams(window.location.search).get('competitionId'));

/**
 * Shown instead of the editor while no competition is open: a spinner while it
 * loads, or the reason it could not be opened.
 *
 * WHY: every outcome used to end on one endless, English-only "Creating New
 * Session..." box with nothing to click (LPH-N02, UX-12; 2026-12-23). The way
 * back is offered while loading too, because storage can hang without failing.
 */
export function StartupScreen({
  failure, discipline, onLocaleChange, onRetry, onGoToStart, onGoToPlacement,
}: StartupScreenProps) {
  const { t, locale } = useI18n();
  return (
    <Box sx={{ minHeight: '100vh', bgcolor: 'background.default', pb: 4 }}>
      <ShellBar
        current="editor"
        // Without a competition the bar says "New competition", which would be
        // untrue for one that exists and is only being opened.
        competition={addressNamesCompetition() ? { name: t('startup.competition'), discipline } : null}
        // The map would create a folder for an id that does not exist, so from
        // "not found" every way leads to the list of competitions.
        onNavigate={(step) => (step === 'map' && failure !== 'not-found' ? onGoToPlacement() : onGoToStart())}
        locale={locale}
        onLocaleChange={onLocaleChange}
      />
      <Container maxWidth="sm" sx={{ pt: 8, display: 'flex', flexDirection: 'column', gap: 3 }}>
        {failure ? (
          <Alert severity="error">
            <AlertTitle>{t(FAILURE_TEXT[failure].title)}</AlertTitle>
            {t(FAILURE_TEXT[failure].body)}
          </Alert>
        ) : (
          <Box role="status" sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2 }}>
            <CircularProgress />
            <Typography variant="h6">{t('startup.loading')}</Typography>
          </Box>
        )}
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 2, justifyContent: 'center' }}>
          {failure && (
            <Button variant="contained" startIcon={<Refresh />} onClick={onRetry}>
              {t('common.retry')}
            </Button>
          )}
          <Button variant={failure ? 'outlined' : 'text'} startIcon={<Home />} onClick={onGoToStart}>
            {t('app.backToMenu')}
          </Button>
        </Box>
      </Container>
    </Box>
  );
}
