import { Box } from '@mui/material';

/** A small picture of an empty sheet, so that it is clear what the photos will go into. */
export function SheetPreview({ cells, columns, ratio, active = false }: { cells: number; columns: number; ratio: number; active?: boolean }) {
  return (
    <Box
      aria-hidden
      data-testid="sheet-preview"
      sx={{
        display: 'grid', gridTemplateColumns: `repeat(${columns}, 1fr)`, gap: '4px', p: '8px', flexShrink: 0,
        width: columns > 2 ? 156 : 112, bgcolor: 'common.white', borderRadius: 1,
        border: '1px solid', borderColor: active ? 'primary.main' : 'grey.400', boxShadow: 1,
      }}
    >
      {Array.from({ length: cells }, (_, i) => (
        <Box key={i} sx={{ aspectRatio: `${ratio}`, borderRadius: '2px', bgcolor: active ? 'primary.light' : 'grey.200' }} />
      ))}
    </Box>
  );
}
