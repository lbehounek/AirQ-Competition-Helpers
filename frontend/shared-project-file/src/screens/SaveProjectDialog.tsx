import { useCallback, useEffect, useRef, useState } from 'react';
import { appsWithOpenCompetition, competitionTab, type SafeReadStorage, type TabApp } from '@airq/shared-storage';
import type { ShellLocale } from '@airq/shared-shell/texts';
import { Alert, Button, CircularProgress } from '@mui/material';
import ArchiveOutlined from '@mui/icons-material/ArchiveOutlined';
import ArrowForward from '@mui/icons-material/ArrowForward';
import Refresh from '@mui/icons-material/Refresh';
import { toBlob } from '../bytes';
import type { ProjectProgress } from '../cancel';
import type { LayoutMode } from '../documents';
import { fileNameBeside } from '../names';
import { choosesPlace, writeInBrowser, writeOnWindows, type WriteResult } from '../outside';
import { saveProject } from '../saveProject';
import { windowsBridge, windowsPhotoReader } from '../windows';
import { describeSaveFailure, describeWriteFailure, saveWarnings, type Notice, type SavedProject } from './describe';
import { CancelButton, focusInPlace, Frame, Line, NoticeBox, Progress, useLeaveGuard } from './Frame';
import { projectTexts, sizeText } from './texts';

export interface SaveProjectDialogProps {
  locale: ShellLocale;
  storage: SafeReadStorage;
  competitionId: string;
  /** The app this is shown in; it holds the competition itself, so it is no "other tab". */
  app?: TabApp;
  /** The layout the editor prints in; other pages leave it out. */
  layoutMode?: LayoutMode;
  /**
   * Store what the page still has in memory. False when something could not be stored:
   * no file is made then, because it would silently miss it.
   */
  savePending?: () => Promise<boolean>;
  /**
   * Somebody waits for the file: instead of closing, the dialog offers to continue. They
   * learn whether it is `written`, or only `handed-over` to the browser as a download.
   */
  onContinue?: (written: Written['status']) => void;
  /**
   * Name of the file this competition makes room for. It must not be overwritten: the
   * user is about to open it, and it may be their only copy of an older state.
   */
  openedFile?: string;
  onClose: () => void;
}

type Written = Extract<WriteResult, { fileName: string }>;
type Phase =
  | { at: 'pending' }
  | { at: 'reading'; progress: ProjectProgress | null }
  | { at: 'ready'; saved: SavedProject; openIn: TabApp[] }
  | { at: 'writing'; saved: SavedProject; openIn: TabApp[]; fraction: number | null }
  | { at: 'done'; saved: SavedProject; openIn: TabApp[]; written: Written }
  | { at: 'failed'; notice: Notice };

/**
 * Saves one competition to a file: prepares it at once, says what is missing in it, and
 * writes it after a click. Mount it to open it.
 *
 * WHY the click comes after the preparation: browsers show their window for saving only
 * right after a click, and they empty the chosen file at once. An older backup would be
 * gone before the user had read that three photos are missing in the new one.
 */
