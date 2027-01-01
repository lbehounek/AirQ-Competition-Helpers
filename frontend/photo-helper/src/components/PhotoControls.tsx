import type { ReactNode } from 'react';
import { Box, Button, Divider, IconButton, ToggleButton, ToggleButtonGroup, Tooltip, Typography } from '@mui/material';
import {
  AutoAwesome, BlurOn, Brightness4, ColorLens, Contrast, DeviceThermostat, InvertColors, Label,
  RadioButtonUnchecked, RestartAlt, Tune, Visibility, ZoomIn,
} from '@mui/icons-material';
import { useI18n } from '../contexts/I18nContext';
import type { CanvasSetting, CanvasState, LabelPosition } from '../utils/canvasStatePatch';
import { CircleControls } from './photoDialog/CircleControls';
import { EditSlider } from './photoDialog/EditSlider';
import { LabelCorner } from './photoDialog/LabelCorner';
import { asPercent, asSigned, parseNumber, parsePercent } from './photoDialog/editValues';

type CanvasDelta = Partial<CanvasState>;

/** What a photo looks like before any edit; "take everything back" returns to it. */
const UNEDITED: CanvasState = {
  position: { x: 0, y: 0 },
  scale: 1,
  brightness: 0,
  contrast: 1,
  sharpness: 0,
  whiteBalance: { temperature: 0, tint: 0, auto: false },
  labelPosition: 'bottom-left',
  circle: null, // Explicit, so that the removal reaches storage.
};

/** The zooms people use most; the slider covers the rest. */
const ZOOM_PRESETS = [1, 1.25, 1.5, 2, 2.5];

interface PhotoControlsProps {
  // Structural, so that any photo with a canvas state can be passed.
  photo: { canvasState: CanvasState };
  /**
   * Commit a canvas-state DELTA immediately: the discrete actions (reset, label corner,
   * circle colour/remove, auto white balance, quick zoom). A delta rather than a full
   * snapshot, so that it cannot take back a field changed elsewhere in the meantime.
   */
  onUpdate: (delta: CanvasDelta) => void;
  /** Live value while a slider moves; the caller updates only its own preview copy. */
  onPreview: (delta: CanvasDelta) => void;
  /** Final value of one slider interaction; the caller debounces these into one write. */
  onCommit: (delta: CanvasDelta) => void;
  showOriginal: boolean;
  onShowOriginal: (show: boolean) => void;
  /** The next click on the photo places a circle. */
  circleMode: boolean;
  onCircleMode: (on: boolean) => void;
  /** Give one value to every photo on the sheets. Absent = the buttons are not shown. */
  onApplyToAll?: (setting: CanvasSetting, value: number) => void;
  /** The same for the corner of the label: a name, not a number, so it has its own way. */
  onSyncLabelPositionToAll?: (position: LabelPosition) => void;
}

/** A named part of the column. */
function Section({ icon, title, action, children }: { icon: ReactNode; title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <Box component="section">
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, minHeight: 32, mb: 0.25 }}>
        <Box aria-hidden sx={{ display: 'flex', color: 'primary.main', '& svg': { fontSize: 20 } }}>{icon}</Box>
        <Typography component="h3" variant="body2" sx={{ flex: 1, fontWeight: 700 }}>{title}</Typography>
        {action}
      </Box>
      {children}
    </Box>
  );
}

/**
 * All controls of the photo dialog, in one column in the order of the work: where the
 * letter is, how much of the photo is seen, how it looks, a mark on it.
 *
 * Until 2026-12-31 they were in two panels beside and below the photo, which left little
 * room for the photo itself and cut off what was under it on a small laptop.
 */
