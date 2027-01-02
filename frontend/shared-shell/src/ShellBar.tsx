import { useState } from 'react';
import { Box, ButtonBase, CircularProgress, ListItemIcon, ListItemText, Menu, MenuItem, Tooltip } from '@mui/material';
// One by one: every page and its tests load this package, and the icons as a
// whole are over ten thousand modules.
import ArchiveOutlined from '@mui/icons-material/ArchiveOutlined';
import BackupOutlined from '@mui/icons-material/BackupOutlined';
import CheckCircle from '@mui/icons-material/CheckCircle';
import ChevronRight from '@mui/icons-material/ChevronRight';
import ErrorOutlined from '@mui/icons-material/ErrorOutlined';
import FlightTakeoff from '@mui/icons-material/FlightTakeoff';
import HelpOutlined from '@mui/icons-material/HelpOutlined';
import Language from '@mui/icons-material/Language';
import type { Discipline } from '@airq/shared-discipline';
import MoreVert from '@mui/icons-material/MoreVert';
import { StepIcon } from './StepIcon';
import { shellText, type ShellLocale } from './texts';
import { SHELL_BLUE } from './theme';

/** The three places of the application, in the order the work is done. */
export type ShellStep = 'home' | 'map' | 'editor';
export type ShellSaveStatus = 'idle' | 'saving' | 'saved' | 'failed';

export interface ShellBarProps {
  /** Where the user is now. */
  current: ShellStep;
  /** The open competition; null while there is none, which disables steps 1 and 2. */
  competition: { name: string; discipline: Discipline } | null;
  /** There is no `competition` only because the list is loading or unreadable. */
  competitionUnknown?: boolean;
  /** Called for another step than the current one. The app saves first, then leaves. */
  onNavigate: (step: ShellStep) => void;
  /** Step the app is leaving for: it shows a spinner there and takes no more clicks. */
  leavingTo?: ShellStep | null;
  /** `idle` or missing shows nothing. */
  saveStatus?: ShellSaveStatus;
  locale: ShellLocale;
  onLocaleChange: (locale: ShellLocale) => void;
  /** Starts the guided tour. Without it there is no help button. */
  onHelp?: () => void;
  /**
   * Saves the whole competition to one file. Without it there is no menu; the start page
   * has a button for it next to each competition.
   */
  onSaveToFile?: () => void;
  /**
   * Back the competition up to the user's Google Drive: a second item of that menu.
   * Missing in a build without the backup, and the item is not there.
   */
  onBackUp?: () => void;
  /** On a phone held upright leaves the row with the steps out, for a page that needs the room and has its own way out. */
  hidesStepsOnPhone?: boolean;
}

/** Below this width the three steps get a row of their own under the logo. */
const PHONE = '@media (max-width: 719.95px)';
/** A phone held upright. */
const UPRIGHT_PHONE = '@media (max-width: 559.95px)';
/** Below this width texts that only repeat an icon are left out. */
const NARROW = '@media (max-width: 959.95px)';
/** Shared by the language, help and menu buttons. 40 px is a comfortable tap target. */
const toolSx = {
  minWidth: 40, height: 40, px: 1, gap: 0.5, borderRadius: 2, fontSize: 13, fontWeight: 600,
  border: '1px solid rgba(255,255,255,0.45)', '&:hover': { bgcolor: 'rgba(255,255,255,0.12)' },
};
/** ButtonBase removes the browser's focus ring; on blue a white one is visible. */
const focusSx = { '&.Mui-focusVisible': { outline: '3px solid #FFFFFF', outlineOffset: '-3px' } };

/**
 * The bar on top of every page: competition → photo placement → photo editor,
 * then save state, language and help.
 *
 * WHY it is shared: each part had its own header with other names, places and
 * abilities, and the start page had none, so the menu felt like a different
 * product than the apps behind it (Lukáš, 2026-12-28).
 */
