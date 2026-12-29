import { Button, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle } from '@mui/material';
import { PictureAsPdf, Undo, Warning } from '@mui/icons-material';
import { useI18n } from '../contexts/I18nContext';

interface WaitingTurningDialogProps {
  /** How many turning-point photos from the map wait in Candidates. */
  waiting: number;
  /** How many still lie on a track sheet, see `findWaitingTurningPhotos`. */
  onTrackSheets: number;
  onBack: () => void;
  onExport: () => void;
}

/**
 * Asked before a turning-point PDF that would miss photos the map marked as
 * turning points: its last photo is printed as FP, whichever it is (LPH-25,
 * 2026-12-29). It asks instead of refusing, because the organiser may have left
 * the photo out on purpose.
 */
export function WaitingTurningDialog({ waiting, onTrackSheets, onBack, onExport }: WaitingTurningDialogProps) {
  const { t } = useI18n();
  return (
    <Dialog open onClose={onBack} aria-labelledby="waiting-turning-title" aria-describedby="waiting-turning-body">
      <DialogTitle id="waiting-turning-title" sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
        <Warning color="warning" />
        {t('turningWaiting.title')}
      </DialogTitle>
      <DialogContent>
        <DialogContentText id="waiting-turning-body" component="div">
          {waiting > 0 && <p>{t('turningWaiting.inCandidates', { count: waiting })}</p>}
          {onTrackSheets > 0 && <p>{t('turningWaiting.onTrackSheets', { count: onTrackSheets })}</p>}
          <p>{t('turningWaiting.consequence')}</p>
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
