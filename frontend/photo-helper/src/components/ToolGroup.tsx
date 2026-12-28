import type { ReactNode } from 'react';
import { Box, Typography } from '@mui/material';

interface ToolGroupProps {
  /** What the controls set; read out as the name of the group. */
  label: string;
  /** For buttons that say what they do by themselves. The label is then only read out. */
  labelHidden?: boolean;
  /** Target of a guided tour step (`data-tour`). */
  tour?: string;
  children: ReactNode;
}

/**
 * One labelled group of controls in the tools row.
 *
 * It wraps inside as well as between the groups: at 320 px a label and its
 * buttons do not fit next to each other, and nothing may stick out of the page.
 */
export function ToolGroup({ label, labelHidden = false, tour, children }: ToolGroupProps) {
  return (
    <Box
      role="group"
      aria-label={label}
      data-tour={tour}
      sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', columnGap: 1, rowGap: 0.5, minWidth: 0, maxWidth: '100%' }}
    >
      {!labelHidden && (
        <Typography variant="body2" component="span" sx={{ color: 'text.secondary', fontWeight: 500, fontSize: '0.8rem' }}>
          {label}
        </Typography>
      )}
      {children}
    </Box>
  );
}
