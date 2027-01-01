import { Box } from '@mui/material';
import { AddPhotoAlternate, Block, Input, SwapHoriz } from '@mui/icons-material';
import { useI18n } from '../../contexts/I18nContext';
import type { DropHint } from '../../utils/sheetDrop';
import { usePlural } from '../../hooks/usePlural';

const ICONS = { swap: SwapHoriz, replace: SwapHoriz, place: Input, before: Input, after: Input, toEnd: Input, noRoom: Block, files: AddPhotoAlternate };

/**
 * What will happen when the photos are dropped on this cell: words and an icon, for a place
 * between two photos also a line where it will be. Takes no mouse events, or the cell
 * would think the drag has left it.
 */
export function DropHintOverlay({ hint, label, count = 1 }: { hint: NonNullable<DropHint>; label: string; count?: number }) {
  const { t } = useI18n();
  const plural = usePlural();
  const Icon = ICONS[hint];
  const between = hint === 'before' || hint === 'after';
  const color = hint === 'replace' || hint === 'swap' ? 'warning.dark' : hint === 'noRoom' ? 'grey.700' : 'primary.main';
  // A photo without a letter from the map has no name on the sheet.
  const named = (hint === 'swap' || hint === 'replace') && label !== '';
  const text = named ? t(`dropHint.${hint}Named`, { label }) : t(`dropHint.${hint}`);
  return (
    <Box
      data-testid="drop-hint"
      data-hint={hint}
      sx={{
        position: 'absolute', inset: 0, zIndex: 3, pointerEvents: 'none',
        display: 'flex', alignItems: 'center', justifyContent: 'center', p: 0.5,
        ...(between ? {} : { border: '4px solid', borderColor: color, bgcolor: 'rgba(255, 255, 255, 0.35)' }),
      }}
    >
      {between && (
        <Box sx={{ position: 'absolute', top: 0, bottom: 0, width: 8, bgcolor: color, [hint === 'before' ? 'left' : 'right']: 0 }} />
      )}
      <Box sx={{
        display: 'flex', alignItems: 'center', gap: 0.5, px: 1, py: 0.5, borderRadius: 1, maxWidth: '100%',
        bgcolor: color, color: 'common.white', fontSize: { xs: '0.7rem', sm: '0.875rem' }, fontWeight: 700, textAlign: 'center',
      }}>
        <Icon aria-hidden sx={{ fontSize: 18, flexShrink: 0 }} />
        <span>{text}{count > 1 && ` · ${plural('selection.photos', count)}`}</span>
      </Box>
    </Box>
  );
}
