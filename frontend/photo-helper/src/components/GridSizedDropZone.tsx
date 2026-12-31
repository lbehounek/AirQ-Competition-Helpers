import React, { useState } from 'react';
import { Alert, Box, CircularProgress, Paper, Typography } from '@mui/material';
import { CloudUpload } from '@mui/icons-material';
import { MAX_PHOTO_BYTES } from '@airq/shared-storage';
import { useI18n } from '../contexts/I18nContext';
import { useAspectRatio } from '../contexts/AspectRatioContext';
import { usePhotoDropZone, type OnPhotoFiles } from '../hooks/usePhotoDropZone';
import { usePlural } from '../hooks/usePlural';
import { parseDragPayload, DRAG_PAYLOAD_MIME } from '../utils/dragPayload';
import { dispatchSlotDrop } from '../utils/slotDropDispatch';
import { SheetPreview } from './sheets/SheetPreview';

interface GridSizedDropZoneProps {
  onFilesDropped: OnPhotoFiles;
  /** Free places, only shown: what does not fit goes to Candidates (LPH-12). */
  maxPhotos: number;
  /** Columns of the sheet, for its small picture. */
  columns?: number;
  /** Two where one drop fills both pages: the first turning points of a rally. */
  sheets?: 1 | 2;
  loading?: boolean;
  /** Files are being checked and saved. Shown, but more files can still be dropped. */
  processing?: boolean;
  error?: string | null;
  /**
   * Which set this empty drop zone fills. Required to recognise a cross-set
   * slot drag (a slot photo from the *other* set) so we can route it to the
   * rejection hint instead of silently swallowing it. Defaults to 'set1'.
   */
  setKey?: 'set1' | 'set2';
  /**
   * Candidate-tray → set promotion. The set is empty here, so the dropped
   * candidate always lands in slot 0. Mirrors `PhotoGridApi`'s prop of the
   * same name so an empty set accepts tray drops just like a populated grid.
   */
  onCandidateDropped?: (candidateId: string) => void;
  /** A slot photo from the other set was dropped here (v1 doesn't support cross-set). */
  onCrossSetDropRejected?: () => void;
}

/**
 * An empty sheet: a small picture of it and what can be done, all of it a drop target.
 *
 * It used to be as large as the full sheet, 940 px. On a laptop only the tip of a cloud
 * was in sight, and the text that says what to do was below the fold (2026-12-31).
 */
export const GridSizedDropZone: React.FC<GridSizedDropZoneProps> = ({
  onFilesDropped,
  maxPhotos,
  columns = 3,
  sheets = 1,
  loading = false,
  processing = false,
  error = null,
  setKey = 'set1',
  onCandidateDropped,
  onCrossSetDropRejected,
}) => {
  const { t } = useI18n();
  const plural = usePlural();
  const { currentRatio } = useAspectRatio();

  const zone = usePhotoDropZone(onFilesDropped, { disabled: loading });
  const isWorking = loading || processing || zone.isImporting;

  // The app's own `application/x-airq-photo` drags, on top of the file drops that
  // react-dropzone owns: a photo from Candidates can be dropped on an EMPTY sheet just
  // like on one with photos. Our handlers act only when that type is present.
  const [dropActive, setDropActive] = useState(false);
  const active = zone.isDragActive || dropActive;

  const handleInternalDragOver = (e: React.DragEvent) => {
    if (!e.dataTransfer.types.includes(DRAG_PAYLOAD_MIME)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    setDropActive(true);
  };

  const handleInternalDragLeave = () => setDropActive(false);

  const handleInternalDrop = (e: React.DragEvent) => {
    setDropActive(false);
    // No internal payload → native file drop; let react-dropzone's composed
    // onDrop handle it (don't preventDefault here, or we'd suppress it).
    if (!e.dataTransfer.types.includes(DRAG_PAYLOAD_MIME)) return;
    e.preventDefault();

    // Reuse the same unit-tested dispatch the grid uses. The set is empty, so
    // the only meaningful outcomes are `promote` (tray photo → slot 0) and
    // `cross-set-rejected` (a slot photo dragged from the other set).
    const action = dispatchSlotDrop({
      payload: parseDragPayload(e.dataTransfer.getData(DRAG_PAYLOAD_MIME)),
      textPlain: e.dataTransfer.getData('text/plain'),
      files: [],
      dropIndex: 0,
      setKey,
    });

    if (action.kind === 'promote') {
      if (onCandidateDropped) onCandidateDropped(action.photoId);
    } else if (action.kind === 'cross-set-rejected') {
      if (onCrossSetDropRejected) onCrossSetDropRejected();
    }
  };

  // First the drag: a second batch may be dropped while the first one is worked on.
  const status = active ? t('upload.dropImages') : isWorking ? t('upload.processing') : t('upload.clickOrDrop');

  return (
    <Box>
      {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}

      {/* The native window did not open, or the folder could not be remembered. */}
      {zone.importError && (
        <Alert severity="warning" sx={{ mb: 2, cursor: 'pointer' }} onClose={zone.clearImportError}>
          {zone.importError}
        </Alert>
      )}

      <Paper
        {...zone.getZoneProps({
          // Chain our internal tray-drop handlers through react-dropzone so the
          // native file-drop path stays intact (composeEventHandlers runs both).
          onDragOver: handleInternalDragOver,
          onDragLeave: handleInternalDragLeave,
          onDrop: handleInternalDrop,
        })}
        elevation={0}
        sx={{
          display: 'flex', flexDirection: { xs: 'column', sm: 'row' }, alignItems: 'center', justifyContent: 'center',
          gap: { xs: 1.5, sm: 3 }, p: { xs: 2, sm: 2.5 }, borderRadius: 2,
          border: '2px dashed', borderColor: active ? 'primary.main' : 'grey.400',
          bgcolor: active ? 'rgba(25, 118, 210, 0.10)' : 'grey.50',
          cursor: loading ? 'not-allowed' : 'pointer', opacity: loading ? 0.7 : 1,
          '&:hover': loading ? undefined : { borderColor: 'primary.main', bgcolor: 'rgba(25, 118, 210, 0.05)' },
          '&:focus-visible': { outline: '3px solid', outlineColor: 'primary.main', outlineOffset: '2px' },
        }}
      >
        <input {...zone.getInputProps()} />
        <Box sx={{ display: 'flex', gap: 1 }}>
          {Array.from({ length: sheets }, (_, i) => (
            <SheetPreview key={i} cells={maxPhotos / sheets} columns={columns} ratio={currentRatio.ratio} active={active} />
          ))}
        </Box>
        <Box sx={{ minWidth: 0, maxWidth: 360, textAlign: { xs: 'center', sm: 'left' } }}>
          <Typography component="p" sx={{ display: 'flex', alignItems: 'center', justifyContent: { xs: 'center', sm: 'flex-start' }, gap: 1, fontWeight: 600, color: active ? 'primary.dark' : 'text.primary' }}>
            {isWorking ? <CircularProgress size={22} /> : <CloudUpload aria-hidden sx={{ color: 'primary.main' }} />}
            <span>{status}</span>
          </Typography>
          {!isWorking && !active && (
            <Typography variant="body2" sx={{ mt: 0.5, color: 'text.secondary' }}>
              {t('upload.supported', { maxSize: MAX_PHOTO_BYTES / 1024 / 1024 })} • {plural('upload.places', maxPhotos)}
            </Typography>
          )}
        </Box>
      </Paper>
    </Box>
  );
};
