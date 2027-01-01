import { Box, Button, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';
import { Circle, DeleteOutlined, RadioButtonUnchecked, TouchApp, ZoomOutMap } from '@mui/icons-material';
import { useI18n } from '../../contexts/I18nContext';
import type { CanvasState } from '../../utils/canvasStatePatch';
import { EditSlider } from './EditSlider';
import { parseNumber } from './editValues';

type PhotoCircle = NonNullable<CanvasState['circle']>;

/** The colours of a circle; the hex is only for the dot on the button. */
const COLORS = [['white', '#ffffff'], ['red', '#e53935'], ['yellow', '#ffc107']] as const;

interface CircleControlsProps {
  circle: PhotoCircle | null;
  /** The next click on the photo places the circle. */
  placing: boolean;
  onAdd: () => void;
  onRadius: { onChange: (radius: number) => void; onCommit: (radius: number) => void };
  onColor: (color: PhotoCircle['color']) => void;
  onRemove: () => void;
}

/**
 * A circle that marks a place on the photo. It is moved on the photo itself, so here are
 * only its size and colour.
 */
export function CircleControls({ circle, placing, onAdd, onRadius, onColor, onRemove }: CircleControlsProps) {
  const { t } = useI18n();
  if (!circle) {
    return (
      <>
        <Button variant={placing ? 'contained' : 'outlined'} disableElevation size="small" fullWidth startIcon={<RadioButtonUnchecked />} onClick={onAdd} sx={{ textTransform: 'none' }}>
          {t('controls.circleMode.add')}
        </Button>
        {placing && (
          <Box role="status" sx={{ display: 'flex', gap: 0.75, alignItems: 'center', mt: 0.75, color: 'text.secondary' }}>
            <TouchApp fontSize="small" />
            <Typography variant="caption">{t('controls.circleMode.clickToPlace')}</Typography>
          </Box>
        )}
      </>
    );
  }
  return (
    <Box sx={{ display: 'grid', gap: 1 }}>
      <EditSlider
        icon={<ZoomOutMap />}
        label={t('controls.circleMode.radius')}
        value={circle.radius}
        min={10}
        max={100}
        step={5}
        format={String}
        parse={parseNumber}
        {...onRadius}
      />
      <ToggleButtonGroup
        exclusive
        fullWidth
        size="small"
        color="primary"
        value={circle.color}
        onChange={(_, color: PhotoCircle['color'] | null) => { if (color) onColor(color); }}
        aria-label={t('controls.circleMode.color')}
      >
        {COLORS.map(([color, dot]) => (
          <ToggleButton key={color} value={color} sx={{ gap: 0.5, py: 0.5, textTransform: 'none', fontSize: '0.75rem' }}>
            {/* The rim keeps the white dot visible on the white button. */}
            <Circle sx={{ fontSize: 16, color: dot, stroke: '#757575', strokeWidth: 1.5 }} />
            {t(`controls.circleMode.${color}`)}
          </ToggleButton>
        ))}
      </ToggleButtonGroup>
      <Button size="small" fullWidth startIcon={<DeleteOutlined />} onClick={onRemove} sx={{ textTransform: 'none' }}>
        {t('controls.circleMode.removeCircle')}
      </Button>
    </Box>
  );
}
