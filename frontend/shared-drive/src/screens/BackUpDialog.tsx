import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { appsWithOpenCompetition, type SafeReadStorage, type TabApp } from '@airq/shared-storage';
import type { ShellLocale } from '@airq/shared-shell/texts';
import { appNames, CancelButton, describeSaveFailure, focusInPlace, Frame, Line, NoticeBox, Progress, projectTexts, saveWarnings, useLeaveGuard, type Notice } from '@airq/shared-project-file/screens';
import { Alert, Box, Button, CircularProgress, Typography } from '@mui/material';
import BackupOutlined from '@mui/icons-material/BackupOutlined';
import OpenInNew from '@mui/icons-material/OpenInNew';
import Refresh from '@mui/icons-material/Refresh';
import { backUp, type BackUpOptions, type BackUpProgress, type BackUpResult } from '../backUp';
import { withBackupLock } from '../lock';
import { driveAddress } from '../names';
import type { DriveAccount } from '../types';
import type { SignInNote } from './BackupCard';
import { GoogleButton } from './GoogleButton';
import { noteOf } from './signInNote';
import { driveTexts, progressSizes, sizeText, whenText } from './texts';
import { useAccountState } from './useBackups';

export interface BackUpDialogProps {
  locale: ShellLocale;
  storage: SafeReadStorage;
  account: DriveAccount;
  competitionId: string;
  /** Shown under the title, so that nobody backs up another competition than they mean. */
  name: string;
  /** What the user has already said yes to by the button that opened the dialog. */
  allow?: Pick<BackUpOptions, 'allowExposed' | 'startAgain'>;
  isDesktop: boolean;
  /** The app this is shown in; it holds the competition itself, so it is no "other tab". */
  app?: TabApp;
  /** Store what the page still has in memory. False when something could not be stored. */
  savePending?: () => Promise<boolean>;
  /** The stored state of the backup may have changed; called before `onClose` as well. */
  onChanged: () => void;
  onClose: () => void;
}

type Allowed = Pick<BackUpOptions, 'allowExposed' | 'startAgain' | 'allowIncomplete' | 'saved' | 'mark'>;
type Phase =
  /** Nobody is signed in, or the permission has ended. */
  | { at: 'sign-in'; note: SignInNote | null; expired: boolean }
  | { at: 'flushing' }
  /** Another tab has the competition open; its unsaved work would be missing. */
  | { at: 'elsewhere'; apps: TabApp[] }
  | { at: 'running'; progress: BackUpProgress | null }
  | { at: 'other-tab' }
  | { at: 'unsaved' }
  | { at: 'result'; result: Exclude<BackUpResult, { status: 'cancelled' }> };

/**
 * Backs one competition up after a click: signs in when needed, prepares the file, checks
 * the Drive and sends. It goes by itself as far as nothing has to be decided, and stops
 * with a question when the backup would be incomplete, shared or would replace nothing.
 * Mount it to open it.
 */
