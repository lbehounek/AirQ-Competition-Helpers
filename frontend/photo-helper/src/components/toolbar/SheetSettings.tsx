import { useState, type ReactNode } from 'react';
import { Box, Button, Popover, Typography } from '@mui/material';
import { AspectRatio, ExpandMore, LabelOutlined, Tune, ViewModule } from '@mui/icons-material';
import { useI18n } from '../../contexts/I18nContext';
import type { LabelingOption } from '../../contexts/LabelingContext';
import { AspectRatioSelector } from '../AspectRatioSelector';
import { LabelingSelector } from '../LabelingSelector';
import { LayoutModeSelector } from '../LayoutModeSelector';

export interface SheetSettingsProps {
  /** Photos one sheet takes in portrait, see `LayoutModeSelector`. */
  portraitMax: number;
  onLayoutChange: (layout: 'landscape' | 'portrait') => void;
  /**
   * Whether the user has a say in the labels. Not in precision, where the rules want
   * numbers, and not for turning points, which are SP, TP1, … FP: the switch was there
   * and did nothing (2026-12-31).
   */
  labelsChoice: boolean;
  /** The labels come from the map and only show here. */
  labelsLockedTo?: LabelingOption['id'];
}

/**
 * Orientation, shape of the photos and their labels, behind one button. They are set once
 * per competition, but took a second row of the bar all the time (2026-12-31).
 */
export function SheetSettings({ portraitMax, onLayoutChange, labelsChoice, labelsLockedTo }: SheetSettingsProps) {
  const { t } = useI18n();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const group = (icon: ReactNode, title: string, control: ReactNode) => (
    <Box>
      <Typography variant="body2" sx={{ display: 'flex', alignItems: 'center', gap: 0.75, mb: 0.75, fontWeight: 600, '& svg': { fontSize: 18, color: 'primary.main' } }}>
        {icon}{title}
      </Typography>
      {control}
    </Box>
  );
  return (
    <>
      <Button
        size="small"
        variant="outlined"
        startIcon={<Tune />}
        endIcon={<ExpandMore />}
        aria-haspopup="dialog"
        aria-expanded={anchor !== null}
        data-tour="layout"
        onClick={(e) => setAnchor(e.currentTarget)}
        sx={{ minHeight: 40, px: 1.5, py: 0.5, whiteSpace: 'nowrap', flexShrink: 0 }}
      >
        {t('sheetSettings.title')}
      </Button>
      <Popover
        open={anchor !== null}
        anchorEl={anchor}
        onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
        slotProps={{ paper: { role: 'dialog', 'aria-label': t('sheetSettings.title'), sx: { mt: 0.5, p: 2, width: 340, maxWidth: 'calc(100vw - 32px)' } } }}
      >
        <Box sx={{ display: 'grid', gap: 2 }}>
          {group(<ViewModule aria-hidden />, t('layout.title'), <LayoutModeSelector portraitMax={portraitMax} onModeChangeComplete={onLayoutChange} />)}
          {group(<AspectRatio aria-hidden />, t('photoFormat.title'), <AspectRatioSelector />)}
          {labelsChoice && group(<LabelOutlined aria-hidden />, t('photoLabels.title'), <LabelingSelector lockedTo={labelsLockedTo} />)}
        </Box>
      </Popover>
    </>
  );
}
