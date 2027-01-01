import { useMemo, type ReactNode } from 'react'
import { Box } from '@mui/material'
import { LocationOff, PhotoLibrary } from '@mui/icons-material'
import { useI18n } from '../contexts/I18nContext'
import { SheetHandle } from './sheet/SheetHandle'
import { mapLevel } from '../map/mapRoom'
import type { Sheet } from './sheet/useSheet'

/** An element that is there only for React; its children lie as if it were not. */
const NO_BOX = { display: 'contents' } as const

/**
 * The photo list of an upright phone: a sheet under the map like the list of the course while
 * drawing. Folded it is one line that says how many photos there are and how many of them still
 * wait for their place, which used to be two windows over a map that is small anyway.
 * The list stays mounted also when it is folded; it remembers where it was scrolled to.
 * Without a `sheet`, on any other screen, it is the list alone: the same elements, but without
 * boxes of their own. A phone that is turned changes one into the other, and with other elements
 * the list would begin anew, without what was selected, folded and written in it (2027-01-01).
 */
export function PhotoSheet({ sheet, total, noGps, children }: { sheet: Sheet | null; total: number; noGps: number; children: ReactNode }) {
  const { t } = useI18n()
  const titles = useMemo(() => ({ summary: t('photo.sheet.summary'), half: t('photo.sheet.half'), full: t('photo.sheet.full') }), [t])
  const part = { display: 'inline-flex', alignItems: 'center', gap: 0.75, '& svg': { fontSize: 20, color: 'text.secondary' } } as const
  return (
    <Box {...(sheet && { 'data-testid': 'photo-sheet', 'data-tour': 'photos' })} sx={sheet ? { ...sheet.sheetSx, zIndex: 25, color: 'text.primary' } : NO_BOX}>
      {sheet && <SheetHandle sheet={sheet} titles={titles}>
        <Box component="span" sx={{ display: 'flex', flexWrap: 'wrap', columnGap: 2, fontSize: 15, lineHeight: 1.35 }}>
          <Box component="span" sx={{ ...part, fontWeight: 600 }}><PhotoLibrary />{t('photo.sheet.photos', { count: total })}</Box>
          {noGps > 0 && <Box component="span" data-tour="nogps" sx={part}><LocationOff />{t('photo.sheet.noGps', { count: noGps })}</Box>}
        </Box>
      </SheetHandle>}
      {/* The list and the button which opens it take turns in here, and the map has to know. */}
      <Box {...mapLevel(sheet !== null)} sx={sheet ? { ...sheet.contentSx, overflowY: 'hidden', display: 'flex', flexDirection: 'column' } : NO_BOX}>{children}</Box>
    </Box>
  )
}
