import { Box, Button, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle } from '@mui/material';
import { PictureAsPdf, Undo, Warning } from '@mui/icons-material';
import { useI18n } from '../contexts/I18nContext';

interface WaitingTurningDialogProps {
  /** How many turning-point photos from the map wait in Candidates. */
  waiting: number;
  /** How many still lie on a track sheet, see `findWaitingTurningPhotos`. */
  onTrackSheets: number;
  /** How many were taken off a track sheet and could not be brought here by the sync. */
  removed: number;
  /** File names of those whose picture could not be read, so they are nowhere in the editor. */
  unreadable: readonly string[];
  /** Photos on the sheet that the map no longer marks as turning points, e.g. `TP2: a.jpg`. */
  unmarked: readonly string[];
  onBack: () => void;
  onExport: () => void;
}

/**
 * Asked before a turning-point PDF that would miss photos the map marked as
 * turning points: its last photo is printed as FP, whichever it is (LPH-25,
 * 2026-12-29). It asks instead of refusing, because the organiser may have left
 * the photo out on purpose. Also asked about the opposite, photos that are printed as
 * turning points although the map no longer marks them so (2026-12-29).
 */
export function WaitingTurningDialog({ waiting, onTrackSheets, removed, unreadable, unmarked, onBack, onExport }: WaitingTurningDialogProps) {
  const { t } = useI18n();
  const someMissing = waiting > 0 || onTrackSheets > 0 || removed > 0 || unreadable.length > 0;
  return (
    <Dialog open onClose={onBack} aria-labelledby="waiting-turning-title" aria-describedby="waiting-turning-body">
      <DialogTitle id="waiting-turning-title" sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
        <Warning color="warning" />
        {t(someMissing ? 'turningWaiting.title' : 'turningWaiting.titleUnmarked')}
      </DialogTitle>
      <DialogContent>
        <DialogContentText id="waiting-turning-body" component="div">
          {waiting > 0 && <p>{t('turningWaiting.inCandidates', { count: waiting })}</p>}
          {onTrackSheets > 0 && <p>{t('turningWaiting.onTrackSheets', { count: onTrackSheets })}</p>}
          {removed > 0 && <p>{t('turningWaiting.removed', { count: removed })}</p>}
          {unreadable.length > 0 && (
            <>
              <p>{t('turningWaiting.unreadable')}</p>
              <Box component="ul" sx={{ pl: 2.5, listStyle: 'disc', overflowWrap: 'anywhere' }}>
                {unreadable.map((file, i) => <li key={i}>{file}</li>)}
              </Box>
            </>
          )}
          {someMissing && <p>{t('turningWaiting.consequence')}</p>}
          {unmarked.length > 0 && (
            <>
              <p>{t('turningWaiting.unmarked')}</p>
              <Box component="ul" sx={{ pl: 2.5, listStyle: 'disc', overflowWrap: 'anywhere' }}>
                {unmarked.map(photo => <li key={photo}>{photo}</li>)}
              </Box>
              <p>{t('turningWaiting.unmarkedHint')}</p>
            </>
          )}
        </DialogContentText>
      </DialogContent>
      <DialogActions sx={{ flexWrap: 'wrap' }}>
        <Button onClick={onExport} startIcon={<PictureAsPdf />}>
          {t('turningWaiting.exportAnyway')}
        </Button>
        {/* Focused first, so that Enter never prints a wrong sheet. */}
        <Button onClick={onBack} variant="contained" autoFocus startIcon={<Undo />}>
          {t('turningWaiting.back')}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
