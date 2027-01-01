import { useId } from 'react';
import { Typography } from '@mui/material';
import { LockOutlined } from '@mui/icons-material';
import { useLabeling, LABELING_OPTIONS, type LabelingOption } from '../contexts/LabelingContext';
import { useI18n } from '../contexts/I18nContext';
import { SegmentedControl } from './toolbar/SegmentedControl';
import { GlyphIcon } from './toolbar/settingIcons';

interface LabelingSelectorProps {
  /**
   * Set while the letters come from the map: the choice is shown as this one and
   * cannot be changed, with the reason next to it.
   */
  lockedTo?: LabelingOption['id'];
}

/** Letters or numbers on the photos of the track. */
export function LabelingSelector({ lockedTo }: LabelingSelectorProps) {
  const { currentLabeling, setLabeling } = useLabeling();
  const { t } = useI18n();
  const reasonId = useId();
  return (
    <>
      <SegmentedControl
        fullWidth
        label={t('photoLabels.title')}
        value={lockedTo ?? currentLabeling.id}
        disabled={Boolean(lockedTo)}
        describedBy={lockedTo && reasonId}
        onChange={(id) => {
          const option = LABELING_OPTIONS.find(o => o.id === id);
          if (option) setLabeling(option);
        }}
        options={LABELING_OPTIONS.map(option => ({
          value: option.id,
          label: t(`photoLabels.types.${option.id}.name`),
          title: t(`photoLabels.types.${option.id}.description`),
          icon: <GlyphIcon>{option.id === 'letters' ? 'Aa' : '12'}</GlyphIcon>,
        }))}
      />
      {lockedTo && (
        <Typography
          id={reasonId}
          variant="caption"
          sx={{ mt: 0.5, color: 'text.secondary', display: 'flex', alignItems: 'center', gap: 0.5 }}
        >
          <LockOutlined aria-hidden sx={{ fontSize: 14 }} />
          {t('photoLabels.fromMap')}
        </Typography>
      )}
    </>
  );
}
