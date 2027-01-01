import { useEffect, type ReactNode } from 'react';
import { Box, Button, Paper, Tooltip, Typography } from '@mui/material';
import { Close, DeleteOutlined, PhotoLibrary, Route, SwapHoriz, TurnRight } from '@mui/icons-material';
import { useI18n } from '../contexts/I18nContext';
import type { SelectionTools } from '../hooks/usePlacement';
import { usePlural } from '../hooks/usePlural';
import { SELECTION_TOOLS_ID } from '../hooks/usePhotoSelection';
import type { ApiPhotoSession } from '../types/api';
import { SheetNumber } from './sheets/SheetNumber';

interface SelectionBarProps {
  tools: SelectionTools;
  /** Kind of the sheets on screen. */
  mode: ApiPhotoSession['mode'];
  /** Precision has one sheet. */
  isPrecision: boolean;
  actions: {
    toSheet: (setKey: 'set1' | 'set2') => void;
    toTray: () => void;
    toOtherKind: () => void;
    swap: () => void;
    delete: () => void;
  };
  onClose: () => void;
  /** Escape belongs to a dialog that is open. */
  escapeCloses: boolean;
}

/**
 * The tools for the selected photos, at the bottom of the window, within reach of a thumb.
 *
 * Every tool keeps its place and only gets grey when it cannot be used: one that moved
 * away would let the next click hit its neighbour.
 */
export function SelectionBar({ tools, mode, isPrecision, actions, onClose, escapeCloses }: SelectionBarProps) {
  const { t } = useI18n();
  const plural = usePlural();
  useEffect(() => {
    if (!escapeCloses) return;
    const listener = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented) onClose(); };
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, [escapeCloses, onClose]);

  /** One tool: on a phone its icon above a short word, elsewhere next to it. */
  const tool = (text: string, hint: string, icon: ReactNode, isUsable: boolean, onClick: () => void, isDanger = false) => (
    <Tooltip title={hint} enterDelay={400}>
      {/* A disabled button sends no events, so the tooltip needs something around it. */}
      <span>
        <Button
          size="small"
          color={isDanger ? 'error' : 'primary'}
          disabled={!isUsable}
          onClick={onClick}
          sx={{
            flexDirection: { xs: 'column', md: 'row' }, gap: { xs: 0, md: 0.75 }, minWidth: 0, width: '100%',
            minHeight: 44, px: { xs: 0.5, md: 1.25 }, py: 0.25, lineHeight: 1.2, fontSize: { xs: '0.75rem', md: '0.875rem' }, whiteSpace: 'nowrap',
          }}
        >
          {icon}
          {text}
        </Button>
      </span>
    </Tooltip>
  );
  const sheet = (setKey: 'set1' | 'set2', number: '1' | '2') => tool(
    t(`sets.${setKey}`), t(`candidates.sendToSet${number}`),
    <SheetNumber>{number}</SheetNumber>, tools.toSheet[setKey], () => actions.toSheet(setKey),
  );
  const isTrack = mode === 'track';

  return (
    <Paper
      id={SELECTION_TOOLS_ID}
      data-testid="selection-bar"
      role="toolbar"
      aria-label={t('selection.tools')}
      elevation={8}
      sx={{
        pointerEvents: 'auto', maxWidth: '100%', boxSizing: 'border-box', px: { xs: 1, md: 1.5 }, py: 0.75, borderRadius: 2, border: '1px solid', borderColor: 'primary.main',
        display: 'flex', flexDirection: { xs: 'column', sm: 'row' }, alignItems: { xs: 'stretch', sm: 'center' }, gap: { xs: 0.25, md: 1 },
      }}
    >
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, minWidth: 0 }}>
        <Box sx={{ minWidth: 0, flex: 1 }}>
          <Typography role="status" variant="subtitle2" component="p" sx={{ whiteSpace: 'nowrap' }}>
            {tools.count === 0 ? t('selection.none') : plural('selection.selected', tools.count)}
          </Typography>
          <Typography variant="caption" component="p" sx={{ color: 'text.secondary', lineHeight: 1.2, display: { xs: 'none', lg: 'block' } }}>
            {t('selection.keys')}
          </Typography>
        </Box>
        {/* On a phone next to the number, to leave the row below to the tools. */}
        <Button size="small" onClick={onClose} startIcon={<Close />} sx={{ display: { sm: 'none' }, minHeight: 36 }}>{t('selection.end')}</Button>
      </Box>
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'repeat(3, minmax(0, 1fr))', sm: 'none' }, gridAutoFlow: { sm: 'column' }, gap: 0.25 }}>
        {sheet('set1', '1')}
        {!isPrecision && sheet('set2', '2')}
        {tool(t('selection.toTray'), t('selection.toTrayHint'), <PhotoLibrary sx={{ fontSize: 20 }} />, tools.toTray, actions.toTray)}
        {tool(
          t(isTrack ? 'selection.toTurning' : 'selection.toTrack'), t(isTrack ? 'candidates.sendToTP' : 'candidates.sendToTrack'),
          isTrack ? <TurnRight sx={{ fontSize: 20 }} /> : <Route sx={{ fontSize: 20 }} />, tools.toOtherKind, actions.toOtherKind,
        )}
        {tool(t('selection.swap'), t('selection.swapHint'), <SwapHoriz sx={{ fontSize: 20 }} />, tools.swap, actions.swap)}
        {tool(t('selection.delete'), t('selection.deleteHint'), <DeleteOutlined sx={{ fontSize: 20 }} />, tools.delete, actions.delete, true)}
      </Box>
      <Button size="small" onClick={onClose} startIcon={<Close />} sx={{ display: { xs: 'none', sm: 'inline-flex' }, minHeight: 44, flexShrink: 0 }}>{t('selection.end')}</Button>
    </Paper>
  );
}
