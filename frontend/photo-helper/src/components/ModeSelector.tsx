import { Route, TurnRight } from '@mui/icons-material';
import { useI18n } from '../contexts/I18nContext';
import { usePointWords } from '../hooks/usePointWords';
import type { ApiPhotoSession } from '../types/api';
import { SegmentedControl } from './toolbar/SegmentedControl';

type Mode = ApiPhotoSession['mode'];

/** Which photos are on the sheets: those of the track, or those of the turning points. */
export function ModeSelector({ currentMode, onModeChange }: { currentMode: Mode; onModeChange: (mode: Mode) => void }) {
  const { t } = useI18n();
  const { names } = usePointWords();
  return (
    <SegmentedControl<Mode>
      label={t('mode.title')}
      value={currentMode}
      onChange={onModeChange}
      options={[
        { value: 'track', label: t('mode.track.name'), title: t('mode.track.description'), icon: <Route /> },
        { value: 'turningpoint', label: t('mode.turningpoint.name'), title: t('mode.turningpoint.description', names), icon: <TurnRight /> },
      ]}
    />
  );
}
