import { Box, LinearProgress, Typography } from '@mui/material';
import { HourglassEmpty, PictureAsPdf } from '@mui/icons-material';
import { useI18n } from '../../contexts/I18nContext';
import type { PdfProgress } from '../../utils/pdfGenerator';

export interface PdfStatusProps {
  /** The letters of the map are being read once more before the export. */
  readingMap: boolean;
  /** The running export, or null. */
  progress: PdfProgress | null;
  /** Photos are still being stored, so the export is not possible yet. */
  waitsForPhotos: boolean;
  /** The user has to confirm changes from the map first. */
  waitsForChanges: boolean;
}

/** What the running export is doing. Before the first photo it only says that it has begun. */
function useProgressText(progress: PdfProgress | null, readingMap: boolean): string | null {
  const { t } = useI18n();
  if (readingMap) return t('pdf.progress.readingMap');
  if (!progress) return null;
  if (progress.phase === 'compose') return t('pdf.progress.composing');
  if (progress.phase !== 'render') return t('pdf.progress.saving');
  // The total comes with the first photo; until then it said "photo 0 of 0" (2026-12-31).
  return progress.total === 0
    ? t('pdf.progress.preparing')
    : t('pdf.progress.rendering', { done: progress.done, total: progress.total });
}

/**
 * The line under the bar about the PDF: how far it is, or why it waits. It belongs right
 * under the button, which stays in sight while the page scrolls.
 */
export function PdfStatus({ readingMap, progress, waitsForPhotos, waitsForChanges }: PdfStatusProps) {
  const { t } = useI18n();
  const running = useProgressText(progress, readingMap);
  const waiting = waitsForChanges ? t('mapChanges.pdfWaits') : waitsForPhotos ? t('pdf.waitsForPhotos') : null;
  const text = running ?? waiting;
  if (!text) return null;
  const known = progress !== null && progress.total > 0;
  const Icon = running ? PictureAsPdf : HourglassEmpty;
  return (
    <Box role="status" data-testid={progress ? 'pdf-progress' : 'pdf-status'} sx={{ borderTop: '1px solid', borderColor: 'grey.200' }}>
      {running && (
        <LinearProgress
          variant={known ? 'determinate' : 'indeterminate'}
          value={known ? (progress.done / progress.total) * 100 : 0}
          sx={{ height: 4 }}
        />
      )}
      <Typography
        variant="body2"
        sx={{ display: 'flex', alignItems: 'center', justifyContent: { xs: 'flex-start', md: 'flex-end' }, gap: 0.75, px: { xs: 2, sm: 3 }, py: 0.5 }}
      >
        <Icon aria-hidden sx={{ fontSize: 18, color: 'primary.main', flexShrink: 0 }} />
        {text}
      </Typography>
    </Box>
  );
}
