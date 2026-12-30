import { useEffect, useState } from 'react';
import { Box, CircularProgress, Typography } from '@mui/material';
import AppApi from './AppApi';
import { useI18n } from './contexts/I18nContext';
import { AspectRatioProvider } from './contexts/AspectRatioContext';
import { LabelingProvider } from './contexts/LabelingContext';
import { LayoutModeProvider } from './contexts/LayoutModeContext';
import { setBootDiscipline } from './utils/parseDiscipline';
import { resolveBootDiscipline } from './utils/resolveBootDiscipline';

/**
 * How long the start may wait for the stored discipline.
 *
 * Reading it has no timeout of its own. If the storage wedges, or the Windows app
 * never answers, the editor would never appear: an empty page with no error, which
 * is worse than the wrong default. The address decides then, and without it rally.
 */
const BOOT_DISCIPLINE_TIMEOUT_MS = 1500;

/** Find out the discipline and publish it. Never rejects. */
async function settleDiscipline(): Promise<void> {
  try {
    setBootDiscipline(await Promise.race([
      resolveBootDiscipline(window.location.search),
      new Promise<null>((r) => setTimeout(() => r(null), BOOT_DISCIPLINE_TIMEOUT_MS)),
    ]));
  } catch {
    setBootDiscipline(null);
  }
}

/** Shown while the discipline is read, up to the limit above; an empty page looks broken. */
function Reading() {
  const { t } = useI18n();
  return (
    <Box role="status" sx={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 2 }}>
      <CircularProgress />
      <Typography variant="h6">{t('startup.loading')}</Typography>
    </Box>
  );
}

/**
 * The editor with everything it needs around it, once the discipline is known.
 *
 * The discipline (rally vs precision) must be settled BEFORE the first render of
 * the providers: `LabelingProvider` picks the label set in a `useState`
 * initializer, and `useCompetitionSystem`'s legacy-title migration both reads AND
 * persists based on it. Resolving it later would relabel a live grid and could
 * write rally track-set titles into a precision competition.
 *
 * On the web the list of competitions is read, one small file. In the Windows app the
 * address has `?discipline=` from the same list, and no file is read.
 *
 * Mounted only when this tab has the competition (OneTab): the discipline may have
 * been changed in the other tab until then (2026-12-29).
 */
export function Boot() {
  const [ready, setReady] = useState(false);
  useEffect(() => { void settleDiscipline().then(() => setReady(true)); }, []);
  if (!ready) return <Reading />;
  return (
    <AspectRatioProvider>
      <LabelingProvider>
        <LayoutModeProvider>
          <AppApi />
        </LayoutModeProvider>
      </LabelingProvider>
    </AspectRatioProvider>
  );
}
