import type { ReactNode } from 'react';
import { ToggleButton, ToggleButtonGroup } from '@mui/material';

export interface Segment<V extends string> {
  value: V;
  label: string;
  icon: ReactNode;
  /** A longer explanation for the mouse. */
  title?: string;
}

interface SegmentedControlProps<V extends string> {
  /** What is chosen; read out as the name of the group. */
  label: string;
  value: V;
  options: readonly Segment<V>[];
  onChange: (value: V) => void;
  disabled?: boolean;
  /** Id of a text that explains the choice, such as why it is locked. */
  describedBy?: string;
  /** Every option gets the same share of the whole width. */
  fullWidth?: boolean;
}

/**
 * One choice out of a few, all of them visible. The only look of a choice in the editor:
 * there used to be two, a gradient here and a pale blue there, and nobody could tell a
 * chosen option from a button (2026-12-31).
 *
 * The chosen one differs by more than the colour: `aria-pressed` for a screen reader, and
 * a filled background that holds its contrast in greyscale.
 */
export function SegmentedControl<V extends string>({
  label, value, options, onChange, disabled = false, describedBy, fullWidth = false,
}: SegmentedControlProps<V>) {
  return (
    <ToggleButtonGroup
      exclusive
      size="small"
      value={value}
      disabled={disabled}
      fullWidth={fullWidth}
      aria-label={label}
      aria-describedby={describedBy}
      // A click on the chosen one sends null; something always has to be chosen.
      onChange={(_event, next: V | null) => { if (next && next !== value) onChange(next); }}
      sx={{
        maxWidth: '100%',
        '& .MuiToggleButton-root': {
          minHeight: 36, px: 1.25, py: 0.5, gap: 0.75, lineHeight: 1.2, fontSize: '0.8rem', fontWeight: 600,
          textTransform: 'none', color: 'primary.dark', borderColor: 'primary.light',
          '& svg': { fontSize: 18 },
          '&:hover': { bgcolor: 'rgba(25, 118, 210, 0.08)' },
          '&.Mui-focusVisible': { outline: '3px solid', outlineColor: 'secondary.main', outlineOffset: '-3px' },
          '&.Mui-selected, &.Mui-selected:hover': { bgcolor: 'primary.main', color: 'primary.contrastText' },
          '&.Mui-disabled': { color: 'text.secondary', borderColor: 'grey.300' },
          '&.Mui-selected.Mui-disabled': { bgcolor: 'grey.600', color: 'common.white' },
        },
      }}
    >
      {options.map(option => (
        <ToggleButton key={option.value} value={option.value} title={option.title}>
          {option.icon}
          {option.label}
        </ToggleButton>
      ))}
    </ToggleButtonGroup>
  );
}
