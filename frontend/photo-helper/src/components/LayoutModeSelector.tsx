import React from 'react';
import {
  ToggleButtonGroup,
  ToggleButton,
  Tooltip,
  Box,
  Typography
} from '@mui/material';
import { CropLandscape, CropPortrait } from '@mui/icons-material';
import { useLayoutMode } from '../contexts/LayoutModeContext';
import { useI18n } from '../contexts/I18nContext';
import { TRACK_PORTRAIT_PER_SET } from '../utils/getGridCapacity';

interface LayoutModeSelectorProps {
  compact?: boolean;
  /**
   * Photos one set takes in portrait. 9 for precision turning points, whose tenth
   * cell does not exist in either layout; 10 everywhere else.
   */
  portraitMax?: number;
  // NB: there is no `onModeChangeStart` counterpart to `onModeChangeComplete`.
  // The switch is synchronous, so no consumer ever had a use for a "starting"
  // notification and none was wired up.
  onModeChangeComplete?: (newMode: 'landscape' | 'portrait') => void;
}

/**
 * Portrait / landscape switch.
 *
 * It switches without asking: ten photos are shown and printed whole in landscape
 * too, as 5×2 (`gridShapeFor`, `pdfLandscapeGrid`). It used to warn that the tenth
 * photo would be hidden, which was no longer true (2026-12-29). Photos that really
 * have no cell are reported by `findOverfilledSets` in either layout.
 */
export const LayoutModeSelector: React.FC<LayoutModeSelectorProps> = ({
  compact = false,
  portraitMax = TRACK_PORTRAIT_PER_SET,
  onModeChangeComplete
}) => {
  const { layoutMode, setLayoutMode } = useLayoutMode();
  const { t } = useI18n();

  /** Apply the clicked layout; a click on the active one deselects and is ignored. */
  const handleModeChange = (_event: React.MouseEvent<HTMLElement>, newMode: 'landscape' | 'portrait' | null) => {
    if (!newMode || newMode === layoutMode) return;
    setLayoutMode(newMode);
    onModeChangeComplete?.(newMode);
  };

  if (compact) {
    return (
      <ToggleButtonGroup
        color="primary"
        value={layoutMode}
        exclusive
        onChange={handleModeChange}
        size="small"
        sx={{
          minHeight: 28,
          '& .MuiToggleButton-root': {
            px: 1.25,
            py: 0.4,
            fontSize: '0.72rem',
            textTransform: 'none',
            gap: 0.5,
            '& .MuiSvgIcon-root': {
              fontSize: '1rem'
            }
          }
        }}
      >
        <ToggleButton value="landscape">
          <Tooltip title={t('layout.landscape.tooltip')} arrow placement="bottom">
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
              <CropLandscape fontSize="small" />
              <span>{t('layout.landscape.name')} {t('layout.landscape.short')}</span>
            </Box>
          </Tooltip>
        </ToggleButton>
        <ToggleButton value="portrait">
          <Tooltip title={t('layout.portrait.tooltip', { count: portraitMax })} arrow placement="bottom">
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
              <CropPortrait fontSize="small" />
              <span>{t('layout.portrait.name')} {t('layout.portrait.short')}</span>
            </Box>
          </Tooltip>
        </ToggleButton>
      </ToggleButtonGroup>
    );
  }

  // Full size version
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
      <Typography variant="subtitle2" sx={{
        color: "text.secondary"
      }}>
        {t('layout.title')}
      </Typography>
      <ToggleButtonGroup
        value={layoutMode}
        exclusive
        onChange={handleModeChange}
        size="medium"
        fullWidth
        sx={{
          '& .MuiToggleButton-root': {
            px: 2,
            py: 1,
            display: 'flex',
            flexDirection: 'column',
            gap: 0.5
          }
        }}
      >
        <ToggleButton value="landscape">
          <CropLandscape />
          <Typography variant="caption">{t('layout.landscape.name')}</Typography>
          <Typography variant="caption" sx={{
            color: "text.secondary"
          }}>
            {t('layout.landscape.description')}
          </Typography>
        </ToggleButton>
        <ToggleButton value="portrait">
          <CropPortrait />
          <Typography variant="caption">{t('layout.portrait.name')}</Typography>
          <Typography variant="caption" sx={{
            color: "text.secondary"
          }}>
            {t('layout.portrait.description', { count: portraitMax })}
          </Typography>
        </ToggleButton>
      </ToggleButtonGroup>
    </Box>
  );
};
