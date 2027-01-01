import type { ReactNode } from 'react';
import { Box, Paper } from '@mui/material';

/** The white card one sheet lies on, with its heading. */
export function SheetCard({ heading, children }: { heading: ReactNode; children: ReactNode }) {
  return (
    <Paper elevation={2} sx={{ p: { xs: 1.5, sm: 3 }, borderRadius: 3, border: '1px solid', borderColor: 'primary.light' }}>
      <Box sx={{ mb: 2 }}>{heading}</Box>
      {children}
    </Paper>
  );
}
