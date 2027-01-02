import { useCallback, useEffect, useRef, useState } from 'react';
import type { CompetitionMetadata } from '@airq/competitions';
import type { SafeReadStorage } from '@airq/shared-storage';
import type { ShellLocale } from '@airq/shared-shell/texts';
import { Box, Button, Typography } from '@mui/material';
import Refresh from '@mui/icons-material/Refresh';
import UnarchiveOutlined from '@mui/icons-material/UnarchiveOutlined';
import type { ProjectProgress } from '../cancel';
import { checkProjectFile, type CheckedProject } from '../checkProject';
import { openProject } from '../openProject';
import type { PickedFile } from '../outside';
import { windowsBridge, windowsList } from '../windows';
import { classPrefix, describeCheckFailure, describeOpenFailure, openWarnings, type Notice } from './describe';
import { CancelButton, Frame, NoticeBox, Progress, useLeaveGuard } from './Frame';
import { dateText, projectTexts } from './texts';

export interface OpenProjectDialogProps {
  locale: ShellLocale;
  storage: SafeReadStorage;
  file: PickedFile;
  onOpened: (competition: CompetitionMetadata) => void;
  onClose: () => void;
}

type Phase =
  | { at: 'checking'; progress: ProjectProgress | null }
  | { at: 'asking'; project: CheckedProject }
  | { at: 'opening'; progress: ProjectProgress | null }
  /** From here on it cannot be cancelled any more. */
  | { at: 'finishing' }
  | { at: 'failed'; notice: Notice; retry?: () => void };

/**
 * Opens a competition from a file. Asks only when there is something to decide: photos
 * or the discipline are missing in it. Mount it to open it.
 *
 * The file is checked whole and then written as one more competition, on the web as in the
 * Windows app. Nothing stored is touched: the web used to delete the competition open until
 * then, and the owner decided that it stays among the older ones (2026-12-30).
 */
