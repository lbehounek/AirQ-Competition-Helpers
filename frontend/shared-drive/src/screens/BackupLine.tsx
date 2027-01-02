import type { ReactNode } from 'react';
import type { ShellLocale } from '@airq/shared-shell/texts';
import { Box, Button, LinearProgress, Typography } from '@mui/material';
// One by one: the icons as a whole are over ten thousand modules.
import AccountCircleOutlined from '@mui/icons-material/AccountCircleOutlined';
import BackupOutlined from '@mui/icons-material/BackupOutlined';
import Close from '@mui/icons-material/Close';
import CloudDoneOutlined from '@mui/icons-material/CloudDoneOutlined';
import CloudDownloadOutlined from '@mui/icons-material/CloudDownloadOutlined';
import CloudOffOutlined from '@mui/icons-material/CloudOffOutlined';
import CloudSyncOutlined from '@mui/icons-material/CloudSyncOutlined';
import ComputerOutlined from '@mui/icons-material/ComputerOutlined';
import HistoryOutlined from '@mui/icons-material/HistoryOutlined';
import OpenInNew from '@mui/icons-material/OpenInNew';
import Refresh from '@mui/icons-material/Refresh';
import WarningAmberOutlined from '@mui/icons-material/WarningAmberOutlined';
import { backupFileName, driveAddress } from '../names';
import type { BackupView } from './useBackups';
import { driveTexts, progressSizes, whenText } from './texts';

/** What the user can ask for from the line of one competition. */
export type BackupAction =
  /** The first backup, or a new one after changes. */
  | 'back-up'
  /** Again after a failure. */
  | 'retry'
  /** Although the file or the folder is shared. */
  | 'anyway'
  /** A new file, because the old one is gone from Drive. */
  | 'again'
  /** Open the version another computer has sent. */
  | 'open-newer'
  /** Stop the backup that is running by itself. */
  | 'cancel';

export interface BackupLineProps {
  locale: ShellLocale;
  /** Name of the competition, for the labels that a screen reader reads out of context. */
  name: string;
  view: BackupView | undefined;
  /** Somebody is signed in: the actions that need Drive are offered. */
  signedIn: boolean;
  /** The page is busy with something else; nothing can be started. */
  disabled?: boolean;
  /** In the card of the open competition the line is bigger and always has its action. */
  prominent?: boolean;
  onAction: (action: BackupAction) => void;
}

interface Shown {
  icon: ReactNode;
  text: string;
  /** Said smaller after the text: the name of the file, or sizes. */
  detail?: string;
  tone: 'quiet' | 'good' | 'warning' | 'info';
  /** 0 to 1, or null for a wait whose length nobody knows. Missing: no bar. */
  fraction?: number | null;
  actions: Array<{ action: BackupAction; label: string; icon: ReactNode; href?: string; strong?: boolean }>;
}

const TONE = { quiet: 'text.secondary', good: 'success.main', warning: 'warning.main', info: 'primary.main' } as const;

/** The words, the icon and the buttons of one state. Apart from React, so that a test can go through all states. */
export function describeBackup(locale: ShellLocale, view: BackupView, signedIn: boolean, prominent = false): Shown {
  const t = driveTexts(locale);
  const when = (iso: string) => whenText(locale, iso);
  const backUp = (action: BackupAction, label: string, icon: ReactNode = <BackupOutlined />, strong = true) => ({ action, label, icon, strong });
  switch (view.at) {
    case 'local':
      return {
        icon: <ComputerOutlined />, text: t('state.local'), tone: 'quiet',
        actions: signedIn || prominent ? [backUp('back-up', t(prominent ? 'action.backUp' : 'action.backUpShort'))] : [],
      };
    case 'backed-up':
      return { icon: <CloudDoneOutlined />, text: t('state.backedUp', { when: when(view.when) }), detail: backupFileName(view.code), tone: 'good', actions: [] };
    case 'sending': {
      const progress = view.progress;
      const cancel = { action: 'cancel' as const, label: t('action.cancel'), icon: <Close /> };
      if (!progress || progress.phase !== 'sending') return { icon: <CloudSyncOutlined />, text: t('state.preparing'), tone: 'info', fraction: null, actions: [cancel] };
      const sizes = progressSizes(locale, progress.sent, progress.total);
      const fraction = progress.total > 0 ? progress.sent / progress.total : 0;
      return progress.waiting
        ? { icon: <CloudOffOutlined />, text: t('state.waiting', sizes), tone: 'quiet', fraction, actions: [cancel] }
        : { icon: <CloudSyncOutlined />, text: t('state.sending', { percent: Math.round(fraction * 100) }), detail: t('state.sendingDetail', sizes), tone: 'info', fraction, actions: [cancel] };
    }
    case 'changed':
      return { icon: <HistoryOutlined />, text: t('state.changed', { when: when(view.when) }), tone: 'quiet', actions: [backUp('back-up', t('action.backUpShort'))] };
    case 'failed':
      return {
        icon: <WarningAmberOutlined />, tone: 'warning',
        text: view.reason === 'full' ? t('state.full') : view.when ? t('state.failed', { when: when(view.when) }) : t('state.failedFirst'),
        actions: [backUp('retry', t('action.retry'), <Refresh />)],
      };
    case 'exposed':
      return {
        icon: <WarningAmberOutlined />, text: t('state.exposed'), tone: 'warning',
        actions: [
          ...(view.fileId ? [{ action: 'anyway' as const, label: t('action.showOnDrive'), icon: <OpenInNew />, href: driveAddress({ id: view.fileId, isFolder: false }) }] : []),
          backUp('anyway', t('action.backUpAnyway')),
        ],
      };
    case 'other-account':
      return { icon: <AccountCircleOutlined />, text: t('state.otherAccount'), tone: 'quiet', actions: signedIn ? [backUp('back-up', t('action.backUpHere'), <BackupOutlined />, false)] : [] };
    case 'gone':
      return { icon: <WarningAmberOutlined />, text: t('state.gone'), tone: 'warning', actions: [backUp('again', t('action.backUpAgain'))] };
    case 'newer':
      return {
        icon: <CloudDownloadOutlined />, tone: 'info',
        text: view.from ? t('state.newerFrom', { when: when(view.when), from: t(`origin.${view.from}`) }) : t('state.newer', { when: when(view.when) }),
        actions: signedIn ? [backUp('open-newer', t('action.openNewer'), <CloudDownloadOutlined />)] : [],
      };
  }
}

