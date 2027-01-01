import { useState, type ReactNode } from 'react';
import { Box, IconButton } from '@mui/material';
import { ChevronLeft, ChevronRight } from '@mui/icons-material';
import { useI18n } from '../../contexts/I18nContext';
import { useElementSize, type ElementSize } from '../../hooks/useElementSize';
import { SIDE_BY_SIDE } from './layout';

interface PhotoStageProps {
  /** Draws the photo into the free space; null while the space is not measured. */
  children: (area: ElementSize | null) => ReactNode;
  /** False when there is only one photo, so nowhere to go. */
  showArrows: boolean;
  canPrev: boolean;
  canNext: boolean;
  onNavigate: (dir: -1 | 1) => void;
}

/**
 * The photo with large "previous" and "next" at its sides, on a narrow phone under it.
 *
 * The space for the photo never depends on the photo: it is the cell of a grid that takes
 * what the buttons leave, and the photo is fitted into it. So nothing here can push the
 * buttons out of the dialog (bug of 2026-12-31 at 1366 × 768).
 */
export function PhotoStage({ children, showArrows, canPrev, canNext, onNavigate }: PhotoStageProps) {
  const { t } = useI18n();
  const [cell, setCell] = useState<HTMLElement | null>(null);
  const area = useElementSize(cell);

  const arrow = (dir: -1 | 1, enabled: boolean, name: string) => showArrows && (
    <IconButton
      onClick={() => onNavigate(dir)}
      disabled={!enabled}
      aria-label={name}
      title={name}
      color="primary"
      sx={{
        gridArea: dir < 0 ? 'prev' : 'next',
        alignSelf: 'center', justifySelf: 'center',
        bgcolor: 'background.paper', border: 1, borderColor: 'divider',
        '&:hover': { bgcolor: 'primary.main', color: 'primary.contrastText' },
        '&.Mui-disabled': { bgcolor: 'transparent' },
      }}
    >
      {dir < 0 ? <ChevronLeft fontSize="large" /> : <ChevronRight fontSize="large" />}
    </IconButton>
  );

  return (
    <Box
      data-tour="editor-photo"
      sx={{
        bgcolor: 'grey.100', p: 1, gap: 1, minWidth: 0, minHeight: 0, height: '100%',
        display: 'grid', overflow: 'hidden',
        gridTemplateAreas: showArrows ? '"photo photo" "prev next"' : '"photo"',
        gridTemplateColumns: showArrows ? '1fr 1fr' : 'minmax(0, 1fr)',
        // By the width of the phone, so that a photo on its side leaves no empty bands.
        gridTemplateRows: showArrows ? 'min(76vw, 40dvh) auto' : 'min(76vw, 40dvh)',
        [SIDE_BY_SIDE]: {
          gridTemplateAreas: showArrows ? '"prev photo next"' : '"photo"',
          gridTemplateColumns: showArrows ? 'auto minmax(0, 1fr) auto' : 'minmax(0, 1fr)',
          gridTemplateRows: 'minmax(0, 1fr)',
        },
      }}
    >
      <Box ref={setCell} sx={{ gridArea: 'photo', minWidth: 0, minHeight: 0, overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        {children(area)}
      </Box>
      {arrow(-1, canPrev, t('modal.prevPhoto'))}
      {arrow(1, canNext, t('modal.nextPhoto'))}
    </Box>
  );
}
