import { Box, Button, IconButton } from '@mui/material'
import { Close, CompareArrows } from '@mui/icons-material'
import { TOUCH, TOUCH_PX } from '../components/deviceShape'

/** The photos chosen on the map, to be compared side by side. Without texts of its own: it is a part of the map. */
export function CompareBar({ t, count, max, onCompare, onClear }: {
  t: (key: string, params?: Record<string, string | number>) => string
  count: number; max: number; onCompare: () => void; onClear: () => void
}) {
  return (
    <Box sx={{
      position: 'absolute', bottom: 44, left: '50%', transform: 'translateX(-50%)', zIndex: 30, maxWidth: 'calc(100% - 16px)',
      display: 'flex', alignItems: 'center', gap: 1, pl: 2, pr: 0.5, py: 0.5, borderRadius: 6, fontSize: 13,
      bgcolor: 'rgba(33,33,33,0.94)', color: '#fff', boxShadow: '0 2px 10px rgba(0,0,0,0.4)',
    }}>
      <Box component="span" sx={{ fontWeight: 600 }}>{t('photo.list.compareSelected', { count })}</Box>
      {count > max && <Box component="span" sx={{ color: '#ffcc80', fontSize: 12 }}>{t('photo.list.compareLimitTip', { max })}</Box>}
      <Button
        size="small" disabled={count < 2 || count > max} startIcon={<CompareArrows />} onClick={onCompare}
        sx={{
          px: 1.5, py: 0.25, borderRadius: 4, whiteSpace: 'nowrap', background: '#9c27b0', color: '#fff', '&:hover': { background: '#7b1fa2' },
          '&.Mui-disabled': { background: '#616161', color: '#bdbdbd' }, [TOUCH]: { minHeight: TOUCH_PX, borderRadius: 6 },
        }}
      >
        {t('photo.map.compareAction')}
      </Button>
      <IconButton size="small" aria-label={t('photo.list.clearSelection')} title={t('photo.list.clearSelection')} onClick={onClear} sx={{ color: 'inherit', [TOUCH]: { width: TOUCH_PX, height: TOUCH_PX } }}>
        <Close fontSize="small" />
      </IconButton>
    </Box>
  )
}
