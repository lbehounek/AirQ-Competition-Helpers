import { Box } from '@mui/material';
import { AddPhotoAlternate, Block, Input, SwapHoriz } from '@mui/icons-material';
import { useI18n } from '../../contexts/I18nContext';
import type { DropHint } from '../../utils/dropHint';

const ICONS = { replace: SwapHoriz, place: Input, before: Input, after: Input, toEnd: Input, notHere: Block, files: AddPhotoAlternate };

/**
 * What will happen when the photo is dropped on this cell: words and an icon, for a place
 * between two photos also a line where it will be. Takes no mouse events, or the cell
 * would think the drag has left it.
 */
export function DropHintOverlay({ hint, label }: { hint: NonNullable<DropHint>; label: string }) {
  const { t } = useI18n();
  const Icon = ICONS[hint];
  const between = hint === 'before' || hint === 'after';
  const color = hint === 'replace' ? 'warning.dark' : hint === 'notHere' ? 'grey.700' : 'primary.main';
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
        {t(`dropHint.${hint}`, { label })}
      </Box>
    </Box>
  );
}
