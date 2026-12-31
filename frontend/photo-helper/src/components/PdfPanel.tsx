import { Alert, Box, Button, LinearProgress, Paper, Typography } from '@mui/material';
import { PictureAsPdf } from '@mui/icons-material';
import type { ReactNode } from 'react';
import { useI18n } from '../contexts/I18nContext';
import { usePlural } from '../hooks/usePlural';
import type { ApiPhotoSession } from '../types/api';
import type { PdfProgress } from '../utils/pdfGenerator';

type Kind = ApiPhotoSession['mode'];

/** A PDF that was made, for the message about it. */
export interface FinishedPdf {
  /** File name, on Windows the one the user has chosen. */
  name: string;
  kind: Kind;
  /** The map could not be read before it was made, so it may be behind the map. */
  mapNotRead: boolean;
}

interface PdfPanelProps {
  /** The kind of sheets on screen, which the main button prints. */
  kind: Kind;
  /** How many sheets each kind has to print; an empty sheet is not printed. */
  sheets: Record<Kind, number>;
  /** Nothing can be started now, for a reason that is said below. */
  disabled: boolean;
  /** Sheets are being switched or the map is being read. */
  preparing: 'switching' | 'readingMap' | null;
  progress: PdfProgress | null;
  /** Why the button does not work, or why the PDF has to wait. */
  notice: string | null;
  finished: FinishedPdf | null;
  onCloseFinished: () => void;
  onExport: (kind: Kind) => void;
}

/** A running step: a bar and what is being done. */
function Running({ value, children }: { value?: number; children: ReactNode }) {
  return (
    <Box sx={{ width: '100%', maxWidth: 360 }} role="status" data-testid="pdf-progress">
      <LinearProgress variant={value === undefined ? 'indeterminate' : 'determinate'} value={value} sx={{ height: 6, borderRadius: 3 }} />
      <Typography variant="caption" sx={{ display: 'block', mt: 1, textAlign: 'center', color: 'text.secondary' }}>
        {children}
      </Typography>
    </Box>
  );
}

/**
 * The buttons that make the PDFs, what is happening, and what came out of it.
 *
 * Track photos and turning points are two PDFs. One button "Create PDF" printed only what
 * was on screen and said nothing about the other half (2026-12-31), so each button names
 * what it prints and the other kind has its own as soon as it has photos.
 */
export function PdfPanel({
  kind, sheets, disabled, preparing, progress, notice, finished, onCloseFinished, onExport,
}: PdfPanelProps) {
  const { t } = useI18n();
  const plural = usePlural();
  const other: Kind = kind === 'track' ? 'turningpoint' : 'track';
  const busy = preparing !== null || progress !== null;
  /** What a button prints; without a number while there is nothing to print. */
  const textOf = (of: Kind) => (sheets[of] > 0 ? plural(`pdf.button.${of}`, sheets[of]) : t(`pdf.buttonEmpty.${of}`));
  /** The sentence for the step that is running. No total yet = "0 of 0" would say nothing. */
  const progressText = ({ phase, done, total }: PdfProgress) => {
    if (phase === 'compose') return t('pdf.progress.composing');
    if (phase === 'save') return t('pdf.progress.saving');
    return total > 0 ? t('pdf.progress.rendering', { done, total }) : t('pdf.progress.preparing');
  };

  return (
    <Paper elevation={1} sx={{ p: { xs: 2, sm: 4 }, mb: 4, borderRadius: 3 }}>
      <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2 }}>
        <Box sx={{ display: 'flex', gap: 2, justifyContent: 'center', flexWrap: 'wrap' }}>
          <Button
            variant="contained"
            size="large"
            startIcon={<PictureAsPdf />}
            onClick={() => onExport(kind)}
            disabled={disabled || busy || sheets[kind] === 0}
            data-tour="export"
            sx={{ py: 1.5, px: { xs: 2, sm: 4 }, fontSize: '1.1rem', fontWeight: 600 }}
          >
            {textOf(kind)}
          </Button>
          {sheets[other] > 0 && (
            <Button
              variant="outlined"
              size="large"
              startIcon={<PictureAsPdf />}
              onClick={() => onExport(other)}
              disabled={disabled || busy}
              data-testid="pdf-other-kind"
              sx={{ py: 1.5, px: { xs: 2, sm: 3 }, fontWeight: 600 }}
            >
              {textOf(other)}
            </Button>
          )}
        </Box>

        {notice && !busy && (
          <Typography variant="caption" role="status" sx={{ textAlign: 'center', color: 'text.secondary' }}>{notice}</Typography>
        )}

        {preparing && !progress && (
          <Running>{t(preparing === 'readingMap' ? 'pdf.progress.readingMap' : 'pdf.progress.preparing')}</Running>
        )}
        {progress && (
          <Running value={progress.total > 0 ? (progress.done / progress.total) * 100 : undefined}>{progressText(progress)}</Running>
        )}

        {/* Stays until closed or until the next PDF: here is where the click was, and
            whoever prints a PDF made without the map has to know. */}
        {finished && !busy && (
          <Alert
            role="status"
            severity={finished.mapNotRead ? 'warning' : 'success'}
            onClose={onCloseFinished}
            slotProps={{ closeButton: { 'aria-label': t('common.close'), title: t('common.close') } }}
            data-testid="pdf-finished"
            sx={{ maxWidth: 640, overflowWrap: 'anywhere', '& .MuiAlert-message': { minWidth: 0 } }}
          >
            <Typography variant="body2" sx={{ fontWeight: 600 }}>{t('pdf.done', { name: finished.name })}</Typography>
            {finished.mapNotRead && (
              <Typography variant="body2">{t(finished.kind === 'turningpoint' ? 'pdf.mapNotReadTurning' : 'pdf.mapNotRead')}</Typography>
            )}
            {sheets[finished.kind === 'track' ? 'turningpoint' : 'track'] > 0 && (
              <Typography variant="body2">{t(`pdf.onlyThisKind.${finished.kind}`)}</Typography>
            )}
          </Alert>
        )}
      </Box>
    </Paper>
  );
}