export function BackUpDialog({ locale, storage, account, competitionId, name, allow, isDesktop, app, savePending, onChanged, onClose }: BackUpDialogProps) {
  const t = driveTexts(locale);
  const state = useAccountState(account);
  const [phase, setPhase] = useState<Phase>(() => (account.getState().status === 'signed-in' ? { at: 'flushing' } : { at: 'sign-in', note: null, expired: false }));
  const [cancelling, setCancelling] = useState(false);
  const running = useRef<AbortController | null>(null);
  /** Everything the user has said yes to in this dialog; it holds for the tries that follow. */
  const allowed = useRef<Allowed>({ ...allow });
  // Read when used: these are new functions at every render of the page around.
  const latest = useRef({ savePending, onChanged, onClose });
  useEffect(() => { latest.current = { savePending, onChanged, onClose }; });

  /** Send, with what has been allowed so far. `sure`: the other tab was asked about already. */
  const run = useCallback(async (sure = false) => {
    running.current?.abort();
    const controller = new AbortController();
    running.current = controller;
    const { signal } = controller;
    setCancelling(false);
    setPhase({ at: 'flushing' });
    const stored = await Promise.resolve(latest.current.savePending?.() ?? true).catch(() => false);
    if (signal.aborted) return;
    if (!stored) return setPhase({ at: 'unsaved' });
    if (!sure && !allowed.current.saved) {
      // Only a warning is lost when the browser cannot tell.
      const apps = (await appsWithOpenCompetition(competitionId).catch(() => [])).filter((other) => other !== app);
      if (signal.aborted) return;
      if (apps.length > 0) return setPhase({ at: 'elsewhere', apps });
    }
    setPhase({ at: 'running', progress: null });
    const result = await withBackupLock(competitionId, () => backUp({
      storage, send: account.send, competitionId, signal, ...allowed.current,
      onProgress: (progress) => { if (!signal.aborted) setPhase({ at: 'running', progress }); },
    })).catch((): BackUpResult => ({ status: 'failed', kind: 'bad-answer', reason: 'unexpected' }));
    if (running.current !== controller) return; // the dialog is gone, or a new try runs
    latest.current.onChanged();
    setCancelling(false);
    if (result === 'busy') setPhase({ at: 'other-tab' });
    else if (result.status === 'cancelled') latest.current.onClose();
    else if (result.status === 'failed' && result.kind === 'sign-in') setPhase({ at: 'sign-in', note: null, expired: true });
    else setPhase({ at: 'result', result });
  }, [storage, account, competitionId, app]);

  // Starts by itself when somebody is signed in already.
  const started = useRef(false);
  useEffect(() => {
    if (!started.current && account.getState().status === 'signed-in') {
      started.current = true;
      void run();
    }
    return () => running.current?.abort();
  }, [account, run]);

  /** Straight from the click, or the browser does not open Google's window. */
  const signIn = async () => {
    setPhase({ at: 'sign-in', note: null, expired: false });
    const result = await account.signIn();
    if (result.status === 'signed-in') {
      started.current = true;
      void run();
    } else setPhase({ at: 'sign-in', note: noteOf(result), expired: false });
  };

  const isSigningIn = state.status === 'signing-in';
  useLeaveGuard(phase.at === 'running');

  const cancel = () => {
    if (cancelling) return;
    if (isSigningIn) return account.cancelSignIn();
    if (phase.at === 'running') {
      // The answer of the running request is waited for, so that the state is stored right.
      setCancelling(true);
      running.current?.abort();
    } else {
      running.current?.abort();
      onClose();
    }
  };

  /** Say yes to something and try again. */
  const again = (more: Allowed = {}, sure = true) => {
    allowed.current = { ...allowed.current, ...more };
    void run(sure);
  };
  const main = (action: string, label: string, onClick: () => void, icon = <BackupOutlined />) => (
    <Button key={action} ref={focusInPlace} data-action={action} variant="contained" startIcon={icon} onClick={onClick}>{label}</Button>
  );
  const showOnDrive = (fileId: string) => (
    <Button key="show" data-action="show-on-drive" startIcon={<OpenInNew />} href={driveAddress({ id: fileId, isFolder: false })} target="_blank" rel="noopener noreferrer">{t('action.showOnDrive')}</Button>
  );
  const box = (severity: Notice['severity'], ...lines: string[]) => <NoticeBox notice={{ severity, lines }} />;

  /** What the phase shows, and its buttons besides Cancel or Close. */
  const content = (): { body: ReactNode; actions?: ReactNode; done?: boolean } => {
    if (phase.at === 'sign-in') {
      return {
        body: (
          <>
            <Line>{t('backup.intro')}</Line>
            {isSigningIn ? (
              <Box role="status" data-sign-in="waiting" sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
                <CircularProgress size={22} />
                <Typography sx={{ minWidth: 0 }}>{t(isDesktop ? 'signIn.waitingWindows' : 'signIn.waiting')}</Typography>
              </Box>
            ) : (
              <>
                {box(phase.expired ? 'warning' : 'info', t(phase.expired ? 'backup.signInAgain' : 'backup.signInFirst'))}
                {phase.note && <Alert severity={phase.note === 'blocked' ? 'info' : 'warning'} data-sign-in-note={phase.note}>{t(`signIn.${phase.note}`)}</Alert>}
              </>
            )}
          </>
        ),
        actions: !isSigningIn && <GoogleButton label={t('google.signIn')} onClick={() => void signIn()} />,
      };
    }
    if (phase.at === 'flushing') return { body: <><Line>{t('backup.intro')}</Line><Progress text={t('backup.flushing')} /></> };
    if (phase.at === 'elsewhere') {
      return {
        body: box('warning', projectTexts(locale)('saveWarning.elsewhere', { apps: appNames(locale, phase.apps) })),
        actions: main('send-anyway', t('action.backUpAnyway'), () => again()),
      };
    }
    if (phase.at === 'running') {
      const { progress } = phase;
      const sizes = progress?.phase === 'sending' ? progressSizes(locale, progress.sent, progress.total) : null;
      return {
        body: (
          <>
            <Line>{t('backup.intro')}</Line>
            {!progress && <Progress text={t('backup.starting')} />}
            {progress?.phase === 'reading' && (
              <Progress
                text={progress.total > 0 ? t('backup.reading', { done: progress.done, total: progress.total }) : t('backup.starting')}
                fraction={progress.total > 0 ? progress.done / progress.total : undefined}
              />
            )}
            {progress?.phase === 'checking' && <Progress text={t('backup.checking')} />}
            {progress?.phase === 'sending' && (
              <Box data-sending={progress.waiting ? 'waiting' : 'sending'}>
                <Progress text={t(progress.waiting ? 'backup.waiting' : 'backup.sending', sizes!)} fraction={progress.total > 0 ? progress.sent / progress.total : 0} />
              </Box>
            )}
            {progress?.phase === 'sending' && !isDesktop && <Typography variant="body2">{t('backup.keepOpen')}</Typography>}
          </>
        ),
      };
    }
    if (phase.at === 'other-tab') return { body: box('info', t('backup.otherTab')), done: true };
    if (phase.at === 'unsaved') return { body: box('error', t('backup.unsaved')), actions: main('retry', t('action.retry'), () => again({}, false), <Refresh />), done: true };

    const { result } = phase;
    switch (result.status) {
      case 'backed-up': {
        const { beside } = result;
        return {
          done: true,
          body: (
            <>
              <Alert severity="success" data-backed-up sx={{ '& .MuiAlert-message': { minWidth: 0, overflowWrap: 'anywhere' } }}>
                {t('backup.done')} {t('backup.file', { file: result.file.name })}
              </Alert>
              {beside && box('info', beside.from
                ? t('backup.beside', { when: whenText(locale, beside.at), from: t(`origin.${beside.from}`) })
                : t('backup.besideUnknown', { when: whenText(locale, beside.at) }))}
              {result.exposedAfter && box('warning', t('backup.exposedAfter'))}
            </>
          ),
          actions: result.exposedAfter && showOnDrive(result.file.id),
        };
      }
      case 'incomplete':
        return {
          body: (
            <>
              {saveWarnings(locale, result.saved).map((notice, at) => <NoticeBox key={at} notice={notice} />)}
              {box('warning', t('backup.incomplete'))}
            </>
          ),
          actions: main('send-anyway', t('backup.sendIncomplete'), () => again({ allowIncomplete: true, saved: result.saved, mark: result.mark })),
        };
      case 'exposed':
        return {
          body: box('warning', t(result.what === 'file' ? 'backup.exposedFile' : 'backup.exposedFolder')),
          actions: <>{showOnDrive(result.fileId)}{main('send-anyway', t('action.backUpAnyway'), () => again({ allowExposed: true }))}</>,
        };
      case 'gone':
        return { body: box('warning', t('backup.gone')), actions: main('send-again', t('action.backUpAgain'), () => again({ startAgain: true })) };
      case 'full':
        return {
          done: true,
          body: box('error', t('backup.full', { free: sizeText(locale, result.freeBytes), needed: sizeText(locale, result.neededBytes) })),
          actions: main('retry', t('action.retry'), () => again(), <Refresh />),
        };
      case 'not-saved':
        return {
          done: true,
          body: result.result.status === 'cancelled' ? null : <NoticeBox notice={describeSaveFailure(locale, result.result)} />,
          actions: main('retry', t('action.retry'), () => again({ saved: undefined, mark: undefined }, false), <Refresh />),
        };
      case 'too-large':
      case 'failed': {
        const kind = result.status === 'failed' ? result.kind : 'refused';
        const text = kind === 'offline' ? 'backup.failedOffline' : kind === 'busy' ? 'backup.failedBusy' : kind === 'full' ? 'backup.failedFull' : 'backup.failed';
        return { done: true, body: box('error', t(text)), actions: main('retry', t('action.retry'), () => again(), <Refresh />) };
      }
    }
  };

  const shown = content();
  return (
    <Frame
      name={`backup-${phase.at === 'result' ? phase.result.status : phase.at}`}
      title={t('backup.title')}
      onEscape={cancel}
      actions={(
        <>
          <CancelButton label={t(cancelling ? 'action.cancelling' : shown.done ? 'action.close' : 'action.cancel')} busy={cancelling} onClick={cancel} autoFocus={Boolean(shown.done) && !shown.actions} />
          {shown.actions}
        </>
      )}
    >
      <Typography sx={{ fontWeight: 600, color: 'text.primary', overflowWrap: 'anywhere' }}>{name}</Typography>
      {shown.body}
    </Frame>
  );
}
