import { Box, IconButton, Tooltip, Typography } from '@mui/material';
import { Close, HelpOutlined, InsertDriveFileOutlined, PhotoOutlined } from '@mui/icons-material';
import { useI18n } from '../../contexts/I18nContext';
import { LOW_WINDOW } from './layout';

interface DialogHeaderProps {
  /** Id of the heading, which names the dialog for a screen reader. */
  titleId: string;
  /** Letter or number that is printed, '' for a photo that is not on a sheet. */
  label: string;
  filename: string;
  /** From 0, within `count`. */
  index: number;
  count: number;
  onStartTour: () => void;
  onClose: () => void;
}

/**
 * Which photo this is, and the two buttons that belong to the whole dialog. They have a
 * row of their own: until 2026-12-31 "?" lay over the reset button and one could hit it by
 * mistake.
 */
export function DialogHeader({ titleId, label, filename, index, count, onStartTour, onClose }: DialogHeaderProps) {
  const { t } = useI18n();
  const name = label ? t('controls.photoLabel', { label }) : t('modal.photoWithoutLabel');
  return (
    <Box
      component="header"
      sx={{
        display: 'flex', alignItems: 'center', gap: 1, px: 2, py: 0.75, borderBottom: 1, borderColor: 'divider',
        [LOW_WINDOW]: { py: 0 },
      }}
    >
      <PhotoOutlined color="primary" aria-hidden />
      <Box sx={{ flex: 1, minWidth: 0, display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 2, [LOW_WINDOW]: { flexWrap: 'nowrap' } }}>
        <Typography id={titleId} component="h2" variant="subtitle1" sx={{ fontWeight: 700, flexShrink: 0 }}>
          {count > 1 ? t('modal.position', { name, index: index + 1, count }) : name}
        </Typography>
        {filename && (
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, minWidth: 0, maxWidth: '100%', color: 'text.secondary' }}>
            <InsertDriveFileOutlined sx={{ fontSize: 15 }} aria-hidden />
            <Typography variant="caption" noWrap title={filename} sx={{ userSelect: 'text' }}>{filename}</Typography>
          </Box>
        )}
      </Box>
      <Tooltip title={t('tour.help.button')}>
        <IconButton onClick={onStartTour} aria-label={t('tour.help.button')} data-tour="editor-help"><HelpOutlined /></IconButton>
      </Tooltip>
      <Tooltip title={t('controls.closeEditor')}>
        <IconButton onClick={onClose} aria-label={t('controls.closeEditor')} edge="end"><Close /></IconButton>
      </Tooltip>
    </Box>
  );
}
