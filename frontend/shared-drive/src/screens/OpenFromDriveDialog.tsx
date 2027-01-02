import { useCallback, useEffect, useRef, useState } from 'react';
import type { PickedFile } from '@airq/shared-project-file';
import { CancelButton, Frame, Line, NoticeBox, Progress } from '@airq/shared-project-file/screens';
import type { ShellLocale } from '@airq/shared-shell/texts';
import { Box, Button, Chip, CircularProgress, Divider, Typography } from '@mui/material';
import CloudDownloadOutlined from '@mui/icons-material/CloudDownloadOutlined';
import CloudOffOutlined from '@mui/icons-material/CloudOffOutlined';
import Language from '@mui/icons-material/Language';
import Refresh from '@mui/icons-material/Refresh';
import Window from '@mui/icons-material/Window';
import { downloadBackup, listBackups, type BackupEntry } from '../backups';
import { backupFileName } from '../names';
import { DriveError, type DriveAccount } from '../types';
import { driveTexts, progressSizes, sizeText, whenText } from './texts';

export interface OpenFromDriveDialogProps {
  locale: ShellLocale;
  account: DriveAccount;
  isDesktop: boolean;
  /** Fetch this backup at once, without showing the list: "open the newer one". */
  only?: string;
  /** The backup is here whole; the ordinary opening of a file checks it and takes over. */
  onPicked: (file: PickedFile, entry: BackupEntry) => void;
  onClose: () => void;
}

type Phase =
  | { at: 'loading' }
  | { at: 'list'; entries: BackupEntry[] }
  | { at: 'failed'; signIn: boolean }
  | { at: 'downloading'; entry: BackupEntry; received: number }
  | { at: 'download-failed'; entry: BackupEntry; signIn: boolean };

const needsSignIn = (error: unknown): boolean => error instanceof DriveError && error.kind === 'sign-in';

/**
 * The backups on the user's Drive, newest first, and the way to open one. What is opened
 * becomes one more competition on this computer; nothing stored is touched. Mount it to open it.
 */
