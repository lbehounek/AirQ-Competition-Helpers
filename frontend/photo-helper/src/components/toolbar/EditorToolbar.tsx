import { Box, Button, useMediaQuery } from '@mui/material';
import { PictureAsPdf, Shuffle } from '@mui/icons-material';
import { useI18n } from '../../contexts/I18nContext';
import type { ApiPhotoSession } from '../../types/api';
import { ImportPhotosControl, type ImportPhotosControlProps } from '../ImportPhotosControl';
import { ModeSelector } from '../ModeSelector';
import { HistoryButtons, type HistoryButtonsProps } from './HistoryButtons';
import { PdfStatus, type PdfStatusProps } from './PdfStatus';
import { SheetSettings, type SheetSettingsProps } from './SheetSettings';

/** Width at which all tools fit into one row, in Czech, which has the longer words. */
const ONE_ROW_FROM = 1060;

interface EditorToolbarProps {
  photos: ImportPhotosControlProps;
  history: HistoryButtonsProps;
  mode: ApiPhotoSession['mode'];
  onModeChange: (mode: ApiPhotoSession['mode']) => void;
  settings: SheetSettingsProps;
  /** Undefined where the order of the photos has a meaning: turning points. */
  shuffle?: { onClick: () => void; disabled: boolean };
  pdf: { onClick: () => void; disabled: boolean; status: PdfStatusProps };
}

/**
 * The tools of the editor in one row: load, take back, choose the sheets, print.
 *
 * It stays on top while the page scrolls. The PDF button used to be under the sheets,
 * two to three thousand pixels down, and the tools took two rows (2026-12-31). On a phone
 * only the first row stays, and in a low window (a phone on its side) nothing does, or
 * there would be no room left for the photos.
 */
export function EditorToolbar({ photos, history, mode, onModeChange, settings, shuffle, pdf }: EditorToolbarProps) {
  const { t } = useI18n();
  const isWide = useMediaQuery(`(min-width: ${ONE_ROW_FROM}px)`);

  const sheetTools = (
    <>
      <Box data-tour="mode" sx={{ minWidth: 0 }}>
        <ModeSelector currentMode={mode} onModeChange={onModeChange} />
      </Box>
      <SheetSettings {...settings} />
      {shuffle && (
        <Button
          size="small"
          variant="outlined"
          startIcon={<Shuffle />}
          disabled={shuffle.disabled}
          onClick={shuffle.onClick}
          sx={{ minHeight: 40, px: 1.5, py: 0.5, flexShrink: 0 }}
        >
          {t('actions.shuffle.name')}
        </Button>
      )}
    </>
  );
  const rowSx = { display: 'flex', alignItems: 'center', gap: { xs: 0.75, sm: 1 }, px: { xs: 1.5, sm: 3 }, py: 1 } as const;

  return (
    <>
      <Box
        data-testid="tools-row"
        data-print-hide="true"
        sx={{
          bgcolor: 'background.paper', borderBottom: '1px solid', borderColor: 'grey.200',
          zIndex: 'appBar',
          '@media (min-height: 500px)': { position: 'sticky', top: 0 },
        }}
      >
        <Box sx={rowSx}>
          <ImportPhotosControl {...photos} />
          <HistoryButtons {...history} />
          {isWide && sheetTools}
          <Box sx={{ flex: '1 0 0px' }} />
          <Button
            variant="contained"
            size="small"
            startIcon={<PictureAsPdf />}
            onClick={pdf.onClick}
            disabled={pdf.disabled}
            aria-label={t('actions.generatePdf')}
            data-tour="export"
            sx={{ minHeight: 40, minWidth: 0, px: { xs: 1.25, sm: 2 }, py: 0.5, fontSize: '0.875rem', whiteSpace: 'nowrap', flexShrink: 0 }}
          >
            {/* At 320 px the whole name does not fit next to the other buttons. */}
            <Box component="span" sx={{ display: { xs: 'none', sm: 'inline' } }}>{t('actions.generatePdf')}</Box>
            <Box component="span" sx={{ display: { xs: 'inline', sm: 'none' } }}>PDF</Box>
          </Button>
        </Box>
        <PdfStatus {...pdf.status} />
      </Box>
      {!isWide && (
        <Box data-print-hide="true" sx={{ ...rowSx, flexWrap: 'wrap', bgcolor: 'background.paper', borderBottom: '1px solid', borderColor: 'grey.200' }}>
          {sheetTools}
        </Box>
      )}
    </>
  );
}