/**
 * The backup of one competition in a line: quiet while there is nothing to do, a framed
 * strip with its button once the user has something to decide or to wait for.
 */
export function BackupLine({ locale, name, view, signedIn, disabled = false, prominent = false, onAction }: BackupLineProps) {
  if (!view) return null;
  const shown = describeBackup(locale, view, signedIn, prominent);
  const isStrip = shown.actions.length > 0 || shown.fraction !== undefined;
  return (
    <Box
      data-backup-state={view.at}
      // A state that changes by itself is announced; the numbers of a running upload are not.
      role="status"
      aria-live={view.at === 'sending' ? 'off' : 'polite'}
      sx={{
        display: 'flex', flexWrap: 'wrap', alignItems: 'center', columnGap: 1.5, rowGap: 0.75, minWidth: 0,
        ...(isStrip && !prominent ? { border: 1, borderColor: 'divider', borderRadius: 2, px: 1.5, py: 0.75, mb: 1, bgcolor: 'background.paper' } : {}),
        ...(!isStrip && !prominent ? { pb: 1 } : {}),
      }}
    >
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flex: '1 1 220px', minWidth: 0 }}>
        <Box aria-hidden sx={{ display: 'flex', color: TONE[shown.tone], '& svg': { fontSize: prominent ? 26 : 20 } }}>{shown.icon}</Box>
        <Box sx={{ minWidth: 0, flex: 1 }}>
          <Typography
            component="p"
            variant={prominent ? 'body1' : 'body2'}
            sx={{ overflowWrap: 'anywhere', color: prominent || isStrip ? 'text.primary' : 'text.secondary', fontWeight: prominent ? 600 : 400 }}
          >
            {shown.text}
            {shown.detail && <Typography component="span" variant="caption" sx={{ color: 'text.secondary', fontWeight: 400 }}>{` · ${shown.detail}`}</Typography>}
          </Typography>
          {shown.fraction !== undefined && (
            <LinearProgress
              aria-label={shown.text}
              sx={{ mt: 0.5, maxWidth: 320, borderRadius: 1 }}
              {...(shown.fraction === null ? {} : { variant: 'determinate' as const, value: Math.round(shown.fraction * 100) })}
              color={view.at === 'sending' && view.progress?.phase === 'sending' && view.progress.waiting ? 'inherit' : 'primary'}
            />
          )}
        </Box>
      </Box>
      {shown.actions.length > 0 && (
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
          {shown.actions.map(({ action, label, icon, href, strong }) => href ? (
            <Button key={label} size="small" startIcon={icon} href={href} target="_blank" rel="noopener noreferrer" data-action="show-on-drive" sx={{ px: 1.5 }}>{label}</Button>
          ) : (
            <Button
              key={label}
              size="small"
              variant={strong ? 'outlined' : 'text'}
              startIcon={icon}
              data-action={`backup-${action}`}
              disabled={disabled && action !== 'cancel'}
              onClick={() => onAction(action)}
              aria-label={action === 'back-up' || action === 'retry' || action === 'again' || action === 'anyway' ? `${label}: ${name}` : undefined}
              sx={{ px: 1.5 }}
            >
              {label}
            </Button>
          ))}
        </Box>
      )}
    </Box>
  );
}
