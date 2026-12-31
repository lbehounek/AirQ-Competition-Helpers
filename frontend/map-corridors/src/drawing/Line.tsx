import type { ReactElement, ReactNode } from 'react'
import { Stack, Typography } from '@mui/material'

/** One line under a row of the list: an icon and a short text. */
export function Line({ icon, color, children }: { icon: ReactElement; color: string; children: ReactNode }) {
  return (
    <Stack direction="row" spacing={0.75} sx={{ alignItems: 'flex-start', color, my: 0.25, '& svg': { fontSize: 19, flexShrink: 0 } }}>
      {icon}<Typography variant="body2" sx={{ color: 'inherit', lineHeight: 1.4, minWidth: 0, overflowWrap: 'anywhere' }}>{children}</Typography>
    </Stack>
  )
}
