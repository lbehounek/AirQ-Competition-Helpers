import { Box, Button, useMediaQuery } from '@mui/material';
import { Shuffle } from '@mui/icons-material';
import { useI18n } from '../../contexts/I18nContext';
import type { ApiPhotoSession } from '../../types/api';
import { ImportPhotosControl, type ImportPhotosControlProps } from '../ImportPhotosControl';
import { ModeSelector } from '../ModeSelector';
import { HistoryButtons, type HistoryButtonsProps } from './HistoryButtons';
import { OtherPdfButton, PdfButton, PdfStatus, type PdfToolsProps } from './PdfTools';
import { SheetSettings, type SheetSettingsProps } from './SheetSettings';

/** Width at which all tools fit into one row, in Czech, which has the longer words. */
const ONE_ROW_FROM = 1300;
/** Width at which that row also has room for the words "Undo" and "Redo" next to their arrows. */
const ONE_ROW_WITH_WORDS_FROM = 1440;
/** Width at which the first of two rows also takes the PDF of the sheets not on screen. */
const BOTH_PDFS_FROM = 760;
/** Width at which it has room for the words of undo and redo as well. */
const WORDS_FROM = 900;

interface EditorToolbarProps {
  photos: ImportPhotosControlProps;
  history: HistoryButtonsProps;
  mode: ApiPhotoSession['mode'];
  onModeChange: (mode: ApiPhotoSession['mode']) => void;
  settings: SheetSettingsProps;
  /** Undefined where the order of the photos has a meaning: turning points. */
  shuffle?: { onClick: () => void; disabled: boolean };
  pdf: PdfToolsProps;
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
  const isWidest = useMediaQuery(`(min-width: ${ONE_ROW_WITH_WORDS_FROM}px)`);
  const hasRoomForWords = useMediaQuery(`(min-width: ${WORDS_FROM}px)`);
  const hasRoomForBoth = useMediaQuery(`(min-width: ${BOTH_PDFS_FROM}px)`);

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
          <HistoryButtons {...history} showText={isWidest || (hasRoomForWords && !isWide)} />
          {isWide && sheetTools}
          <Box sx={{ flex: '1 0 0px' }} />
          {hasRoomForBoth && <OtherPdfButton {...pdf} />}
          <PdfButton {...pdf} />
        </Box>
        <PdfStatus {...pdf} />
      </Box>
      {!isWide && (
        <Box data-print-hide="true" sx={{ ...rowSx, flexWrap: 'wrap', bgcolor: 'background.paper', borderBottom: '1px solid', borderColor: 'grey.200' }}>
          {sheetTools}
          {!hasRoomForBoth && <OtherPdfButton {...pdf} />}
        </Box>
      )}
    </>
  );
}
