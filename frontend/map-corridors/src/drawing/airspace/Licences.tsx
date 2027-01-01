import { useCallback, useEffect, useState } from 'react'
import { Alert, Box, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, Link, Stack, Typography } from '@mui/material'
import CloseIcon from '@mui/icons-material/Close'
import CopyrightIcon from '@mui/icons-material/Copyright'
import RefreshIcon from '@mui/icons-material/Refresh'
import { useTexts } from '../texts'

/** The text with its addresses as links. */
const withLinks = (text: string) => text.split(/(https:\/\/[^\s,]+)/).map((part, i) => (
  // The brackets of the pattern put every address at an odd place.
  i % 2 ? <Link key={i} href={part} target="_blank" rel="noopener noreferrer">{part}</Link> : part))

/**
 * The button to the licences of the map data, and the window with them. The text is that of
 * the file that travels with the data, shown here and not as a page of its own, because the
 * Windows app opens no other windows.
 */
export function Licences({ read }: { read: () => Promise<string> }) {
  const { t } = useTexts()
  const [isOpen, setOpen] = useState(false)
  const close = useCallback(() => setOpen(false), [])
  return (
    <>
      <Button size="small" startIcon={<CopyrightIcon />} aria-haspopup="dialog" onClick={() => setOpen(true)} sx={{ alignSelf: 'flex-start', minHeight: 36 }}>{t('licences.title')}</Button>
      {isOpen && (
        <Dialog open onClose={close} maxWidth="sm" fullWidth aria-labelledby="licences-title">
          <DialogTitle id="licences-title">{t('licences.title')}</DialogTitle>
          <DialogContent><LicenceText read={read} /></DialogContent>
          <DialogActions><Button autoFocus startIcon={<CloseIcon />} onClick={close}>{t('bar.close')}</Button></DialogActions>
        </Dialog>
      )}
    </>
  )
}

/** The text itself, or that it is being read, or that it could not be. */
function LicenceText({ read }: { read: () => Promise<string> }) {
  const { t } = useTexts()
  const [attempt, setAttempt] = useState(0)
  /** Null while it is being read. */
  const [result, setResult] = useState<{ text: string } | 'failed' | null>(null)
  useEffect(() => {
    let isCurrent = true
    read().then((text) => { if (isCurrent) setResult({ text }) }, () => { if (isCurrent) setResult('failed') })
    return () => { isCurrent = false }
  }, [read, attempt])
  if (!result) return <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}><CircularProgress size={18} /><Typography variant="body2">{t('licences.loading')}</Typography></Stack>
  if (result === 'failed') {
    return (
      <Alert severity="warning" action={<Button size="small" color="inherit" startIcon={<RefreshIcon />} onClick={() => { setResult(null); setAttempt(attempt + 1) }}>{t('data.retry')}</Button>}>
        {t('licences.failed')}
      </Alert>
    )
  }
  // The file is written in English only, as the licences themselves are.
  return <Box component="pre" lang="en" sx={{ m: 0, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', font: 'inherit', fontSize: 13 }}>{withLinks(result.text)}</Box>
}