export function ShellBar({
  current, competition, competitionUnknown = false, onNavigate, leavingTo = null, saveStatus = 'idle', locale, onLocaleChange, onHelp, onSaveToFile, onBackUp, hidesStepsOnPhone = false,
}: ShellBarProps) {
  const t = (key: Parameters<typeof shellText>[1]) => shellText(locale, key);
  /** The button the menu hangs on; null while it is closed. */
  const [menuAt, setMenuAt] = useState<HTMLElement | null>(null);

  /** One step. `short` replaces the label on a phone, where three share the width. */
  const step = (id: ShellStep, label: string, short = label) => {
    const locked = id !== 'home' && !competition;
    const isCurrent = id === current;
    return (
      <ButtonBase
        key={id}
        data-step={id}
        aria-current={isCurrent ? 'page' : undefined}
        aria-label={label}
        title={locked && !competitionUnknown ? t('needsCompetition') : label}
        disabled={leavingTo !== null}
        // Not `disabled`: such a button takes neither the mouse nor the focus, so
        // nobody would learn from the title why the step is locked.
        aria-disabled={locked || undefined}
        disableRipple={locked}
        // The current step stays focusable for screen readers but does nothing.
        onClick={() => { if (!isCurrent && !locked) onNavigate(id); }}
        sx={{
          minWidth: 0, px: 2, gap: 1, fontWeight: 600, fontSize: 15, color: 'inherit',
          borderTop: '4px solid transparent', borderBottom: '4px solid transparent',
          maxWidth: id === 'home' ? 320 : 'none',
          flexShrink: id === 'home' ? 1 : 0,
          ...(isCurrent
            ? { bgcolor: 'rgba(255,255,255,0.16)', borderBottomColor: '#FFFFFF', cursor: 'default' }
            : { '&:hover': { bgcolor: 'rgba(255,255,255,0.1)' } }),
          ...(locked ? { opacity: 0.55, cursor: 'not-allowed' } : {}),
          ...focusSx,
          [NARROW]: { px: 1.25 },
          [PHONE]: {
            flex: '1 1 0', maxWidth: 'none', flexDirection: 'column', gap: 0.25,
            px: 0.5, py: 0.5, borderTop: 0, fontSize: 12,
          },
        }}
      >
        {leavingTo === id ? <CircularProgress size={20} color="inherit" /> : <StepIcon step={id} sx={{ fontSize: 22 }} />}
        <Box
          component="span"
          sx={{ minWidth: 0, maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', [PHONE]: { display: 'none' } }}
        >
          {label}
        </Box>
        <Box
          component="span"
          aria-hidden
          sx={{ display: 'none', maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', [PHONE]: { display: 'block' } }}
        >
          {short}
        </Box>
        {id === 'home' && competition && (
          <Box
            component="span"
            sx={{ px: 0.9, borderRadius: 1.5, fontSize: 12, bgcolor: 'rgba(255,255,255,0.22)', [PHONE]: { display: 'none' } }}
          >
            {t(competition.discipline)}
          </Box>
        )}
      </ButtonBase>
    );
  };
  const arrow = <ChevronRight aria-hidden sx={{ alignSelf: 'center', opacity: 0.6, fontSize: 20, flexShrink: 0, [PHONE]: { display: 'none' } }} />;

  return (
    <Box
      component="header"
      data-print-hide="true"
      sx={{ bgcolor: SHELL_BLUE, color: '#FFFFFF', display: 'flex', alignItems: 'stretch', px: 1.5, minHeight: 58, [PHONE]: { flexWrap: 'wrap', px: 0 } }}
    >
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, pr: 1.5, fontWeight: 700, fontSize: 17, [PHONE]: { flex: 1, pl: 1.5, py: 1 } }}>
        <FlightTakeoff aria-hidden sx={{ fontSize: 26 }} />
        <Box component="span" sx={{ [NARROW]: { display: 'none' }, [PHONE]: { display: 'inline' } }}>AirQ</Box>
      </Box>
      <Box
        component="nav"
        aria-label={t('steps')}
        sx={{ display: 'flex', alignItems: 'stretch', flex: 1, minWidth: 0, [PHONE]: { order: 3, flex: '1 0 100%', bgcolor: 'rgba(0,0,0,0.12)' }, ...(hidesStepsOnPhone && { [UPRIGHT_PHONE]: { display: 'none' } }) }}
      >
        {step('home', competition?.name ?? t(competitionUnknown ? 'competition' : 'newCompetition'))}
        {arrow}
        {step('map', t('map'), t('mapShort'))}
        {arrow}
        {step('editor', t('editor'), t('editorShort'))}
      </Box>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, pl: 1, [PHONE]: { pr: 1.25 } }}>
        {saveStatus !== 'idle' && (
          // A fixed width keeps the bar from jumping: the text changes with every edit.
          <Box
            data-testid="save-status"
            role="status"
            title={t(saveStatus)}
            sx={{ display: 'flex', alignItems: 'center', gap: 0.75, fontSize: 13, whiteSpace: 'nowrap', minWidth: 92, [NARROW]: { minWidth: 0 }, [PHONE]: { minWidth: 88 } }}
          >
            {saveStatus === 'saving' && <CircularProgress size={14} color="inherit" />}
            {saveStatus === 'saved' && <CheckCircle sx={{ fontSize: 17 }} />}
            {saveStatus === 'failed' && <ErrorOutlined sx={{ fontSize: 17 }} />}
            {/* Hidden from sight only: the icon alone says nothing to a screen reader. */}
            <Box component="span" sx={{ [NARROW]: { position: 'absolute', width: '1px', height: '1px', overflow: 'hidden', clipPath: 'inset(50%)' }, [PHONE]: { position: 'static', width: 'auto', height: 'auto', clipPath: 'none' } }}>
              {t(saveStatus)}
            </Box>
          </Box>
        )}
        <Tooltip title={t('switchLanguage')}>
          <ButtonBase
            aria-label={t('switchLanguage')}
            data-testid="language"
            onClick={() => onLocaleChange(locale === 'cz' ? 'en' : 'cz')}
            sx={{ ...toolSx, ...focusSx }}
          >
            <Language sx={{ fontSize: 19 }} /> {locale === 'cz' ? 'CZ' : 'EN'}
          </ButtonBase>
        </Tooltip>
        {onHelp && (
          <Tooltip title={t('help')}>
            <ButtonBase aria-label={t('help')} data-tour="help" onClick={onHelp} sx={{ ...toolSx, ...focusSx }}>
              <HelpOutlined sx={{ fontSize: 21 }} />
            </ButtonBase>
          </Tooltip>
        )}
        {onSaveToFile && (
          <>
            <Tooltip title={t('menu')}>
              <ButtonBase
                aria-label={t('menu')}
                aria-haspopup="menu"
                aria-expanded={menuAt !== null}
                data-testid="competition-menu"
                // Leaving saves first and then the page is gone; a file started now would be too.
                disabled={leavingTo !== null || !competition}
                onClick={(event) => setMenuAt(event.currentTarget)}
                sx={{ ...toolSx, ...focusSx, '&.Mui-disabled': { opacity: 0.55 } }}
              >
                <MoreVert sx={{ fontSize: 21 }} />
              </ButtonBase>
            </Tooltip>
            <Menu anchorEl={menuAt} open={menuAt !== null} onClose={() => setMenuAt(null)}>
              <MenuItem
                data-action="save-file"
                onClick={() => {
                  setMenuAt(null);
                  onSaveToFile();
                }}
              >
                <ListItemIcon><ArchiveOutlined fontSize="small" /></ListItemIcon>
                <ListItemText>{t('saveToFile')}</ListItemText>
              </MenuItem>
              {onBackUp && (
                <MenuItem
                  data-action="back-up"
                  onClick={() => {
                    setMenuAt(null);
                    onBackUp();
                  }}
                >
                  <ListItemIcon><BackupOutlined fontSize="small" /></ListItemIcon>
                  <ListItemText>{t('backUp')}</ListItemText>
                </MenuItem>
              )}
            </Menu>
          </>
        )}
      </Box>
    </Box>
  );
}
