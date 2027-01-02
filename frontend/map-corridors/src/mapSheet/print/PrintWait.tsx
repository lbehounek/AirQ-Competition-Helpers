import { Button, CircularProgress, Paper, Snackbar, Typography } from '@mui/material'
import CancelIcon from '@mui/icons-material/CancelOutlined'
import { useSheetTexts } from '../texts'

/**
 * The wait for a print of the map, said where nobody misses it, with the way out of it. The
 * print waits for the base map as long as it keeps arriving, which on a bad line is minutes:
 * a disabled button in the toolbar alone would look like a program that hangs.
 */
export function PrintWait({ isWaiting, onCancel }: { isWaiting: boolean; onCancel: () => void }) {
  const { t } = useSheetTexts()
  return (
    <Snackbar open={isWaiting} anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}>
      <Paper
        elevation={6} role="status" data-testid="print-wait"
        sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', columnGap: 1.5, rowGap: 0.5, pl: 2, pr: 1, py: 0.75, maxWidth: 'calc(100vw - 16px)' }}
      >
        <CircularProgress size={18} />
        <Typography variant="body2" sx={{ flex: '1 1 12ch', minWidth: 0 }}>{t('print.waiting')}</Typography>
        <Button size="small" color="inherit" startIcon={<CancelIcon />} onClick={onCancel}>{t('print.cancel')}</Button>
      </Paper>
    </Snackbar>
  )
}
