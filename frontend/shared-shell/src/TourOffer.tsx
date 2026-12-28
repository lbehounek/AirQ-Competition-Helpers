import { Button, IconButton, Paper, Typography } from '@mui/material';
import Close from '@mui/icons-material/Close';
import HelpOutlined from '@mui/icons-material/HelpOutlined';
import PlayArrow from '@mui/icons-material/PlayArrow';
import { shellText, type ShellLocale } from './texts';

interface TourOfferProps {
  open: boolean;
  locale: ShellLocale;
  onStart: () => void;
  onClose: () => void;
}

/**
 * Offers the guided tour to a new user without covering the page. The tour used
 * to start by itself and dimmed the whole screen in BOTH apps, 11 steps each,
 * before the user had seen what they opened (2026-12-28).
 */
export function TourOffer({ open, locale, onStart, onClose }: TourOfferProps) {
  if (!open) return null;
  return (
    <Paper
      role="region"
      aria-label={shellText(locale, 'help')}
      data-testid="tour-offer"
      data-print-hide="true"
      elevation={6}
      sx={{
        position: 'fixed', zIndex: 'snackbar', bottom: 16, left: 16, maxWidth: 'min(420px, calc(100vw - 32px))',
        p: 1.5, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1,
      }}
    >
      <HelpOutlined color="primary" />
      <Typography variant="body2" sx={{ flex: '1 1 180px' }}>{shellText(locale, 'offer')}</Typography>
      <IconButton size="small" aria-label={shellText(locale, 'offerClose')} onClick={onClose}><Close fontSize="small" /></IconButton>
      <Button size="small" variant="contained" startIcon={<PlayArrow />} onClick={onStart} sx={{ px: 2, py: 0.75 }}>
        {shellText(locale, 'offerStart')}
      </Button>
    </Paper>
  );
}
