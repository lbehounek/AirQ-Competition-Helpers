import { useLayoutMode } from '../contexts/LayoutModeContext';
import { useI18n } from '../contexts/I18nContext';
import { TRACK_PORTRAIT_PER_SET } from '../utils/getGridCapacity';
import { SegmentedControl } from './toolbar/SegmentedControl';
import { SheetIcon } from './toolbar/settingIcons';

interface LayoutModeSelectorProps {
  /**
   * Photos one set takes in portrait. 9 for precision turning points, whose tenth
   * cell does not exist in either layout; 10 everywhere else.
   */
  portraitMax?: number;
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
export function LayoutModeSelector({ portraitMax = TRACK_PORTRAIT_PER_SET, onModeChangeComplete }: LayoutModeSelectorProps) {
  const { layoutMode, setLayoutMode } = useLayoutMode();
  const { t } = useI18n();
  return (
    <SegmentedControl
      fullWidth
      label={t('layout.title')}
      value={layoutMode}
      onChange={(next) => {
        setLayoutMode(next);
        onModeChangeComplete?.(next);
      }}
      options={[
        {
          value: 'landscape', icon: <SheetIcon columns={3} rows={3} />, title: t('layout.landscape.tooltip'),
          label: `${t('layout.landscape.name')} ${t('layout.landscape.short')}`,
        },
        {
          value: 'portrait', icon: <SheetIcon columns={2} rows={5} />, title: t('layout.portrait.tooltip', { count: portraitMax }),
          label: `${t('layout.portrait.name')} ${t('layout.portrait.short')}`,
        },
      ]}
    />
  );
}
