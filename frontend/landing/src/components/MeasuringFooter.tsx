import { useState } from 'react'
import {
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Link,
  List,
  ListItem,
  ListItemIcon,
  ListItemText,
  Typography,
} from '@mui/material'
import CloseIcon from '@mui/icons-material/Close'
import CookieIcon from '@mui/icons-material/CookieOutlined'
import FingerprintIcon from '@mui/icons-material/Fingerprint'
import InsightsIcon from '@mui/icons-material/InsightsOutlined'
import PhotoLibraryIcon from '@mui/icons-material/PhotoLibraryOutlined'
import PublicIcon from '@mui/icons-material/PublicOutlined'
import ShieldIcon from '@mui/icons-material/ShieldOutlined'
import { useI18n } from '../contexts/I18nContext'

/**
 * What a visitor is told, one line per icon. Each line has to stay true: when
 * docs/architecture/web-statistics-design.md changes what is sent or kept,
 * change the texts in both languages as well.
 */
const FACTS = [
  { key: 'use', Icon: InsightsIcon },
  { key: 'visit', Icon: PublicIcon },
  { key: 'link', Icon: FingerprintIcon },
  { key: 'never', Icon: PhotoLibraryIcon },
  { key: 'storage', Icon: CookieIcon },
  { key: 'signal', Icon: ShieldIcon },
] as const

/** One sentence telling visitors that the use of the web is measured, with the details behind a link. */
export function MeasuringFooter() {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  const close = () => setOpen(false)

  return (
    <Box component="footer" sx={{ px: 2, py: 2, textAlign: 'center', color: 'text.secondary' }}>
      <Typography variant="body2" component="p">
        <InsightsIcon fontSize="small" sx={{ verticalAlign: 'text-bottom', mr: 0.75 }} />
        {t('measuring.notice')}{' '}
        <Link component="button" variant="body2" onClick={() => setOpen(true)} sx={{ verticalAlign: 'baseline', py: 0.5 }}>
          {t('measuring.more')}
        </Link>
      </Typography>

      <Dialog open={open} onClose={close} maxWidth="xs" fullWidth aria-labelledby="measuring-title">
        <DialogTitle id="measuring-title">{t('measuring.title')}</DialogTitle>
        <DialogContent sx={{ pb: 0 }}>
          <List disablePadding>
            {FACTS.map(({ key, Icon }) => (
              <ListItem key={key} disableGutters alignItems="flex-start">
                <ListItemIcon sx={{ minWidth: 40 }}>
                  <Icon color="primary" />
                </ListItemIcon>
                <ListItemText primary={t(`measuring.${key}`)} />
              </ListItem>
            ))}
          </List>
        </DialogContent>
        <DialogActions>
          <Button startIcon={<CloseIcon />} onClick={close}>
            {t('measuring.close')}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  )
}
