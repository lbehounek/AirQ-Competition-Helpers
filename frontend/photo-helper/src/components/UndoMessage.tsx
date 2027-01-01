import { Alert, Button, Snackbar } from '@mui/material';
import { Redo, Undo, Visibility } from '@mui/icons-material';
import { useI18n } from '../contexts/I18nContext';
import { usePlural } from '../hooks/usePlural';
import type { UndoNews } from '../hooks/useUndoControl';
import type { ApiPhotoSession } from '../types/api';
import type { PlacedAll } from '../utils/placeFromTray';
import { unlessClickedAway } from '../utils/closeMessage';

/** Long enough to read it and reach the button. */
const SHOWN_MS = 8000;
const TAKEN_BACK_MS = 4000;

interface UndoMessageProps {
  news: UndoNews | null;
  /** The button takes back only the step it names, never a newer one. */
  onUndo: (stepId: number) => void;
  onRedo: (stepId: number) => void;
  onClose: () => void;
  /** What the last "Place on sheets" could not do as expected. */
  placedAll: Omit<PlacedAll, 'session'> | null;
  /** Kind of the sheets on screen. A photo sent to the other kind can be shown there. */
  mode: ApiPhotoSession['mode'];
  onShowSheets: (mode: ApiPhotoSession['mode']) => void;
}

/** Says what has just been done and offers to take it back: "Fotka je zpět v Kandidátech · Vrátit". */
export function UndoMessage({ news, onUndo, onRedo, onClose, placedAll, mode, onShowSheets }: UndoMessageProps) {
  const { t } = useI18n();
  const plural = usePlural();
  if (!news) return null;

  const { what, step } = news;
  const isDone = what === 'done';
  const text = !isDone
    ? t('undo.takenBack', { step: t(`undo.step.${step.kind}`) })
    : step.count === undefined ? t(`undo.done.${step.kind}`) : plural(`undo.done.${step.kind}`, step.count, step.sheet && { sheet: t(`sets.${step.sheet}`) });
  // Only of the placing this message is about: an undone and repeated one is an older one.
  const placing = step.kind === 'placeAll' && placedAll?.placed === step.count ? placedAll : null;
  const notes = isDone && [
    placing && placing.left > 0 && plural('candidates.placedLeft', placing.left),
    placing && placing.withoutTime > 0 && placing.withoutTime < placing.placed && plural('candidates.placedByName', placing.withoutTime),
    // "At the end" is wrong about all of them; about a single photo there is nothing to say.
    placing && placing.withoutTime > 1 && placing.withoutTime === placing.placed && t('candidates.placedAllByName'),
    step.left && plural('undo.left', step.left),
    step.already && plural('undo.already', step.already),
  ].filter(Boolean).join(' ');
  const buttonSx = { px: 1.25, py: 0.25, minHeight: 32, whiteSpace: 'nowrap' } as const;

  return (
    <Snackbar
      // A new message starts its own time.
      key={`${what}-${step.id}`}
      open
      autoHideDuration={isDone ? SHOWN_MS : TAKEN_BACK_MS}
      onClose={unlessClickedAway(onClose)}
    >
      <Alert
        severity={isDone ? 'success' : 'info'}
        icon={isDone ? undefined : <Undo />}
        onClose={onClose}
        closeText={t('common.close')}
        elevation={6}
        data-testid="undo-message"
        sx={{
          width: '100%', maxWidth: 640, alignItems: 'center', bgcolor: 'background.paper', border: '1px solid', borderColor: 'grey.300',
          '& .MuiAlert-message': { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1, minWidth: 0, py: 0.5 },
        }}
      >
        <span>{text}{notes && ` ${notes}`}</span>
        <Button
          size="small" variant="outlined" sx={buttonSx}
          startIcon={isDone ? <Undo /> : <Redo />}
          onClick={() => (isDone ? onUndo : onRedo)(step.id)}
        >
          {t(isDone ? 'undo.undo' : 'undo.redo')}
        </Button>
        {isDone && step.mode && step.mode !== mode && (
          <Button size="small" sx={buttonSx} startIcon={<Visibility />} onClick={() => onShowSheets(step.mode!)}>
            {t('undo.show')}
          </Button>
        )}
      </Alert>
    </Snackbar>
  );
}
