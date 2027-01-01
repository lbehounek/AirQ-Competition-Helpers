import { useAspectRatio, ASPECT_RATIO_OPTIONS } from '../contexts/AspectRatioContext';
import { useI18n } from '../contexts/I18nContext';
import { SegmentedControl } from './toolbar/SegmentedControl';
import { RatioFrame } from './toolbar/settingIcons';

/** Shape of every photo on the sheets. */
export function AspectRatioSelector() {
  const { currentRatio, setAspectRatio } = useAspectRatio();
  const { t } = useI18n();
  return (
    <SegmentedControl<string>
      fullWidth
      label={t('photoFormat.title')}
      value={currentRatio.id}
      onChange={(id) => {
        const option = ASPECT_RATIO_OPTIONS.find(o => o.id === id);
        if (option) setAspectRatio(option);
      }}
      options={ASPECT_RATIO_OPTIONS.map(option => ({
        value: option.id,
        label: option.id,
        title: t(`photoFormat.aspectRatios.${option.id}.description`),
        icon: <RatioFrame ratio={option.ratio} />,
      }))}
    />
  );
}
