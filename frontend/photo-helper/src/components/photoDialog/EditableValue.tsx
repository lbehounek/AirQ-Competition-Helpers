import { useState } from 'react';
import { Box, InputBase, Tooltip } from '@mui/material';
import { useI18n } from '../../contexts/I18nContext';

interface EditableValueProps {
  value: number;
  min: number;
  max: number;
  /** The value as a person reads it, `+12` or `120%`. */
  format: (value: number) => string;
  /** The value from typed text, or null when there is no number in it. */
  parse: (text: string) => number | null;
  /** A typed value, already kept between `min` and `max`. */
  onChange: (value: number) => void;
  /** What the value belongs to, for a screen reader. */
  label: string;
  disabled?: boolean;
}

/** Both states have the same box, so that a click on the number moves nothing around it. */
const BOX = {
  width: 56, height: 26, borderRadius: 1, fontSize: '0.8125rem', fontWeight: 600,
  color: 'primary.main', fontVariantNumeric: 'tabular-nums',
} as const;

/** The number next to a slider. A click turns it into a field: Enter or leaving it accepts, Escape does not. */
export function EditableValue({ value, min, max, format, parse, onChange, label, disabled }: EditableValueProps) {
  const { t } = useI18n();
  /** The text being typed, null = only shown. */
  const [text, setText] = useState<string | null>(null);

  const accept = () => {
    const typed = text === null ? null : parse(text);
    if (typed !== null) onChange(Math.max(min, Math.min(max, typed)));
    setText(null);
  };

  if (text !== null) {
    return (
      <InputBase
        value={text}
        autoFocus
        onFocus={event => event.target.select()}
        onChange={event => setText(event.target.value)}
        onBlur={accept}
        onKeyDown={event => {
          if (event.key === 'Enter') accept();
          if (event.key !== 'Escape') return;
          // Only the field is left; the dialog would close with all of the work in view.
          event.stopPropagation();
          setText(null);
        }}
        slotProps={{ input: { 'aria-label': label, style: { textAlign: 'center', padding: 0 } } }}
        sx={{ ...BOX, border: 1, borderColor: 'primary.main' }}
      />
    );
  }
  return (
    <Tooltip title={t('controls.typeValue')}>
      <Box
        component="button"
        type="button"
        disabled={disabled}
        onClick={() => setText(format(value))}
        data-testid="edit-value"
        sx={{
          ...BOX, p: 0, border: 1, borderColor: 'transparent', bgcolor: 'transparent', cursor: 'text', fontFamily: 'inherit',
          '&:hover, &:focus-visible': { borderColor: 'primary.main' },
          '&:disabled': { color: 'text.disabled', borderColor: 'transparent', cursor: 'default' },
        }}
      >
        {format(value)}
      </Box>
    </Tooltip>
  );
}
