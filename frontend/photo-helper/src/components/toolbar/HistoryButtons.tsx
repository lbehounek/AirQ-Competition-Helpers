import { Box, Button, Tooltip } from '@mui/material';
import { Redo, Undo } from '@mui/icons-material';
import { useI18n } from '../../contexts/I18nContext';
import type { HistoryView, ShownStep } from '../../hooks/useSessionHistory';

export interface HistoryButtonsProps {
  history: HistoryView;
  onUndo: () => void;
  onRedo: () => void;
  /** Something is running that must not lose the sheets under its hands, such as the PDF. */
  blocked?: boolean;
}

/**
 * Undo and redo. Each says in its tooltip which step it is about. On a narrow screen only
 * the arrow is left, which everybody knows, with the name for a screen reader.
 */
export function HistoryButtons({ history, onUndo, onRedo, blocked = false }: HistoryButtonsProps) {
  const { t } = useI18n();
  const button = (name: 'undo' | 'redo', step: ShownStep | null, keys: string, onClick: () => void) => {
    const label = t(`undo.${name}`);
    const disabled = blocked || !step;
    const Icon = name === 'undo' ? Undo : Redo;
    return (
      <Tooltip title={step ? `${label}: ${t(`undo.step.${step.kind}`)} (${keys})` : t(`undo.${name}Nothing`)}>
        {/* A disabled button sends no events, so the tooltip needs something around it. */}
        <span>
          <Button
            size="small"
            variant="outlined"
            aria-label={label}
            aria-keyshortcuts={name === 'undo' ? 'Control+Z' : 'Control+Shift+Z'}
            disabled={disabled}
            onClick={onClick}
            startIcon={<Icon />}
            sx={{
              minWidth: 40, minHeight: 40, px: { xs: 0.5, sm: 1, lg: 1.5 }, py: 0.5,
              '& .MuiButton-startIcon': { ml: 0, mr: { xs: 0, lg: 0.75 } },
              // The narrowest phones: the text of the button before must fit.
              '@media (max-width: 359px)': { minWidth: 36 },
            }}
          >
            <Box component="span" sx={{ display: { xs: 'none', lg: 'inline' } }}>{label}</Box>
          </Button>
        </span>
      </Tooltip>
    );
  };
  return (
    <Box role="group" aria-label={t('undo.title')} data-tour="undo" sx={{ display: 'flex', gap: 0.5, flexShrink: 0 }}>
      {button('undo', history.undo, 'Ctrl+Z', onUndo)}
      {button('redo', history.redo, 'Ctrl+Shift+Z', onRedo)}
    </Box>
  );
}
