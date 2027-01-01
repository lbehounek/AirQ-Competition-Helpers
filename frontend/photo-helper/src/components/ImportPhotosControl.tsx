import { Box, CircularProgress, Snackbar } from '@mui/material';
import { AddPhotoAlternate } from '@mui/icons-material';
import { useI18n } from '../contexts/I18nContext';
import { usePhotoDropZone, type OnPhotoFiles } from '../hooks/usePhotoDropZone';
import { unlessClickedAway } from '../utils/closeMessage';

export interface ImportPhotosControlProps {
  onFilesPicked: OnPhotoFiles;
  /** Files are being checked and saved. Shown, but more files can still be added. */
  processing?: boolean;
}

/**
 * "Load photos": a button that also takes a drop, always in the same place, so there is a
 * way in no matter what the sheets look like (feedback M., 2026-05-15). The photos go to
 * Candidates, as with everything added without naming a sheet.
 *
 * The filled look of a main button, as on the map. A dashed outline looked weaker than
 * the switches next to it, and its text could not be read under the mouse (2026-12-31).
 *
 * Not a MUI `Button`: the drop zone opens the file window on Enter itself, and a real
 * button would open it a second time.
 */
export function ImportPhotosControl({ onFilesPicked, processing = false }: ImportPhotosControlProps) {
  const { t } = useI18n();
  const zone = usePhotoDropZone(onFilesPicked);
  const { isDragActive, isImporting } = zone;
  const isWorking = processing || isImporting;
  const label = isDragActive ? 'upload.dropImages' : isWorking ? 'upload.processing' : 'importControl.label';

  return (
    <>
      <Box
        {...zone.getZoneProps({ role: 'button', title: t('importControl.tooltip') })}
        aria-disabled={isImporting || undefined}
        aria-busy={isWorking || undefined}
        data-tour="import"
        sx={{
          display: 'inline-flex', alignItems: 'center', gap: { xs: 0.75, sm: 1 }, minWidth: 0,
          // Only a phone may shorten the words. In the full row of a notebook they were cut to
          // "Načíst fo…", while other tools next to it had room to spare (2026-12-31).
          flexShrink: { xs: 1, sm: 0 },
          minHeight: 40, px: { xs: 1.25, sm: 2 }, borderRadius: '8px', userSelect: 'none',
          '@media (max-width: 359px)': { px: 0.75, gap: 0.5 },
          fontSize: '0.875rem', fontWeight: 600, whiteSpace: 'nowrap', color: 'primary.contrastText',
          background: 'linear-gradient(45deg, #1976D2 30%, #42A5F5 90%)',
          cursor: isImporting ? 'wait' : 'pointer', opacity: isImporting ? 0.7 : 1,
          '&:hover': { background: 'linear-gradient(45deg, #0D47A1 30%, #1976D2 90%)' },
          '&:focus-visible': { outline: '3px solid', outlineColor: 'secondary.main', outlineOffset: '2px' },
          ...(isDragActive && { background: '#0D47A1', outline: '3px dashed', outlineColor: 'primary.light', outlineOffset: '2px' }),
        }}
      >
        <input {...zone.getInputProps()} />
        {isWorking ? <CircularProgress size={18} color="inherit" sx={{ flexShrink: 0 }} /> : <AddPhotoAlternate aria-hidden sx={{ fontSize: 20, flexShrink: 0 }} />}
        {/* The longest text, while photos are processed, does not fit on the narrowest phone. */}
        <Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{t(label)}</Box>
      </Box>
      {/* A native window that failed opens nothing; without a word the user keeps clicking. */}
      <Snackbar
        open={Boolean(zone.importError)}
        autoHideDuration={8000}
        onClose={unlessClickedAway(zone.clearImportError)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
        message={zone.importError ?? ''}
      />
    </>
  );
}
