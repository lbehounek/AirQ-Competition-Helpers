import type { ReactNode } from 'react';
import { Alert, Box, Button, LinearProgress, Typography, useMediaQuery } from '@mui/material';
import { HourglassEmpty, PictureAsPdf } from '@mui/icons-material';
import { useI18n } from '../../contexts/I18nContext';
import { usePlural } from '../../hooks/usePlural';
import type { ApiPhotoSession } from '../../types/api';
import type { PdfProgress } from '../../utils/pdfGenerator';

type Kind = ApiPhotoSession['mode'];

/** A PDF that was made, for the message about it. */
export interface FinishedPdf {
  /** File name, on Windows the one the user has chosen. */
  name: string;
  kind: Kind;
  /** The map could not be read before it was made, so it may be behind the map. */
  mapNotRead: boolean;
}

export interface PdfToolsProps {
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

const otherThan = (kind: Kind): Kind => (kind === 'track' ? 'turningpoint' : 'track');
const isBusy = ({ preparing, progress }: PdfToolsProps) => preparing !== null || progress !== null;

/** What a button prints: "PDF: fotky trati (2 listy)"; without a number while there is nothing to print. */
function useButtonText(sheets: PdfToolsProps['sheets']): (of: Kind) => string {
  const { t } = useI18n();
  const plural = usePlural();
  return of => (sheets[of] > 0 ? plural(`pdf.button.${of}`, sheets[of]) : t(`pdf.buttonEmpty.${of}`));
}

/** The button for the sheets on screen. On a phone it is only "PDF", with the whole name for a screen reader. */
export function PdfButton(props: PdfToolsProps) {
  const { kind, sheets, disabled, onExport } = props;
  const text = useButtonText(sheets)(kind);
  // At 320 px the whole name does not fit next to the other buttons.
  const isNarrow = useMediaQuery('(max-width: 599px)');
  return (
    <Button
      variant="contained"
      size="small"
      startIcon={<PictureAsPdf />}
      onClick={() => onExport(kind)}
      disabled={disabled || isBusy(props) || sheets[kind] === 0}
      aria-label={text}
      data-tour="export"
      sx={{ minHeight: 40, minWidth: 0, px: { xs: 1.25, sm: 2 }, py: 0.5, fontSize: '0.875rem', whiteSpace: 'nowrap', flexShrink: 0 }}
    >
      {isNarrow ? 'PDF' : text}
    </Button>
  );
}

/**
 * The button for the sheets that are not on screen; nothing when they are empty.
 *
 * Track photos and turning points are two PDFs. One button "Create PDF" printed only what
 * was on screen and said nothing about the other half (2026-12-31).
 */
export function OtherPdfButton(props: PdfToolsProps) {
  const { kind, sheets, disabled, onExport } = props;
  const other = otherThan(kind);
  const text = useButtonText(sheets)(other);
  if (sheets[other] === 0) return null;
  return (
    <Button
      variant="outlined"
      size="small"
      startIcon={<PictureAsPdf />}
      onClick={() => onExport(other)}
      disabled={disabled || isBusy(props)}
      data-testid="pdf-other-kind"
      sx={{ minHeight: 40, px: 1.5, py: 0.5, whiteSpace: 'nowrap', flexShrink: 0 }}
    >
      {text}
    </Button>
  );
}

/** A line under the bar with an icon. */
function Line({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <Typography
      variant="body2"
      sx={{
        display: 'flex', alignItems: 'center', justifyContent: { xs: 'flex-start', md: 'flex-end' }, gap: 0.75, px: { xs: 2, sm: 3 }, py: 0.5,
        '& svg': { fontSize: 18, color: 'primary.main', flexShrink: 0 },
      }}
    >
      {icon}
      {children}
    </Typography>
  );
}

/**
 * What the PDF is doing, why it waits, and what came out of it. Right under the bar, so in
 * sight together with the button that was clicked.
 */
export function PdfStatus(props: PdfToolsProps) {
  const { sheets, preparing, progress, notice, finished, onCloseFinished } = props;
  const { t } = useI18n();
  const borderSx = { borderTop: '1px solid', borderColor: 'grey.200' } as const;

  if (isBusy(props)) {
    /** The sentence for the step that is running. No total yet = "0 of 0" would say nothing. */
    const text = !progress ? t(preparing === 'readingMap' ? 'pdf.progress.readingMap' : 'pdf.progress.preparing')
      : progress.phase === 'compose' ? t('pdf.progress.composing')
        : progress.phase === 'save' ? t('pdf.progress.saving')
          : progress.total > 0 ? t('pdf.progress.rendering', { done: progress.done, total: progress.total })
            : t('pdf.progress.preparing');
    const known = progress !== null && progress.total > 0;
    return (
      <Box role="status" data-testid="pdf-progress" sx={borderSx}>
        <LinearProgress
          variant={known ? 'determinate' : 'indeterminate'}
          value={known ? (progress.done / progress.total) * 100 : undefined}
          sx={{ height: 4 }}
        />
        <Line icon={<PictureAsPdf aria-hidden />}>{text}</Line>
      </Box>
    );
  }
  return (
    <>
      {notice && <Box role="status" data-testid="pdf-notice" sx={borderSx}><Line icon={<HourglassEmpty aria-hidden />}>{notice}</Line></Box>}
      {/* Stays until closed or until the next PDF: here is where the click was, and
          whoever prints a PDF made without the map has to know. */}
      {finished && (
        <Alert
          role="status"
          severity={finished.mapNotRead ? 'warning' : 'success'}
          onClose={onCloseFinished}
          slotProps={{ closeButton: { 'aria-label': t('common.close'), title: t('common.close') } }}
          data-testid="pdf-finished"
          sx={{ borderRadius: 0, py: 0.25, px: { xs: 2, sm: 3 }, overflowWrap: 'anywhere', '& .MuiAlert-message': { minWidth: 0 } }}
        >
          <Typography variant="body2" sx={{ fontWeight: 600 }}>{t('pdf.done', { name: finished.name })}</Typography>
          {finished.mapNotRead && (
            <Typography variant="body2">{t(finished.kind === 'turningpoint' ? 'pdf.mapNotReadTurning' : 'pdf.mapNotRead')}</Typography>
          )}
          {sheets[otherThan(finished.kind)] > 0 && (
            <Typography variant="body2">{t(`pdf.onlyThisKind.${finished.kind}`)}</Typography>
          )}
        </Alert>
      )}
    </>
  );
}
