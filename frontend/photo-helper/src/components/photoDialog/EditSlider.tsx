import { useRef, type ReactNode } from 'react';
import { Box, Button, IconButton, Slider, Tooltip, Typography } from '@mui/material';
import { Add, DoneAll, Remove, RestartAlt } from '@mui/icons-material';
import { useI18n } from '../../contexts/I18nContext';
import { EditableValue } from './EditableValue';

interface EditSliderProps {
  icon: ReactNode;
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  format: (value: number) => string;
  parse: (text: string) => number | null;
  /** Live value on every tick of the interaction (preview only). */
  onChange: (value: number) => void;
  /** Final value of the interaction, the one to save. */
  onCommit: (value: number) => void;
  /** The small button that takes this one value back; `resetLabel` says of what. */
  onReset?: () => void;
  resetLabel?: string;
  /** Absent = the value cannot be given to the other photos. */
  onApplyToAll?: (value: number) => void;
  /** Colours of the track where they mean something, as with white balance. */
  trackColors?: string;
  disabled?: boolean;
  children?: ReactNode;
}

/**
 * One value of the photo: its name, "use on all" and "take back" on one line, the slider
 * with − / + and the number below it.
 *
 * The mouse wheel does nothing here on purpose. The controls are in a column that
 * scrolls, and a wheel over a slider would change the photo while the user only wants to
 * get further down.
 */
export function EditSlider({
  icon, label, value, min, max, step, format, parse, onChange, onCommit, onReset, resetLabel, onApplyToAll,
  trackColors, disabled = false, children,
}: EditSliderProps) {
  const { t } = useI18n();

  /**
   * Whether the CURRENT pointer/keyboard interaction actually moved the value.
   *
   * WHY a flag and not a comparison: MUI fires `onChangeCommitted` on every handled key,
   * including at the bounds, where it suppressed `onChange`, and after a pointer release
   * the parent has already re-rendered with the PREVIEWED value, so `newValue === value`
   * is true for a real change too. Only "did onChange fire during this gesture?"
   * distinguishes the two.
   */
  const dirtyRef = useRef(false);

  /** A value set at once (− / +, typed): preview and commit together, nothing at a bound. */
  const setNow = (next: number) => {
    const kept = Math.max(min, Math.min(max, next));
    if (kept === value) return;
    onChange(kept);
    onCommit(kept);
  };
  const stepButton = (direction: -1 | 1) => (
    <IconButton
      size="small"
      onClick={() => setNow(value + direction * step)}
      disabled={disabled || (direction < 0 ? value <= min : value >= max)}
      aria-label={t(direction < 0 ? 'controls.less' : 'controls.more', { what: label })}
      sx={{ p: 0.375 }}
    >
      {direction < 0 ? <Remove fontSize="small" /> : <Add fontSize="small" />}
    </IconButton>
  );

  return (
    <Box>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, minHeight: 30, color: disabled ? 'text.disabled' : 'text.primary' }}>
        <Box component="span" aria-hidden sx={{ display: 'flex', color: disabled ? 'inherit' : 'text.secondary', '& svg': { fontSize: 19 } }}>{icon}</Box>
        <Typography variant="body2" sx={{ flex: 1, minWidth: 0, fontWeight: 500 }}>{label}</Typography>
        {onApplyToAll && (
          <Button
            size="small"
            startIcon={<DoneAll />}
            onClick={() => onApplyToAll(value)}
            disabled={disabled}
            sx={{ fontSize: '0.75rem', py: 0.25, px: 0.75, minWidth: 0, textTransform: 'none', whiteSpace: 'nowrap', '& .MuiButton-startIcon': { mr: 0.5 } }}
          >
            {t('controls.applyToAll')}
          </Button>
        )}
        {onReset && resetLabel && (
          <Tooltip title={resetLabel}>
            {/* The span keeps the tooltip working while the button is disabled. */}
            <span>
              <IconButton size="small" onClick={onReset} disabled={disabled} aria-label={resetLabel} sx={{ p: 0.375 }}>
                <RestartAlt fontSize="small" />
              </IconButton>
            </span>
          </Tooltip>
        )}
      </Box>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
        {stepButton(-1)}
        <Slider
          value={value}
          onChange={(_, next) => { dirtyRef.current = true; onChange(next as number); }}
          onChangeCommitted={(_, next) => {
            // Nothing moved during this gesture (a key press at the bound, or a click that
            // landed on the current value): nothing to save.
            if (!dirtyRef.current) return;
            dirtyRef.current = false;
            onCommit(next as number);
          }}
          min={min}
          max={max}
          step={step}
          size="small"
          disabled={disabled}
          aria-label={label}
          getAriaValueText={format}
          sx={{ flex: 1, mx: 0.75, minWidth: 0, ...(trackColors && { '& .MuiSlider-track': { background: trackColors, border: 0 } }) }}
        />
        {stepButton(1)}
        <EditableValue value={value} min={min} max={max} format={format} parse={parse} onChange={setNow} label={label} disabled={disabled} />
      </Box>
      {children}
    </Box>
  );
}
