import { useSyncExternalStore, type ReactNode } from 'react';
import { Alert, Box, Button, CircularProgress, Container, Dialog, Fade, Paper, Typography } from '@mui/material';
import DeleteOutlined from '@mui/icons-material/DeleteOutlined';
import Home from '@mui/icons-material/Home';
import Refresh from '@mui/icons-material/Refresh';
import Login from '@mui/icons-material/Login';
import TabIcon from '@mui/icons-material/Tab';
import { shellText, type ShellLocale, type ShellTextKey } from './texts';

/**
 * The part of `CompetitionTab` in `@airq/shared-storage` the screens need. Written
 * out here because this package only draws; TypeScript checks at each use that the
 * two agree.
 */
export interface TabGateSource {
  getState: () =>
    | { phase: 'opening' | 'open' }
    | { phase: 'handing-over'; deleting?: boolean }
    | { phase: 'elsewhere'; asking: 'waiting' | 'saving' | 'slow' | 'silent' | null; refused: boolean }
    | { phase: 'moved'; reason: 'take-over' | 'delete'; saved: boolean; fileLost?: boolean };
  subscribe: (onChange: () => void) => () => void;
  takeOver: () => Promise<void>;
  takeOverByForce: () => Promise<void>;
  reopenHere: () => void;
}

interface TabGateProps {
  tab: TabGateSource;
  locale: ShellLocale;
  /** Leave for the start page. Nothing is open here, so nothing has to be saved. */
  onGoHome: () => void;
  /** The app. It is mounted only while this tab has the competition. */
  children: ReactNode;
}

/** What the other tab is doing while the user waits for it. */
const PROGRESS = {
  waiting: 'tabAsking', saving: 'tabSaving', slow: 'tabSlow', silent: 'tabSilent',
} as const satisfies Record<string, ShellTextKey>;

/**
 * Shows the app only in the one tab that has the competition open, and explains
 * the situation in every other one (STO-09, 2026-12-29).
 */
export function TabGate({ tab, locale, onGoHome, children }: TabGateProps) {
  const state = useSyncExternalStore(tab.subscribe, tab.getState);
  const t = (key: ShellTextKey) => shellText(locale, key);
  const home = (variant: 'text' | 'contained') => (
    <Button variant={variant} startIcon={<Home />} onClick={onGoHome}>{t('tabHome')}</Button>
  );

  if (state.phase === 'opening') {
    // Late on purpose: normally this takes a few milliseconds and must not flash.
    return (
      <Fade in style={{ transitionDelay: '400ms' }}>
        <Box role="status" sx={{ minHeight: '100dvh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 2 }}>
          <CircularProgress />
          <Typography>{t('tabOpening')}</Typography>
        </Box>
      </Fade>
    );
  }

  if (state.phase === 'elsewhere') {
    const { asking, refused } = state;
    const mayForce = asking === 'silent' || asking === 'slow';
    return (
      <Message id="elsewhere" icon={<TabIcon color="primary" sx={{ fontSize: 56 }} />} title={t('tabElsewhereTitle')} body={t('tabElsewhereBody')}>
        {refused && <Alert severity="warning" sx={{ textAlign: 'left' }}>{t('tabRefused')}</Alert>}
        {asking && (
          <Alert
            role="status"
            severity={mayForce ? 'warning' : 'info'}
            icon={mayForce ? undefined : <CircularProgress size={20} />}
            sx={{ textAlign: 'left' }}
          >
            {t(PROGRESS[asking])}
          </Alert>
        )}
        <Actions>
          {mayForce ? (
            <Button variant="contained" color="warning" startIcon={<Login />} onClick={() => void tab.takeOverByForce()}>
              {t('tabForce')}
            </Button>
          ) : (
            <Button variant="contained" startIcon={<Login />} disabled={asking !== null} onClick={() => void tab.takeOver()}>
              {t('tabContinueHere')}
            </Button>
          )}
          {home('text')}
        </Actions>
        {!asking && <Typography variant="body2" color="text.secondary">{t('tabElsewhereHint')}</Typography>}
      </Message>
    );
  }

  if (state.phase === 'moved') {
    // After a deletion there is nothing left to save again (2026-12-30).
    const lostFile = state.fileLost && (
      <Alert severity="warning" sx={{ textAlign: 'left' }}>{t(state.reason === 'delete' ? 'tabFileLostDeleted' : 'tabFileLost')}</Alert>
    );
    if (state.reason === 'delete') {
      return (
        <Message id="deleted" icon={<DeleteOutlined color="action" sx={{ fontSize: 56 }} />} title={t('tabDeletedTitle')} body={t('tabDeletedBody')}>
          {lostFile}
          <Actions>{home('contained')}</Actions>
        </Message>
      );
    }
    return (
      <Message id="moved" icon={<TabIcon color="primary" sx={{ fontSize: 56 }} />} title={t('tabMovedTitle')} body={t(state.saved ? 'tabMovedBody' : 'tabMovedUnsaved')}>
        {lostFile}
        <Actions>
          <Button variant="contained" startIcon={<Refresh />} onClick={tab.reopenHere}>{t('tabReopen')}</Button>
          {home('text')}
        </Actions>
      </Message>
    );
  }

  return (
    <>
      {children}
      {/* Over everything, dialogs of the app included, and it takes the focus: an
          edit made now would come after the last save. */}
      <Dialog open={state.phase === 'handing-over'} aria-labelledby="handing-over" sx={{ zIndex: 'tooltip' }} data-print-hide="true">
        <Box role="status" sx={{ p: 3, display: 'flex', alignItems: 'center', gap: 2 }}>
          <CircularProgress size={28} sx={{ flexShrink: 0 }} />
          <Typography id="handing-over">{t(state.phase === 'handing-over' && state.deleting ? 'tabDeletionWaits' : 'tabHandingOver')}</Typography>
        </Box>
      </Dialog>
    </>
  );
}

/** Buttons of one screen; under each other where they do not fit side by side. */
const Actions = ({ children }: { children: ReactNode }) => (
  <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1.5, justifyContent: 'center' }}>{children}</Box>
);

interface MessageProps {
  /** Which screen it is, for tests. */
  id: string;
  icon: ReactNode;
  title: string;
  body: string;
  children: ReactNode;
}

/** One full-screen explanation. Scrolls when the phone is held sideways. */
function Message({ id, icon, title, body, children }: MessageProps) {
  return (
    <Box component="main" data-tab-gate={id} sx={{ minHeight: '100dvh', display: 'flex', alignItems: 'center', bgcolor: 'background.default', py: 2 }}>
      <Container maxWidth="sm">
        <Paper variant="outlined" sx={{ p: { xs: 2.5, sm: 4 }, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2, textAlign: 'center' }}>
          {icon}
          <Typography component="h1" variant="h5">{title}</Typography>
          <Typography>{body}</Typography>
          {children}
        </Paper>
      </Container>
    </Box>
  );
}
