/** Parts all dialogs of this package are made of, so that they look and behave alike. */
import { useEffect, type ReactNode } from 'react';
import { Alert, AlertTitle, Box, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, LinearProgress, Typography } from '@mui/material';
// One by one: the icons as a whole are over ten thousand modules.
import Close from '@mui/icons-material/Close';
import { windowsBridge } from '../windows';
import type { Notice } from './describe';

export interface FrameProps {
  /** Tells tests and styles which dialog and which step of it is on screen. */
  name: string;
  title: string;
  children: ReactNode;
  /** Buttons, the main one last. */
  actions: ReactNode;
  /** Escape does the same as the cancel button; missing while there is nothing to cancel. */
  onEscape?: () => void;
}

/** On a phone held sideways every line counts. */
const LOW_SCREEN = '@media (max-height: 420px)';

/**
 * A dialog that is not closed by a click beside it: that would throw away a long wait.
 *
 * It scrolls as a whole. With the buttons fixed below a scrolling text, a low screen
 * showed the button that deletes a competition and not the sentence saying so (review of
 * 2026-12-29). Now the way to the buttons leads over everything that is written.
 */
export function Frame({ name, title, children, actions, onEscape }: FrameProps) {
  return (
    <Dialog
      open
      fullWidth
      maxWidth="sm"
      data-project-dialog={name}
      aria-labelledby="project-dialog-title"
      onClose={(_event, reason) => { if (reason === 'escapeKeyDown') onEscape?.(); }}
      // The default margins take a fifth of a phone.
      sx={{
        '& .MuiDialog-paper': {
          display: 'block',
          m: { xs: 1.5, sm: 4 },
          width: { xs: 'calc(100% - 24px)', sm: 'calc(100% - 64px)' },
          maxHeight: { xs: 'calc(100% - 24px)', sm: 'calc(100% - 64px)' },
          [LOW_SCREEN]: { my: 1, maxHeight: 'calc(100% - 16px)' },
        },
      }}
    >
      <DialogTitle id="project-dialog-title" sx={{ overflowWrap: 'anywhere', [LOW_SCREEN]: { py: 1 } }}>{title}</DialogTitle>
      <DialogContent sx={{ display: 'grid', gap: 2, alignContent: 'start', overflow: 'visible', [LOW_SCREEN]: { gap: 1, pb: 1 } }}>{children}</DialogContent>
      {/* Czech labels do not fit next to each other on a phone. */}
      <DialogActions disableSpacing sx={{ flexWrap: 'wrap', gap: 1, px: 3, pb: 2 }}>{actions}</DialogActions>
    </Dialog>
  );
}

/** Text of a dialog; long names of competitions and files break inside. */
export const Line = ({ children }: { children: ReactNode }) => <Typography sx={{ overflowWrap: 'anywhere' }}>{children}</Typography>;

/** A warning or an error with the photos it is about. */
export function NoticeBox({ notice }: { notice: Notice }) {
  return (
    <Alert severity={notice.severity} sx={{ '& .MuiAlert-message': { minWidth: 0, flex: 1, overflowWrap: 'anywhere' } }}>
      {notice.title && <AlertTitle>{notice.title}</AlertTitle>}
      {notice.lines[0]}
      {notice.photos && (
        // Focusable, or a long list could not be scrolled from the keyboard.
        <Box component="ul" tabIndex={0} sx={{ m: 0, my: 0.5, pl: 2.5, maxHeight: 168, overflowY: 'auto' }}>
          {notice.photos.map((photo, at) => <li key={at}>{photo}</li>)}
        </Box>
      )}
      {notice.lines.slice(1).map((line) => <Box key={line} sx={{ mt: 0.5 }}>{line}</Box>)}
    </Alert>
  );
}

/** What is happening and how far it is; without `fraction` nobody can tell how long. */
export function Progress({ text, fraction }: { text: string; fraction?: number }) {
  return (
    <Box>
      {/* The numbers change many times a second, a screen reader would never stop. */}
      <Typography role="status" aria-live="off" data-progress sx={{ mb: 1 }}>{text}</Typography>
      <LinearProgress aria-label={text} {...(fraction === undefined ? {} : { variant: 'determinate' as const, value: Math.round(fraction * 100) })} />
    </Box>
  );
}

/**
 * Give a button the focus when it appears, without scrolling to it as `autoFocus` does:
 * the user starts to read at the top. Pass it as `ref`; it is one function on purpose, a
 * new one at every render would take the focus back each time.
 */
export const focusInPlace = (button: HTMLButtonElement | null): void => button?.focus({ preventScroll: true });

/** The cancel or close button; `busy` while the cancelling itself takes a moment. */
export function CancelButton({ label, onClick, busy = false, disabled = false, autoFocus = false }: { label: string; onClick: () => void; busy?: boolean; disabled?: boolean; autoFocus?: boolean }) {
  return (
    <Button
      data-action="cancel"
      ref={autoFocus ? focusInPlace : undefined}
      startIcon={busy ? <CircularProgress size={18} color="inherit" /> : <Close />}
      disabled={busy || disabled}
      onClick={onClick}
    >
      {label}
    </Button>
  );
}

/**
 * Ask before the page is left while a file is being written or read. Not in the Windows
 * app: Electron shows no question, it just would not close the window.
 */
export function useLeaveGuard(active: boolean): void {
  useEffect(() => {
    if (!active || windowsBridge()) return undefined;
    const ask = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [active]);
}
