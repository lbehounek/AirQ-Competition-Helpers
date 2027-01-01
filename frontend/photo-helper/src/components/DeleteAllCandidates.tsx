import { useEffect, useState } from 'react';
import { Button, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle } from '@mui/material';
import { Close, DeleteOutlined } from '@mui/icons-material';
import { useI18n } from '../contexts/I18nContext';
import { usePlural } from '../hooks/usePlural';
import type { ApiPhotoSession } from '../types/api';

interface DeleteAllCandidatesProps {
  /** Photos that are in Candidates now. */
  photoIds: readonly string[];
  /** How many of them wait for the sheets that are not on screen, and which sheets those are. */
  forOtherKind: { kind: ApiPhotoSession['mode']; count: number };
  /** Gets the photos the question was about; one added while it was open stays. */
  onDelete: (photoIds: string[]) => void;
  /** The question has been opened or closed: undo must not change the photos behind it. Must not change its identity. */
  onAsking: (asking: boolean) => void;
}

/**
 * "Delete all" in the header of Candidates, with one question that names the count.
 *
 * It took over from the offer after each PDF, which came when the user was thinking about
 * the print and deleted photos he still wanted (2026-12-31). Quiet on purpose: next to it
 * is the button most people are looking for.
 */
export function DeleteAllCandidates({ photoIds, forOtherKind, onDelete, onAsking }: DeleteAllCandidatesProps) {
  const { t } = useI18n();
  const plural = usePlural();
  /** The photos of the open question; kept while the dialog fades out, or it would say 0. */
  const [asked, setAsked] = useState<string[]>([]);
  const [open, setOpen] = useState(false);
  // Also when it goes away while open, with the last photo: the map may take it meanwhile.
  useEffect(() => {
    onAsking(open);
    return () => onAsking(false);
  }, [open, onAsking]);

  return (
    <>
      {photoIds.length > 0 && (
        <Button
          size="small"
          color="inherit"
          startIcon={<DeleteOutlined />}
          onClick={() => { setAsked([...photoIds]); setOpen(true); }}
          sx={{ minHeight: 34, px: 1, py: 0.25, color: 'text.secondary', '&:hover': { color: 'error.main' } }}
        >
          {t('candidates.deleteAll.button')}
        </Button>
      )}
      <Dialog open={open} onClose={() => setOpen(false)} maxWidth="xs" fullWidth aria-labelledby="delete-all-title" aria-describedby="delete-all-text">
        <DialogTitle id="delete-all-title">{plural('candidates.deleteAll.title', asked.length)}</DialogTitle>
        <DialogContent>
          <DialogContentText id="delete-all-text">
            {/* On the sheets on screen nobody misses them, so they are the ones deleted by mistake. */}
            {forOtherKind.count > 0 && <strong>{plural(`candidates.deleteAll.forOtherKind.${forOtherKind.kind}`, forOtherKind.count)} </strong>}
            {t('candidates.deleteAll.text')}
          </DialogContentText>
        </DialogContent>
        <DialogActions sx={{ flexWrap: 'wrap', gap: 1 }}>
          {/* The safe answer has the focus: Enter must not delete. */}
          <Button autoFocus startIcon={<Close />} onClick={() => setOpen(false)}>{t('common.cancel')}</Button>
          <Button
            variant="contained" color="error" startIcon={<DeleteOutlined />}
            onClick={() => { setOpen(false); onDelete(asked); }}
          >
            {plural('candidates.deleteAll.confirm', asked.length)}
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
