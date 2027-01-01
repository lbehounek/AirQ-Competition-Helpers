import { Box, Button, ToggleButton, ToggleButtonGroup } from '@mui/material';
import { DoneAll, NorthEast, NorthWest, SouthEast, SouthWest } from '@mui/icons-material';
import { useI18n } from '../../contexts/I18nContext';
import type { LabelPosition } from '../../utils/canvasStatePatch';

/** The corners in reading order, each with the arrow that points to it. */
const CORNERS = [
  ['top-left', NorthWest],
  ['top-right', NorthEast],
  ['bottom-left', SouthWest],
  ['bottom-right', SouthEast],
] as const;

interface LabelCornerProps {
  corner: LabelPosition;
  onChange: (corner: LabelPosition) => void;
  /** Absent = the corner cannot be given to the other photos. */
  onApplyToAll?: (corner: LabelPosition) => void;
}

/** Which corner of the photo the letter is printed in, and the button that gives it to all photos. */
export function LabelCorner({ corner, onChange, onApplyToAll }: LabelCornerProps) {
  const { t } = useI18n();
  return (
    <Box>
      <ToggleButtonGroup
        exclusive
        fullWidth
        size="small"
        color="primary"
        value={corner}
        // Null = the pressed button of the group was pressed again; the letter has to be somewhere.
        onChange={(_, next: LabelPosition | null) => { if (next) onChange(next); }}
        aria-label={t('controls.labelPosition')}
      >
        {CORNERS.map(([value, Icon]) => (
          <ToggleButton key={value} value={value} aria-label={t(`controls.corner.${value}`)} title={t(`controls.corner.${value}`)}>
            <Icon fontSize="small" />
          </ToggleButton>
        ))}
      </ToggleButtonGroup>
      {onApplyToAll && (
        <Button
          size="small"
          fullWidth
          startIcon={<DoneAll />}
          onClick={() => onApplyToAll(corner)}
          sx={{ mt: 0.5, fontSize: '0.75rem', textTransform: 'none' }}
        >
          {t('controls.syncLabelToAll')}
        </Button>
      )}
    </Box>
  );
}
