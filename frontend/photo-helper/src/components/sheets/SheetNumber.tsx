import { Box } from '@mui/material';
import { KeyboardDoubleArrowRight } from '@mui/icons-material';

/** Icon of a button that sends photos to sheet 1 or 2. */
export const SheetNumber = ({ children }: { children: string }) => (
  <Box component="span" aria-hidden sx={{ display: 'flex', alignItems: 'center', fontSize: 13, fontWeight: 700 }}>
    <KeyboardDoubleArrowRight sx={{ fontSize: 16 }} />{children}
  </Box>
);