export function OpenFromDriveDialog({ locale, account, isDesktop, only, onPicked, onClose }: OpenFromDriveDialogProps) {
  const t = driveTexts(locale);
  const [phase, setPhase] = useState<Phase>({ at: 'loading' });
  const running = useRef<AbortController | null>(null);
  const latest = useRef({ onPicked });
  useEffect(() => { latest.current = { onPicked }; });

  /** Fetch one backup and hand it over. */
  const download = useCallback(async (entry: BackupEntry) => {
    running.current?.abort();
    const controller = new AbortController();
    running.current = controller;
    setPhase({ at: 'downloading', entry, received: 0 });
    try {
      const file = await downloadBackup(account.send, entry, {
        signal: controller.signal,
        onProgress: (received) => { if (!controller.signal.aborted) setPhase({ at: 'downloading', entry, received }); },
      });
      if (controller.signal.aborted) return;
      latest.current.onPicked({ name: backupFileName(entry.code), content: file }, entry);
    } catch (error) {
      if (controller.signal.aborted) return;
      setPhase({ at: 'download-failed', entry, signIn: needsSignIn(error) });
    }
  }, [account]);

  const load = useCallback(async () => {
    running.current?.abort();
    const controller = new AbortController();
    running.current = controller;
    setPhase({ at: 'loading' });
    try {
      const entries = await listBackups(account.send);
      if (controller.signal.aborted) return;
      const wanted = only ? entries.find((entry) => entry.fileId === only && !entry.isNewer) : undefined;
      if (wanted) void download(wanted);
      else setPhase({ at: 'list', entries });
    } catch (error) {
      if (!controller.signal.aborted) setPhase({ at: 'failed', signIn: needsSignIn(error) });
    }
  }, [account, only, download]);

  useEffect(() => {
    void load();
    return () => running.current?.abort();
  }, [load]);

  /** Back to the list from a download, out of the dialog from anywhere else. */
  const cancel = () => {
    running.current?.abort();
    if ((phase.at === 'downloading' || phase.at === 'download-failed') && !only) void load();
    else onClose();
  };

  const row = (entry: BackupEntry) => {
    const name = entry.name || t('list.unnamed');
    return (
      <Box key={entry.fileId} data-backup={entry.code}>
        <Divider />
        <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1, py: 1 }}>
          <Box sx={{ flex: '1 1 200px', minWidth: 0 }}>
            <Typography sx={{ fontWeight: 600, color: 'text.primary', overflowWrap: 'anywhere' }}>
              {name}
              {entry.exposed && <Chip size="small" color="warning" variant="outlined" label={t('list.exposed')} sx={{ ml: 1, height: 20, fontSize: 12 }} />}
            </Typography>
            <Typography variant="caption" component="p" sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', columnGap: 0.75 }}>
              <span>{whenText(locale, entry.when)}</span>
              {entry.from && (
                <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.25 }}>
                  · {entry.from === 'web' ? <Language sx={{ fontSize: 14 }} /> : <Window sx={{ fontSize: 14 }} />} {t(`origin.${entry.from}`)}
                </Box>
              )}
              <span>· {sizeText(locale, entry.size)}</span>
              <span>· {backupFileName(entry.code)}</span>
            </Typography>
            {entry.isNewer && (
              <Typography variant="caption" component="p" sx={{ color: 'warning.dark' }}>
                {t('list.newer')} {t(isDesktop ? 'list.newerWindows' : 'list.newerWeb')}
              </Typography>
            )}
          </Box>
          <Button size="small" variant="outlined" data-action="open-backup" startIcon={<CloudDownloadOutlined />} disabled={entry.isNewer} onClick={() => void download(entry)} aria-label={t('list.openNamed', { name })} sx={{ px: 1.5 }}>
            {t('list.open')}
          </Button>
        </Box>
      </Box>
    );
  };

  const retry = (onClick: () => void) => <Button data-action="retry" variant="contained" startIcon={<Refresh />} onClick={onClick}>{t('action.retry')}</Button>;
  const isDone = phase.at === 'list' || phase.at === 'failed';

  return (
    <Frame
      name={`drive-${phase.at}`}
      title={t('list.title')}
      onEscape={cancel}
      actions={(
        <>
          <CancelButton label={t(isDone ? 'action.close' : 'action.cancel')} onClick={cancel} />
          {phase.at === 'failed' && !phase.signIn && retry(() => void load())}
          {phase.at === 'download-failed' && !phase.signIn && retry(() => void download(phase.entry))}
        </>
      )}
    >
      {phase.at === 'loading' && (
        <Box role="status" sx={{ display: 'flex', alignItems: 'center', gap: 1.5, py: 2 }}>
          <CircularProgress size={22} />
          {t('list.loading')}
        </Box>
      )}
      {phase.at === 'list' && phase.entries.length === 0 && (
        <Box data-empty sx={{ display: 'grid', justifyItems: 'center', gap: 1, py: 3, color: 'text.secondary', textAlign: 'center' }}>
          <CloudOffOutlined sx={{ fontSize: 40 }} aria-hidden />
          <Typography>{t('list.empty')}</Typography>
        </Box>
      )}
      {phase.at === 'list' && phase.entries.length > 0 && (
        <>
          <Line>{t('list.hint')}</Line>
          {/* Focusable, or a long list could not be scrolled from the keyboard. */}
          <Box tabIndex={0} sx={{ maxHeight: { xs: 'none', sm: 360 }, overflowY: 'auto', mx: -1, px: 1 }}>
            {phase.entries.map(row)}
          </Box>
        </>
      )}
      {phase.at === 'failed' && <NoticeBox notice={{ severity: phase.signIn ? 'warning' : 'error', lines: [t(phase.signIn ? 'list.signInAgain' : 'list.failed')] }} />}
      {phase.at === 'downloading' && (
        <>
          <Typography sx={{ fontWeight: 600, color: 'text.primary', overflowWrap: 'anywhere' }}>{phase.entry.name || t('list.unnamed')}</Typography>
          <Progress
            text={t('list.downloading', { received: progressSizes(locale, phase.received, phase.entry.size).sent, total: sizeText(locale, phase.entry.size) })}
            fraction={phase.entry.size > 0 ? phase.received / phase.entry.size : undefined}
          />
        </>
      )}
      {phase.at === 'download-failed' && <NoticeBox notice={{ severity: phase.signIn ? 'warning' : 'error', lines: [t(phase.signIn ? 'list.signInAgain' : 'list.downloadFailed')] }} />}
    </Frame>
  );
}
