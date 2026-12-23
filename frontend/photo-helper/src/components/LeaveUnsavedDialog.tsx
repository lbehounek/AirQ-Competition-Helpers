import { Button, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle } from '@mui/material';
import { ExitToApp, Undo, Warning } from '@mui/icons-material';
import { useI18n } from '../contexts/I18nContext';
import type { SaveProblem } from '../hooks/useCompetitionSystem';
import { saveProblemTitle } from '../utils/saveProblemTitle';

interface LeaveUnsavedDialogProps {
  /** What would be lost by leaving. */
  problem: SaveProblem;
  onStay: () => void;
  onLeave: () => void;
}

/**
 * Asked when the user leaves the editor and the last attempt to save failed.
 * Leaving used to discard such photos without a word (LPH-02, 2026-12-23). It
 * asks instead of refusing, because the fault may be permanent (full disk,
 * competition deleted elsewhere) and the user must still be able to get out.
 */
export function LeaveUnsavedDialog({ problem, onStay, onLeave }: LeaveUnsavedDialogProps) {
  const { t } = useI18n();
  return (
    <Dialog open onClose={onStay} aria-labelledby="leave-unsaved-title" aria-describedby="leave-unsaved-body">
      <DialogTitle id="leave-unsaved-title" sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
        <Warning color="warning" />
        {t('leaveUnsaved.title')}
      </DialogTitle>
      <DialogContent id="leave-unsaved-body">
        <DialogContentText sx={{ fontWeight: 600 }}>{saveProblemTitle(problem, t)}</DialogContentText>
        <DialogContentText sx={{ mt: 1 }}>{t('leaveUnsaved.body')}</DialogContentText>
      </DialogContent>
      <DialogActions sx={{ flexWrap: 'wrap' }}>
        <Button onClick={onLeave} color="error" startIcon={<ExitToApp />}>
          {t('leaveUnsaved.leave')}
        </Button>
        {/* Focused first, so that Enter never throws work away. */}
        <Button onClick={onStay} variant="contained" autoFocus startIcon={<Undo />}>
          {t('leaveUnsaved.stay')}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