export function OpenProjectDialog({ locale, storage, file, onOpened, onClose }: OpenProjectDialogProps) {
  const t = projectTexts(locale);
  const [phase, setPhase] = useState<Phase>({ at: 'checking', progress: null });
  const [cancelling, setCancelling] = useState(false);
  const running = useRef<AbortController | null>(null);
  /** Too late to cancel. Not read from `phase`, which a click may still see as it was. */
  const isLastStep = useRef(false);
  const context = { isWindows: windowsBridge() !== null };

  /** Nothing more will be read. Not in a clean-up of an effect: React may mount twice. */
  const close = () => {
    running.current?.abort();
    file.close?.();
    onClose();
  };

  /** Write the checked file as a new competition. */
  const open = async (project: CheckedProject) => {
    const controller = new AbortController();
    running.current = controller;
    const { signal } = controller;
    isLastStep.current = false;
    setCancelling(false);
    setPhase({ at: 'opening', progress: null });
    const bridge = windowsBridge();
    const result = await openProject(storage, project, {
      fallbackName: t('fallbackName'),
      acceptMissingPhotos: true, // asked for before this
      signal,
      onProgress: (progress) => { if (!signal.aborted) setPhase({ at: 'opening', progress }); },
      onLastStep: () => {
        isLastStep.current = true;
        setPhase({ at: 'finishing' });
      },
      ...(bridge ? { list: windowsList(bridge), freeSpace: () => bridge.projectFile.freeSpace() } : {}),
    });
    if (running.current !== controller) return; // the dialog is gone
    setCancelling(false);
    if (result.status === 'opened') {
      file.close?.();
      onOpened(result.competition);
    } else if (result.status === 'cancelled' && result.cleanedUp) close();
    else if (result.status !== 'photos-missing') {
      console.error('The competition was not opened:', result);
      setPhase({
        at: 'failed',
        notice: describeOpenFailure(locale, result, context),
        // A file that is gone has to be chosen again.
        retry: result.status === 'unreadable' ? undefined : () => void open(project),
      });
    }
  };

  /** Read the whole file; go on by itself when there is nothing to ask. */
  const check = useCallback(async () => {
    const controller = new AbortController();
    running.current = controller;
    const { signal } = controller;
    const result = await checkProjectFile(file.content, {
      signal,
      onProgress: (progress) => { if (!signal.aborted) setPhase({ at: 'checking', progress }); },
    });
    if (signal.aborted || result.status === 'cancelled') return;
    if (result.status !== 'ok') {
      console.error('The file cannot be opened:', result);
      setPhase({ at: 'failed', notice: describeCheckFailure(locale, result, context) });
      return;
    }
    const { project } = result;
    if (project.leftBehind.length > 0) console.warn('Not known by this version:', project.leftBehind);
    if (openWarnings(locale, project).length > 0) return setPhase({ at: 'asking', project });
    await open(project);
    // One file, one check: what else can change is read when it is needed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file]);

  useEffect(() => {
    void check();
    return () => running.current?.abort();
  }, [check]);

  const isEnding = phase.at === 'finishing';
  useLeaveGuard(phase.at === 'opening' || isEnding);

  /** Stop what is running. Writing first removes what it has written, then closes. */
  const cancel = () => {
    if (cancelling || isEnding || isLastStep.current) return;
    if (phase.at !== 'opening') return close();
    setCancelling(true);
    running.current?.abort();
  };

  /** Text and bar of a long step, by photos as soon as their number is known. */
  const progress = (current: ProjectProgress | null, counted: 'open.checkingPhotos' | 'open.writing', plain: 'open.checking' | 'open.writingStart') => {
    const { done = 0, total = 0 } = current ?? {};
    return <Progress text={total > 0 ? t(counted, { done, total }) : t(plain)} fraction={total > 0 ? done / total : undefined} />;
  };

  const asking = phase.at === 'asking' ? phase : null;
  const missing = (asking?.project.photoProblems.length ?? 0) > 0;

  return (
    <Frame
      name="open"
      title={t('open.title')}
      onEscape={cancel}
      actions={(
        <>
          <CancelButton
            // The safe answer has the focus: Enter must not leave photos out.
            key={phase.at}
            autoFocus={asking !== null || phase.at === 'failed'}
            label={t(cancelling ? 'action.cancelling' : phase.at === 'failed' ? 'action.close' : 'action.cancel')}
            busy={cancelling}
            disabled={isEnding}
            onClick={cancel}
          />
          {phase.at === 'failed' && phase.retry && (
            <Button data-action="retry" variant="contained" startIcon={<Refresh />} onClick={phase.retry}>{t('action.retry')}</Button>
          )}
          {asking && (
            <Button
              data-action="open"
              variant="contained"
              startIcon={<UnarchiveOutlined />}
              onClick={() => void open(asking.project)}
            >
              {t(missing ? 'open.submitWithout' : 'open.submit')}
            </Button>
          )}
        </>
      )}
    >
      {phase.at === 'checking' && progress(phase.progress, 'open.checkingPhotos', 'open.checking')}
      {phase.at === 'opening' && progress(phase.progress, 'open.writing', 'open.writingStart')}
      {phase.at === 'finishing' && <Progress text={t('open.finishing')} />}
      {phase.at === 'failed' && <NoticeBox notice={phase.notice} />}
      {asking && (
        <>
          <Box>
            <Typography sx={{ fontWeight: 600, color: 'text.primary', overflowWrap: 'anywhere' }}>{asking.project.name || file.name}</Typography>
            <Typography variant="body2">
              {classPrefix(locale, asking.project)}{t('open.summary', { date: dateText(locale, asking.project.savedAt), count: asking.project.photoCount })}
            </Typography>
          </Box>
          {openWarnings(locale, asking.project).map((notice, at) => <NoticeBox key={at} notice={notice} />)}
        </>
      )}
    </Frame>
  );
}
