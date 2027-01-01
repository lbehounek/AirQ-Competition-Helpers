import { useState, type ReactNode } from 'react';
import { Alert, Box, Button, LinearProgress, ListItemIcon, ListItemText, Menu, MenuItem, Typography, useMediaQuery } from '@mui/material';
import { ExpandMore, HourglassEmpty, LibraryBooks, PictureAsPdf, Route, TurnRight } from '@mui/icons-material';
import { useI18n } from '../../contexts/I18nContext';
import { usePlural } from '../../hooks/usePlural';
import type { ApiPhotoSession } from '../../types/api';
import type { PdfContents } from '../../utils/pdfContents';
import type { PdfProgress } from '../../utils/pdfGenerator';

type Kind = ApiPhotoSession['mode'];

/** A PDF that was made, for the message about it. */
export interface FinishedPdf {
  /** File name, on Windows the one the user has chosen. */
  name: string;
  contents: PdfContents;
  /** The map could not be read before it was made, so it may be behind the map. */
  mapNotRead: boolean;
}

export interface PdfToolsProps {
  /** The kind of sheets on screen. */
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
  onExport: (contents: PdfContents) => void;
}

const otherThan = (kind: Kind): Kind => (kind === 'track' ? 'turningpoint' : 'track');
const isBusy = ({ preparing, progress }: PdfToolsProps) => preparing !== null || progress !== null;

/** What can be printed with an icon each, in the order of the menu. */
const CHOICES: ReadonlyArray<[contents: PdfContents, icon: ReactNode]> = [
  ['all', <LibraryBooks fontSize="small" />],
  ['track', <Route fontSize="small" />],
  ['turningpoint', <TurnRight fontSize="small" />],
];

/** What a choice prints: "PDF: fotky trati (2 listy)"; without a number while there is nothing to print. */
function useChoiceText(sheets: PdfToolsProps['sheets']): (of: PdfContents) => string {
  const { t } = useI18n();
  const plural = usePlural();
  return (of) => {
    const count = of === 'all' ? sheets.track + sheets.turningpoint : sheets[of];
    return count > 0 ? plural(`pdf.button.${of}`, count) : t(`pdf.buttonEmpty.${of}`);
  };
}

/**
 * The one PDF button. With photos of one kind it says what it prints and prints it. With
 * both kinds it opens a menu: everything in one PDF, or one of the two.
 *
 * WHY a menu: three buttons do not fit into the bar, and a button for the sheets on screen
 * says nothing about the other half, which people then forgot (2026-12-31). On a phone the
 * button is only "PDF", with the whole text for a screen reader.
 */
export function PdfButton(props: PdfToolsProps) {
  const { kind, sheets, disabled, onExport } = props;
  const { t } = useI18n();
  const textOf = useChoiceText(sheets);
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  // At 320 px the whole text does not fit next to the other buttons.
  const isNarrow = useMediaQuery('(max-width: 599px)');
  const hasBoth = sheets.track > 0 && sheets.turningpoint > 0;
  const isOff = disabled || isBusy(props) || sheets.track + sheets.turningpoint === 0;
  /** The only kind with photos, also when it is not on screen; with none the one on screen. */
  const only = sheets[otherThan(kind)] > 0 ? otherThan(kind) : kind;
  const text = hasBoth ? t('pdf.create') : textOf(only);
  // Photos of one kind can disappear while the menu is open, by a sync from the map.
  const isOpen = anchor !== null && hasBoth && !isOff;
  return (
    <>
      <Button
        variant="contained"
        size="small"
        startIcon={<PictureAsPdf />}
        endIcon={hasBoth ? <ExpandMore /> : undefined}
        onClick={(e) => (hasBoth ? setAnchor(e.currentTarget) : onExport(only))}
        disabled={isOff}
        aria-label={text}
        aria-haspopup={hasBoth ? 'menu' : undefined}
        aria-expanded={hasBoth ? isOpen : undefined}
        data-tour="export"
        sx={{ minHeight: 40, minWidth: 0, px: { xs: 1.25, sm: 2 }, py: 0.5, fontSize: '0.875rem', whiteSpace: 'nowrap', flexShrink: 0 }}
      >
        {isNarrow ? 'PDF' : text}
      </Button>
      <Menu
        open={isOpen}
        anchorEl={anchor}
        onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'right' }}
        slotProps={{ paper: { sx: { mt: 0.5, maxWidth: 'calc(100vw - 32px)' } }, list: { 'aria-label': t('pdf.create') } }}
      >
        {CHOICES.map(([contents, icon]) => (
          <MenuItem
            key={contents}
            data-testid={`pdf-choice-${contents}`}
            onClick={() => { setAnchor(null); onExport(contents); }}
            sx={{ minHeight: 48, whiteSpace: 'normal' }}
          >
            <ListItemIcon sx={{ color: 'primary.main' }}>{icon}</ListItemIcon>
            <ListItemText
              primary={textOf(contents)}
              secondary={contents === 'all' ? t('pdf.allOrder') : undefined}
              slotProps={{ primary: { sx: { fontWeight: contents === 'all' ? 600 : 400 } } }}
            />
          </MenuItem>
        ))}
      </Menu>
    </>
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
            <>
              {finished.contents !== 'turningpoint' && <Typography variant="body2">{t('pdf.mapNotRead')}</Typography>}
              {finished.contents !== 'track' && <Typography variant="body2">{t('pdf.mapNotReadTurning')}</Typography>}
            </>
          )}
          {/* Whoever printed one half should know that there is another. */}
          {finished.contents !== 'all' && sheets[otherThan(finished.contents)] > 0 && (
            <Typography variant="body2">{t(`pdf.onlyThisKind.${finished.contents}`)}</Typography>
          )}
        </Alert>
      )}
    </>
  );
}