export function PhotoControls({
  photo, onUpdate, onPreview, onCommit, showOriginal, onShowOriginal, circleMode, onCircleMode, onApplyToAll, onSyncLabelPositionToAll,
}: PhotoControlsProps) {
  const { t } = useI18n();
  const state = photo.canvasState;
  // Sessions from before these existed have neither.
  const sharpness = state.sharpness || 0;
  const whiteBalance = state.whiteBalance || UNEDITED.whiteBalance;
  const circle = state.circle || null;

  /** An edit made while the original is shown would not be visible, so show the edited photo first. */
  const ensureEdited = () => { if (showOriginal) onShowOriginal(false); };

  /** One discrete action: saved at once. */
  const setNow = (delta: CanvasDelta) => {
    ensureEdited();
    onUpdate(delta);
  };

  /**
   * Wire one slider to the preview/commit split. `build` turns its value into the
   * SMALLEST patch that says it. There is deliberately no "unchanged, skip" early-out:
   * once a preview has written the value, the commit that follows compares equal to the
   * photo's own state and the guard would swallow the only call that saves.
   */
  const slider = (build: (value: number) => CanvasDelta) => ({
    onChange: (value: number) => { ensureEdited(); onPreview(build(value)); },
    onCommit: (value: number) => onCommit(build(value)),
  });
  const applyToAll = (setting: CanvasSetting) => (onApplyToAll ? (value: number) => onApplyToAll(setting, value) : undefined);

  /** A manual change turns the automatic off, or it would be computed over again at once. */
  const withWhiteBalance = (part: Partial<CanvasState['whiteBalance']>): CanvasDelta =>
    ({ whiteBalance: { ...whiteBalance, auto: false, ...part } });

  /** A preset or the reset of the zoom; a click on what is already set writes nothing. */
  const zoomTo = (scale: number) => { if (Math.abs(scale - state.scale) >= 0.01) setNow({ scale }); };

  const resetPhoto = () => {
    setNow(UNEDITED);
    if (circleMode) onCircleMode(false);
  };

  return (
    <Box sx={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 1.5, p: 2 }}>
      <ToggleButtonGroup
        exclusive
        fullWidth
        size="small"
        color="primary"
        value={showOriginal}
        onChange={(_, original: boolean | null) => { if (original !== null) onShowOriginal(original); }}
        aria-label={t('controls.preview')}
      >
        <ToggleButton value={false} sx={{ gap: 0.75, textTransform: 'none', py: 0.5 }}>
          <Tune fontSize="small" />{t('controls.showEdited')}
        </ToggleButton>
        <ToggleButton value sx={{ gap: 0.75, textTransform: 'none', py: 0.5 }}>
          <Visibility fontSize="small" />{t('controls.showOriginal')}
        </ToggleButton>
      </ToggleButtonGroup>

      <Section icon={<Label />} title={t('controls.labelPosition')}>
        <LabelCorner
          corner={state.labelPosition}
          onChange={labelPosition => setNow({ labelPosition })}
          onApplyToAll={onSyncLabelPositionToAll}
        />
      </Section>
      <Divider />

      <Box sx={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 1 }}>
        <EditSlider
          icon={<ZoomIn />}
          label={t('controls.zoom')}
          // Under 100 % the photo would not fill its cell and white edges would be printed.
          value={Math.max(1, state.scale)}
          min={1}
          max={3}
          step={0.05}
          format={asPercent}
          parse={parsePercent}
          {...slider(scale => ({ scale: Math.max(1, scale) }))}
          onReset={() => zoomTo(1)}
          resetLabel={t('controls.resetZoom')}
        >
          <ToggleButtonGroup
            exclusive
            fullWidth
            size="small"
            color="primary"
            value={ZOOM_PRESETS.find(preset => Math.abs(preset - state.scale) < 0.01) ?? null}
            onChange={(_, scale: number | null) => { if (scale !== null) zoomTo(scale); }}
            aria-label={t('controls.zoom')}
          >
            {ZOOM_PRESETS.map(preset => (
              <ToggleButton key={preset} value={preset} sx={{ py: 0.25, fontSize: '0.75rem' }}>{asPercent(preset)}</ToggleButton>
            ))}
          </ToggleButtonGroup>
        </EditSlider>
        <EditSlider
          icon={<Brightness4 />}
          label={t('controls.brightness')}
          value={state.brightness}
          min={-100}
          max={100}
          step={1}
          format={asSigned}
          parse={parseNumber}
          {...slider(brightness => ({ brightness }))}
          onReset={() => setNow({ brightness: UNEDITED.brightness })}
          resetLabel={t('controls.resetBrightness')}
          onApplyToAll={applyToAll('brightness')}
        />
        <EditSlider
          icon={<Contrast />}
          label={t('controls.contrast')}
          value={state.contrast}
          min={0.5}
          max={2}
          step={0.01}
          format={asPercent}
          parse={parsePercent}
          {...slider(contrast => ({ contrast }))}
          onReset={() => setNow({ contrast: UNEDITED.contrast })}
          resetLabel={t('controls.resetContrast')}
          onApplyToAll={applyToAll('contrast')}
        />
        <EditSlider
          icon={<BlurOn />}
          label={t('controls.sharpness')}
          value={sharpness}
          min={0}
          max={100}
          step={5}
          format={String}
          parse={parseNumber}
          {...slider(value => ({ sharpness: value }))}
          onReset={() => setNow({ sharpness: UNEDITED.sharpness })}
          resetLabel={t('controls.resetSharpness')}
          onApplyToAll={applyToAll('sharpness')}
        />
      </Box>
      <Divider />

      <Section
        icon={<ColorLens />}
        title={t('controls.whiteBalance')}
        action={(
          <>
            <Tooltip title={t('controls.autoWhiteBalance')}>
              <Button
                size="small"
                startIcon={<AutoAwesome />}
                onClick={() => setNow(withWhiteBalance({ auto: true }))} // The editor computes the values.
                sx={{ textTransform: 'none', py: 0.25, minWidth: 0 }}
              >
                {t('controls.autoShort')}
              </Button>
            </Tooltip>
            <Tooltip title={t('controls.resetWhiteBalance')}>
              <IconButton size="small" onClick={() => setNow({ whiteBalance: UNEDITED.whiteBalance })} aria-label={t('controls.resetWhiteBalance')} sx={{ p: 0.375 }}>
                <RestartAlt fontSize="small" />
              </IconButton>
            </Tooltip>
          </>
        )}
      >
        <Box sx={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 1 }}>
          <EditSlider
            icon={<DeviceThermostat />}
            label={t('controls.temperature')}
            value={whiteBalance.temperature}
            min={-50}
            max={50}
            step={1}
            format={asSigned}
            parse={parseNumber}
            disabled={whiteBalance.auto}
            trackColors="linear-gradient(90deg, #4FC3F7 0%, #FFE082 100%)"
            {...slider(temperature => withWhiteBalance({ temperature }))}
            onReset={() => setNow(withWhiteBalance({ temperature: 0 }))}
            resetLabel={t('controls.resetTemperature')}
            onApplyToAll={applyToAll('whiteBalance.temperature')}
          />
          <EditSlider
            icon={<InvertColors />}
            label={t('controls.tint')}
            value={whiteBalance.tint}
            min={-50}
            max={50}
            step={1}
            format={asSigned}
            parse={parseNumber}
            disabled={whiteBalance.auto}
            trackColors="linear-gradient(90deg, #81C784 0%, #E91E63 100%)"
            {...slider(tint => withWhiteBalance({ tint }))}
            onReset={() => setNow(withWhiteBalance({ tint: 0 }))}
            resetLabel={t('controls.resetTint')}
            onApplyToAll={applyToAll('whiteBalance.tint')}
          />
        </Box>
      </Section>
      <Divider />

      <Section icon={<RadioButtonUnchecked />} title={t('controls.circleOverlay')}>
        <CircleControls
          circle={circle}
          placing={circleMode}
          onAdd={() => { ensureEdited(); onCircleMode(!circleMode); }}
          onRadius={slider(radius => (circle ? { circle: { ...circle, radius } } : {}))}
          onColor={color => { if (circle) setNow({ circle: { ...circle, color } }); }}
          onRemove={() => { setNow({ circle: null }); onCircleMode(false); }}
        />
      </Section>
      <Divider />

      {/* Quiet on purpose: the red button that was here looked like the way to save. */}
      <Button startIcon={<RestartAlt />} color="inherit" size="small" onClick={resetPhoto} sx={{ justifySelf: 'center', textTransform: 'none', color: 'text.secondary' }}>
        {t('controls.resetPhoto')}
      </Button>
    </Box>
  );
}
