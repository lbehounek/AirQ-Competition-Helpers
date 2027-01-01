import { Alert, Snackbar } from '@mui/material';
import { useI18n } from '../contexts/I18nContext';
import type { Refusal } from '../hooks/usePlacement';
import { usePlural } from '../hooks/usePlural';
import { unlessClickedAway } from '../utils/closeMessage';

/**
 * Says why photos stayed where they were: no free place, or they are there already. Until
 * 2026-12-31 one message said both at once, and the user had to find out which it was.
 */
export function RefusalMessage({ refusal, onClose }: { refusal: Refusal | null; onClose: () => void }) {
  const { t } = useI18n();
  const plural = usePlural();
  if (!refusal) return null;
  const { why, where, count } = refusal;
  const isSheet = where === 'set1' || where === 'set2';
  const text = isSheet
    ? plural('candidates.sheetFull', count, { sheet: t(`sets.${where}`) })
    : plural(`candidates.${why === 'full' ? 'otherKindFull' : 'otherKindAlready'}.${where}`, count);
  return (
    <Snackbar
      open
      autoHideDuration={14000}
      onClose={unlessClickedAway(onClose)}
      anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
    >
      <Alert severity="info" variant="filled" onClose={onClose} sx={{ maxWidth: 560 }} data-testid="sheet-full" data-why={why}>
        {text}
      </Alert>
    </Snackbar>
  );
}
