import { Box, IconButton } from '@mui/material';
import { CheckCircle, RadioButtonUnchecked } from '@mui/icons-material';
import { useI18n } from '../../contexts/I18nContext';
import { useSelection } from '../../contexts/SelectionContext';

/**
 * The circle in the corner of a photo, empty or ticked, and the frame of a selected one.
 * It selects on a click without any key. With a mouse it shows over the photo only, and
 * always while selecting; the parent makes that so by the class `select-mark`.
 *
 * Out of the Tab order: on the photo itself Ctrl+Space does the same, and one more stop on
 * every photo would double the way through a sheet.
 */
export function SelectMark({ id, name }: { id: string; name: string }) {
  const { t } = useI18n();
  const { ids, isPicking, toggle } = useSelection();
  const isSelected = ids.has(id);
  const Icon = isSelected ? CheckCircle : RadioButtonUnchecked;
  return (
    <>
      {isSelected && (
        <Box aria-hidden sx={{ position: 'absolute', inset: 0, zIndex: 1, pointerEvents: 'none', border: '4px solid', borderColor: 'primary.main', bgcolor: 'rgba(25, 118, 210, 0.18)' }} />
      )}
      <IconButton
        className="select-mark"
        tabIndex={-1}
        size="small"
        aria-label={t(isSelected ? 'selection.unselectPhoto' : 'selection.selectPhoto', { name })}
        // The photo under it would take the click as its own.
        onClick={(e) => { e.stopPropagation(); toggle(id); }}
        sx={{
          position: 'absolute', zIndex: 2, top: { xs: 2, sm: 8 }, left: { xs: 2, sm: 8 }, p: 0.25,
          color: 'common.white', bgcolor: isSelected ? 'primary.main' : 'rgba(26, 32, 44, 0.55)',
          opacity: isPicking ? 1 : 0, transition: 'opacity 0.15s ease',
          // A finger cannot hover, and an unseen button must not take its tap.
          pointerEvents: isPicking ? 'auto' : 'none',
          '@media (hover: hover)': { pointerEvents: 'auto' },
          '&:hover': { bgcolor: isSelected ? 'primary.dark' : 'rgba(26, 32, 44, 0.85)' },
        }}
      >
        <Icon sx={{ fontSize: { xs: 20, sm: 24 } }} />
      </IconButton>
    </>
  );
}
