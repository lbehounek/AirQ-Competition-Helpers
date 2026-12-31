import { Box } from '@mui/material';

/**
 * A frame with the sides really in this ratio. The camera and monitor icons used before
 * were the same for 4:3 and 3:2 and said nothing about the shape (2026-12-31).
 */
export function RatioFrame({ ratio }: { ratio: number }) {
  const height = 13;
  return (
    <Box
      component="span"
      aria-hidden
      data-icon="ratio"
      sx={{ display: 'inline-block', height, width: Math.round(height * ratio), border: '2px solid currentColor', borderRadius: '2px', flexShrink: 0 }}
    />
  );
}

/** Two characters as an icon: "Aa" for letters, "12" for numbers. There is no such icon in MUI. */
export function GlyphIcon({ children }: { children: string }) {
  return (
    <Box
      component="span"
      aria-hidden
      data-icon="glyph"
      sx={{ fontFamily: 'Georgia, "Times New Roman", serif', fontWeight: 700, fontSize: 15, lineHeight: 1, flexShrink: 0 }}
    >
      {children}
    </Box>
  );
}

/** A small sheet with its cells, `columns` × `rows`. */
export function SheetIcon({ columns, rows }: { columns: number; rows: number }) {
  // Three by three is the sheet on its side.
  const isWide = columns >= rows;
  const [width, height] = isWide ? [20, 15] : [15, 20];
  const lines = [
    ...Array.from({ length: columns - 1 }, (_, i) => `M${((i + 1) * width) / columns} 1V${height - 1}`),
    ...Array.from({ length: rows - 1 }, (_, i) => `M1 ${((i + 1) * height) / rows}H${width - 1}`),
  ].join('');
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden focusable="false" style={{ flexShrink: 0 }}>
      <rect x="1" y="1" width={width - 2} height={height - 2} rx="1.5" fill="none" stroke="currentColor" strokeWidth="2" />
      <path d={lines} stroke="currentColor" strokeWidth="1" />
    </svg>
  );
}
