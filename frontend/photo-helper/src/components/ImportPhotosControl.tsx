import React from 'react';
import { Box, Typography, CircularProgress, Snackbar } from '@mui/material';
import { CloudUpload } from '@mui/icons-material';
import { useI18n } from '../contexts/I18nContext';
import { usePhotoDropZone, type OnPhotoFiles } from '../hooks/usePhotoDropZone';

/**
 * Always-visible inline photo-import control. Mirrors the
 * `map-corridors` "Select KML" button — a compact click-or-drop affordance
 * that lives in the toolbar regardless of grid state, so the user always
 * has an entry point even when the hero DropZone is no longer rendered
 * (slots have photos but aren't full → no GridSizedDropZone; slots full
 * → CandidateTray's "Add more" is the only path otherwise) (feedback
 * M., 2026-05-15: "would be nice to have a photo dropzone like the KML
 * one").
 *
 * Routing: files go to the caller's `onFilesPicked` — AppApi wires this
 * to `addPhotosToCandidates`, same destination as paste + overflow drops.
 * Keeps the mental model consistent: "anything I add without picking a
 * slot lands in the tray; drag from the tray when ready".
 */
export interface ImportPhotosControlProps {
  onFilesPicked: OnPhotoFiles;
  /** Disabled when no competition is loaded. */
  disabled?: boolean;
  /** Files are being checked and saved. Shown, but more files can still be added. */
  processing?: boolean;
}

export const ImportPhotosControl: React.FC<ImportPhotosControlProps> = ({
  onFilesPicked,
  disabled = false,
  processing = false,
}) => {
  const { t } = useI18n();
  const zone = usePhotoDropZone(onFilesPicked, { disabled });
  const { isDragActive } = zone;
  const isDisabled = disabled || zone.isImporting;
  const isWorking = processing || zone.isImporting;

  const label = isDragActive
    ? t('upload.dropImages')
    : isWorking
    ? t('upload.processing')
    : t('importControl.label');

  // Idle: a lighter primary tint (was grey) so the always-visible add-photos
  // entry point reads as an action and is easy to find, including on an empty
  // competition beside the hero drop zone — while staying visually distinct
  // from the solid primary.main border that marks the drag-active state
  // (feedback 2026-06-19).
  const borderColor = isDragActive ? 'primary.main' : 'primary.light';
  const bgColor = isDragActive ? 'primary.light' : 'transparent';

  return (
    <>
      <Box
        {...zone.getZoneProps()}
        sx={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 1,
          px: 1.5,
          py: 0.75,
          border: '2px dashed',
          borderColor,
          borderRadius: 1.5,
          bgcolor: bgColor,
          cursor: isDisabled ? 'not-allowed' : 'pointer',
          opacity: isDisabled ? 0.55 : 1,
          transition: 'background-color 0.15s ease, border-color 0.15s ease',
          '&:hover': isDisabled
            ? undefined
            : { borderColor: 'primary.main', bgcolor: 'primary.light' },
          userSelect: 'none',
        }}
        title={t('importControl.tooltip')}
      >
        <input {...zone.getInputProps()} />
        {isWorking ? (
          <CircularProgress size={18} />
        ) : (
          <CloudUpload sx={{ fontSize: 20, color: 'primary.main' }} />
        )}
        <Typography variant="body2" sx={{ fontSize: '0.8rem', fontWeight: 600, color: 'primary.main', whiteSpace: 'nowrap' }}>
          {label}
        </Typography>
      </Box>
      {/* `useElectronPhotoImport.pickPhotos` traps its own throws and sets
          `importError`; the chip just renders that surface.
          Without this Snackbar, a failed native dialog opens nothing,
          shows nothing, and the user keeps clicking. Matches the Alert
          pattern used by GridSizedDropZone, but rendered as a transient toast so the chip stays compact. */}
      <Snackbar
        open={Boolean(zone.importError)}
        autoHideDuration={8000}
        onClose={zone.clearImportError}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
        message={zone.importError ?? ''}
      />
    </>
  );
};