export function SaveProjectDialog({ locale, storage, competitionId, app, layoutMode, savePending, onContinue, openedFile, onClose }: SaveProjectDialogProps) {
  const t = projectTexts(locale);
  const [phase, setPhase] = useState<Phase>({ at: 'pending' });
  const [cancelling, setCancelling] = useState(false);
  /** The running preparation or writing. A new one, or closing the dialog, stops it. */
  const running = useRef<AbortController | null>(null);
  // Read when used: these are new functions at every render of the page around.
  const latest = useRef({ savePending, layoutMode, onClose });
  useEffect(() => { latest.current = { savePending, layoutMode, onClose }; });

  /** Read the whole competition. Ends in `ready` or `failed`, or closes when cancelled. */
  const prepare = useCallback(async () => {
    running.current?.abort();
    const controller = new AbortController();
    running.current = controller;
    const { signal } = controller;
    setPhase({ at: 'pending' });
    setCancelling(false);
    const stored = await Promise.resolve(latest.current.savePending?.() ?? true).catch((error: unknown) => {
      console.error('The last changes were not saved:', error);
      return false;
    });
    if (signal.aborted) return;
    if (!stored) return setPhase({ at: 'failed', notice: describeSaveFailure(locale, { status: 'unsaved' }) });

    setPhase({ at: 'reading', progress: null });
    const bridge = windowsBridge();
    // Only a warning is lost when the browser cannot tell.
    const openIn = (await appsWithOpenCompetition(competitionId).catch(() => [])).filter((other) => other !== app);
    const result = await saveProject(storage, competitionId, {
      savedBy: { platform: bridge ? 'windows' : 'web' },
      layoutMode: latest.current.layoutMode,
      signal,
      onProgress: (progress) => { if (!signal.aborted) setPhase({ at: 'reading', progress }); },
      ...(bridge ? { readPhoto: windowsPhotoReader(bridge) } : {}),
    });
    if (signal.aborted) return;
    if (result.status === 'saved') {
      if (result.leftBehind.length > 0) console.warn('Not saved to the file:', result.leftBehind);
      const fileName = openedFile === undefined ? result.fileName : fileNameBeside(result.fileName, openedFile, new Date());
      setPhase({ at: 'ready', saved: { ...result, fileName }, openIn });
    } else if (result.status === 'cancelled') latest.current.onClose();
    else {
      console.error('The competition was not saved to a file:', result);
      setPhase({ at: 'failed', notice: describeSaveFailure(locale, result) });
    }
    // The language cannot change behind a dialog, so it does not start anew because of it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storage, competitionId, app, openedFile]);

  useEffect(() => {
    void prepare();
    return () => running.current?.abort();
  }, [prepare]);

  /** Let the user choose the place and write the file there. */
  const write = async (saved: SavedProject, openIn: TabApp[]) => {
    const controller = new AbortController();
    running.current = controller;
    setCancelling(false);
    setPhase({ at: 'writing', saved, openIn, fraction: null });
    const options = {
      signal: controller.signal,
      onProgress: (fraction: number) => { if (!controller.signal.aborted) setPhase({ at: 'writing', saved, openIn, fraction }); },
    };
    const bridge = windowsBridge();
    const writing = bridge
      ? writeOnWindows(bridge, saved.file, saved.fileName, { ...options, competitionId })
      : toBlob(saved.file).then((file) => writeInBrowser(file, saved.fileName, options));
    // Another tab gets the competition only then: it would close this dialog, and with it
    // the file. One the user has cancelled is no loss.
    competitionTab.waitForFile(writing.then(({ status }) => status !== 'failed' && status !== 'not-enough-space'));
    const result = await writing;
    if (running.current !== controller) return; // the dialog is gone
    setCancelling(false);
    if (result.status === 'cancelled') setPhase({ at: 'ready', saved, openIn });
    else if (result.status === 'written' || result.status === 'handed-over') setPhase({ at: 'done', saved, openIn, written: result });
    else {
      console.error('The file was not written:', result);
      setPhase({ at: 'failed', notice: describeWriteFailure(locale, result) });
    }
  };

  // While the window for choosing the place is open, that window has the way back.
  const isChoosing = phase.at === 'writing' && phase.fraction === null;
  useLeaveGuard(phase.at === 'writing');

  /** Preparing is cancelled by leaving; writing returns to the finished preparation. */
  const cancel = () => {
    if (isChoosing || cancelling) return;
    if (phase.at === 'writing') {
      setCancelling(true);
      running.current?.abort();
    } else {
      running.current?.abort();
      onClose();
    }
  };

  const warnings = phase.at === 'ready' || phase.at === 'writing' ? saveWarnings(locale, phase.saved, phase.openIn) : [];
  const total = phase.at === 'reading' ? phase.progress?.total ?? 0 : 0;

  const main = () => {
    if (phase.at === 'failed') {
      return <Button key="retry" data-action="retry" variant="contained" startIcon={<Refresh />} onClick={() => void prepare()}>{t('action.retry')}</Button>;
    }
    if (phase.at === 'done') {
      return onContinue && (
        <Button key="continue" ref={focusInPlace} data-action="continue" variant="contained" startIcon={<ArrowForward />} onClick={() => onContinue(phase.written.status)}>
          {t('save.continue')}
        </Button>
      );
    }
    const isBusy = phase.at !== 'ready';
    return (
      <Button
        // Mounted anew when it becomes usable, which is when it takes the focus.
        key={isBusy ? 'busy' : 'ready'}
        ref={isBusy ? undefined : focusInPlace}
        data-action="write"
        variant="contained"
        disabled={isBusy}
        startIcon={isBusy ? <CircularProgress size={18} color="inherit" /> : <ArchiveOutlined />}
        onClick={() => { if (phase.at === 'ready') void write(phase.saved, phase.openIn); }}
      >
        {t(warnings.length > 0 ? 'save.submitAnyway' : 'save.submit')}
      </Button>
    );
  };

  return (
    <Frame
      name="save"
      title={t('save.title')}
      onEscape={cancel}
      actions={(
        <>
          <CancelButton
            label={t(cancelling ? 'action.cancelling' : phase.at === 'done' || phase.at === 'failed' ? 'action.close' : 'action.cancel')}
            busy={cancelling}
            disabled={isChoosing}
            onClick={cancel}
          />
          {phase.at === 'done' && phase.written.status === 'handed-over' && (
            <Button data-action="again" startIcon={<ArchiveOutlined />} onClick={() => void write(phase.saved, phase.openIn)}>{t('save.again')}</Button>
          )}
          {main()}
        </>
      )}
    >
      {phase.at === 'failed' ? <NoticeBox notice={phase.notice} /> : phase.at === 'done' ? (
        <>
          <Alert severity="success" sx={{ '& .MuiAlert-message': { minWidth: 0, overflowWrap: 'anywhere' } }}>
            {t(phase.written.status === 'written' ? 'save.written' : 'save.handedOver', { file: phase.written.fileName })}
          </Alert>
          {phase.written.status === 'handed-over' && (
            <NoticeBox notice={{ severity: 'warning', lines: [t('save.handedOverCheck'), ...(openedFile === undefined ? [] : [t('save.handedOverStays')])] }} />
          )}
        </>
      ) : (
        <>
          <Line>{t('save.intro')}</Line>
          {phase.at === 'pending' && <Progress text={t('save.flushing')} />}
          {phase.at === 'reading' && (
            <Progress
              text={total > 0 ? t('save.reading', { done: phase.progress!.done, total }) : t('save.starting')}
              fraction={total > 0 ? phase.progress!.done / total : undefined}
            />
          )}
          {warnings.map((notice, at) => <NoticeBox key={at} notice={notice} />)}
          {phase.at === 'ready' && openedFile !== undefined && choosesPlace() && (
            <NoticeBox notice={{ severity: 'warning', lines: [t('save.notOver', { file: openedFile })] }} />
          )}
          {phase.at === 'ready' && <Line>{t('save.ready', { count: phase.saved.photoCount, size: sizeText(locale, phase.saved.file.size) })}</Line>}
          {phase.at === 'writing' && (
            <Progress
              text={phase.fraction === null ? t('save.choosing') : t('save.writing', { percent: Math.round(phase.fraction * 100) })}
              fraction={phase.fraction ?? undefined}
            />
          )}
        </>
      )}
      {phase.at !== 'failed' && <NoticeBox notice={{ severity: 'info', lines: [t('save.solution')] }} />}
    </Frame>
  );
}
