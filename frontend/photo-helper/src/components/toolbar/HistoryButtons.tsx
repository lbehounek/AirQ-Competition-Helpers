import { Box, Button, Tooltip } from '@mui/material';
import { Redo, Undo } from '@mui/icons-material';
import { useI18n } from '../../contexts/I18nContext';
import { historyShortcut } from '../../hooks/useHistoryKeys';
import type { HistoryView, ShownStep } from '../../hooks/useSessionHistory';

export interface HistoryButtonsProps {
  history: HistoryView;
  onUndo: () => void;
  onRedo: () => void;
  /** Something is running that must not lose the sheets under its hands, such as the PDF. */
  blocked?: boolean;
  /** Whether there is room for the words next to the arrows. */
  showText?: boolean;
}

/**
 * Undo and redo. Each says in its tooltip and its name which step it is about. Without room only
 * the arrow is left, which everybody knows, with the name for a screen reader.
 */
export function HistoryButtons({ history, onUndo, onRedo, blocked = false, showText = false }: HistoryButtonsProps) {
  const { t } = useI18n();
  const button = (name: 'undo' | 'redo', step: ShownStep | null, onClick: () => void) => {
    const keys = historyShortcut(name);
    const label = t(`undo.${name}`);
    /** With the step, for everybody who cannot see the tooltip. The same words as in the drawing of the course. */
    const fullName = `${label}: ${step ? t(`undo.step.${step.kind}`) : t('undo.nothing')}`;
    const disabled = blocked || !step;
    const Icon = name === 'undo' ? Undo : Redo;
    return (
      <Tooltip title={step ? `${fullName} (${keys.shown})` : fullName}>
        {/* A disabled button sends no events, so the tooltip needs something around it. */}
        <span>
          <Button
            size="small"
            variant="outlined"
            aria-label={fullName}
            aria-keyshortcuts={keys.aria}
            disabled={disabled}
            onClick={onClick}
            startIcon={<Icon />}
            sx={{
              minWidth: 40, minHeight: 40, px: { xs: 0.5, sm: showText ? 1.5 : 1 }, py: 0.5,
              // Grey, but still read without an effort: 4.8 to 1 on white.
              '&.Mui-disabled': { color: '#6B7280' },
              '& .MuiButton-startIcon': { ml: 0, mr: showText ? 0.75 : 0 },
              // The narrowest phones: the text of the button before must fit.
              '@media (max-width: 359px)': { minWidth: 36 },
            }}
          >
            {showText && label}
          </Button>
        </span>
      </Tooltip>
    );
  };
  return (
    <Box role="group" aria-label={t('undo.title')} data-tour="undo" sx={{ display: 'flex', gap: 0.5, flexShrink: 0 }}>
      {button('undo', history.undo, onUndo)}
      {button('redo', history.redo, onRedo)}
    </Box>
  );
}
