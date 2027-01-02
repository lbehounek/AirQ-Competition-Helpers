import { Button } from '@mui/material'
import AspectRatioIcon from '@mui/icons-material/AspectRatio'
import { FINGER_PX, SMALL_MAP, TINY_MAP, TOUCH } from '../drawing/layout'
import { OVER_MAP } from '../map/points/overMap'
import { useSheetTexts } from './texts'

/** The button that opens the sheet; the focus returns to it when the panel is closed. */
export const SHEET_TOOL = 'map-sheet-tool'

/** The icon that means the map sheet, wherever it is named. */
export const SheetIcon = AspectRatioIcon

/**
 * The way to the sheet, among the tools of the map under the choice of the base map: the
 * sheet is laid on the map, and the row of tools above has no room left on a phone.
 */
export function SheetButton({ isOpen, hasSheet, onClick }: { isOpen: boolean; hasSheet: boolean; onClick: () => void }) {
  const { t } = useSheetTexts()
  return (
    <Button
      {...{ [OVER_MAP]: '' }} id={SHEET_TOOL} data-testid="map-sheet-tool" size="small" color="inherit" startIcon={<SheetIcon />} title={t('tool.hint')}
      aria-label={t('tool')} aria-haspopup="dialog" aria-expanded={isOpen} aria-pressed={hasSheet} onClick={onClick}
      sx={{
        position: 'absolute', top: 52, right: 8, zIndex: 1, minHeight: 34, px: 1.25, whiteSpace: 'nowrap', boxShadow: 2, textTransform: 'none', fontWeight: 600,
        bgcolor: '#fff', color: 'text.primary', border: 1, borderColor: 'transparent', '&:hover': { bgcolor: 'grey.100' },
        // On: as the tools of the row above are.
        ...((isOpen || hasSheet) && { bgcolor: '#EBF5FF', color: 'primary.dark', borderColor: 'primary.main', '&:hover': { bgcolor: '#DCEEFF' } }),
        [TOUCH]: { minHeight: FINGER_PX },
        // Under the button that looks for an airfield, which is there on a small map.
        [SMALL_MAP]: { top: 104, px: 1, fontSize: 12.5, '& .MuiButton-startIcon': { mr: 0.5 }, [TOUCH]: { top: 112 } },
        // The open field of that search takes the whole width there and would cover it.
        '[role="search"] ~ &': { [SMALL_MAP]: { display: 'none' } },
        // A phone on its side leaves the map 150 pixels of height: beside that button, as an icon like it.
        [TINY_MAP]: {
          top: 60, right: 52, minWidth: 36, minHeight: 36, px: 0, '& .MuiButton-startIcon': { m: 0 }, '& .sheet-tool-name': { display: 'none' },
          [TOUCH]: { top: 60, right: 8 + FINGER_PX + 8, minWidth: FINGER_PX },
        },
      }}
    >
      <span className="sheet-tool-name">{t('tool')}</span>
    </Button>
  )
}
