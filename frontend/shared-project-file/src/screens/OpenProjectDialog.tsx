import { useCallback, useEffect, useRef, useState } from 'react';
import type { CompetitionMetadata } from '@airq/competitions';
import type { SafeReadStorage } from '@airq/shared-storage';
import type { ShellLocale } from '@airq/shared-shell/texts';
import { Box, Button, Typography } from '@mui/material';
import ArchiveOutlined from '@mui/icons-material/ArchiveOutlined';
import Refresh from '@mui/icons-material/Refresh';
import UnarchiveOutlined from '@mui/icons-material/UnarchiveOutlined';
import type { ProjectProgress } from '../cancel';
import { checkProjectFile, type CheckedProject } from '../checkProject';
import { hasNews, type CompetitionState } from '../competitionState';
import { openProject } from '../openProject';
import type { PickedFile } from '../outside';
import { windowsBridge, windowsList } from '../windows';
import { appNames, describeCheckFailure, describeOpenFailure, openWarnings, type Notice } from './describe';
import { CancelButton, Frame, Line, NoticeBox, Progress, useLeaveGuard } from './Frame';
import { SaveProjectDialog } from './SaveProjectDialog';
import { dateText, projectTexts } from './texts';

/** The competition open on the web now. An opened file takes its place. */
export interface ReplacedCompetition {
  id: string;
  name: string;
  /**
   * How it is NOW. Asked right before every decision, because what the page around knows
   * may be hours old. Never rejects.
   */
  readState: () => Promise<CompetitionState>;
  /**
   * Delete it, together with closing it in other tabs, unless it is no longer as it was
   * in `agreed`.
   */
  remove: (agreed: CompetitionState) => Promise<'deleted' | 'changed'>;
}

/**
 * Why the replaced competition is still there:
 * - `failed`    it could not be deleted
 * - `changed`   somebody has worked in it since the user agreed to lose it
 * - `download`  its file is a download, which reads the photos from the storage until it
 *               ends, and the browser never tells when that is
 */
export type OldStayed = 'failed' | 'changed' | 'download';

export interface OpenedProject {
  competition: CompetitionMetadata;
  /** Set when the replaced competition is still in the list. */
  oldStayed?: OldStayed;
}

export interface OpenProjectDialogProps {
  locale: ShellLocale;
  storage: SafeReadStorage;
  file: PickedFile;
  /** Null on Windows, which keeps a library, and when nothing is open. */
  replaces: ReplacedCompetition | null;
  onOpened: (opened: OpenedProject) => void;
  onClose: () => void;
}

type Phase =
  | { at: 'checking'; progress: ProjectProgress | null }
  /** `old` is null when nothing is replaced; `changed` when this is asked again because of news. */
  | { at: 'asking'; project: CheckedProject; old: CompetitionState | null; changed?: boolean }
  | { at: 'saving-old'; project: CheckedProject; old: CompetitionState }
  | { at: 'opening'; progress: ProjectProgress | null }
  /** From here on it cannot be cancelled any more. */
  | { at: 'finishing' }
  | { at: 'removing-old' }
  | { at: 'failed'; notice: Notice; retry?: () => void };

/** What the user has decided about the competition to be replaced. */
type Decision = { old: 'none' } | { old: 'keep' } | { old: 'delete'; agreed: CompetitionState };

/**
 * Opens a competition from a file. Asks only when there is something to decide: missing
 * photos, or a competition on the web that would be deleted. Mount it to open it.
 *
 * The order protects the work: the file is checked whole, then written as a new
 * competition, and the old one is deleted only after that has succeeded and only as the
 * user knew it: with news in it, it is asked about again or stays.
 */
export function OpenProjectDialog({ locale, storage, file, replaces, onOpened, onClose }: OpenProjectDialogProps) {
  const t = projectTexts(locale);
  const [phase, setPhase] = useState<Phase>({ at: 'checking', progress: null });
  const [cancelling, setCancelling] = useState(false);
  const running = useRef<AbortController | null>(null);
  /** Too late to cancel. Not read from `phase`, which a click may still see as it was. */
  const isLastStep = useRef(false);
  /** The replaced competition as it was when its file was made. */
  const saved = useRef<CompetitionState | null>(null);
  const context = { isWindows: windowsBridge() !== null, replaces: replaces?.name };

  /** Nothing more will be read. Not in a clean-up of an effect: React may mount twice. */
  const close = () => {
    running.current?.abort();
    file.close?.();
    onClose();
  };

  /** Ask about the checked file, with the replaced competition as it is now. */
  const ask = async (project: CheckedProject, signal: AbortSignal) => {
    const old = replaces && (await replaces.readState());
    if (!signal.aborted) setPhase({ at: 'asking', project, old });
  };

  /** Write the checked file as a new competition, then remove the one it replaces. */
  const open = async (project: CheckedProject, decision: Decision) => {
    const controller = new AbortController();
    running.current = controller;
    const { signal } = controller;
    isLastStep.current = false;
    setCancelling(false);
    setPhase({ at: 'opening', progress: null });
    if (replaces && decision.old === 'delete') {
      // The question may have been on screen for an hour, and the file saved before it.
      const now = await replaces.readState();
      if (running.current !== controller) return;
      if (signal.aborted) return close();
      if (hasNews(decision.agreed, now)) return setPhase({ at: 'asking', project, old: now, changed: true });
    }
    const bridge = windowsBridge();
    const result = await openProject(storage, project, {
      fallbackName: t('fallbackName'),
      acceptMissingPhotos: true, // asked for before this
      // One that stays keeps its name, so that the two can be told apart.
      replaces: decision.old === 'delete' ? replaces?.id : undefined,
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
      let oldStayed: OldStayed | undefined = decision.old === 'keep' ? 'download' : undefined;
      if (replaces && decision.old === 'delete') {
        // Aborted here means the page has taken the dialog away: nobody would see it.
        if (signal.aborted) oldStayed = 'failed';
        else {
          setPhase({ at: 'removing-old' });
          oldStayed = await replaces.remove(decision.agreed).then(
            (outcome) => (outcome === 'changed' ? 'changed' : undefined),
            (error: unknown) => {
              console.error('The replaced competition was not deleted:', error);
              return 'failed';
            },
          );
        }
      }
      onOpened({ competition: result.competition, oldStayed });
    } else if (result.status === 'cancelled' && result.cleanedUp) close();
    else if (result.status !== 'photos-missing') {
      console.error('The competition was not opened:', result);
      setPhase({
        at: 'failed',
        notice: describeOpenFailure(locale, result, context),
        // A file that is gone has to be chosen again.
        retry: result.status === 'unreadable' ? undefined : () => void open(project, decision),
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
    if (!replaces && openWarnings(locale, project).length === 0) {
      await open(project, { old: 'none' });
      return;
    }
    await ask(project, signal);
    // One file, one check: what else can change is read when it is needed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file]);

  useEffect(() => {
    void check();
    return () => running.current?.abort();
  }, [check]);

  const isEnding = phase.at === 'finishing' || phase.at === 'removing-old';
  useLeaveGuard(phase.at === 'opening' || isEnding);

  /** Stop what is running. Writing first removes what it has written, then closes. */
  const cancel = () => {
    if (cancelling || isEnding || isLastStep.current) return;
    if (phase.at !== 'opening') return close();
    setCancelling(true);
    running.current?.abort();
  };

  if (phase.at === 'saving-old' && replaces) {
    const { project, old } = phase;
    return (
      <SaveProjectDialog
        locale={locale}
        storage={storage}
        competitionId={replaces.id}
        openedFile={file.name}
        // Read before the file is made, again at every new try: a change during the
        // saving may be missing in the file and has to count as news.
        savePending={async () => {
          saved.current = await replaces.readState();
          return true;
        }}
        onContinue={(written) => void open(project, written === 'written' && saved.current
          ? { old: 'delete', agreed: saved.current }
          : { old: 'keep' })}
        onClose={() => setPhase({ at: 'asking', project, old })}
      />
    );
  }

  /** Text and bar of a long step, by photos as soon as their number is known. */
  const progress = (current: ProjectProgress | null, counted: 'open.checkingPhotos' | 'open.writing', plain: 'open.checking' | 'open.writingStart') => {
    const { done = 0, total = 0 } = current ?? {};
    return <Progress text={total > 0 ? t(counted, { done, total }) : t(plain)} fraction={total > 0 ? done / total : undefined} />;
  };

  const asking = phase.at === 'asking' ? phase : null;
  const missing = (asking?.project.photoProblems.length ?? 0) > 0;
  const offersSave = asking?.old?.isEmpty === false;

  return (
    <Frame
      name="open"
      title={t('open.title')}
      onEscape={cancel}
      actions={(
        <>
          <CancelButton
            // The safe answer has the focus: Enter must not delete a competition.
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
              variant={offersSave ? 'text' : 'contained'}
              color={offersSave ? 'error' : 'primary'}
              startIcon={<UnarchiveOutlined />}
              onClick={() => void open(asking.project, asking.old ? { old: 'delete', agreed: asking.old } : { old: 'none' })}
            >
              {t(offersSave ? 'open.withoutSaving' : missing ? 'open.submitWithout' : 'open.submit')}
            </Button>
          )}
          {asking?.old && offersSave && (
            <Button data-action="save-first" variant="contained" startIcon={<ArchiveOutlined />} onClick={() => setPhase({ at: 'saving-old', project: asking.project, old: asking.old! })}>
              {t('open.saveFirst')}
            </Button>
          )}
        </>
      )}
    >
      {phase.at === 'checking' && progress(phase.progress, 'open.checkingPhotos', 'open.checking')}
      {phase.at === 'opening' && progress(phase.progress, 'open.writing', 'open.writingStart')}
      {phase.at === 'finishing' && <Progress text={t('open.finishing')} />}
      {phase.at === 'removing-old' && <Progress text={t('open.removingOld')} />}
      {phase.at === 'failed' && <NoticeBox notice={phase.notice} />}
      {asking && (
        <>
          <Box>
            <Typography sx={{ fontWeight: 600, color: 'text.primary', overflowWrap: 'anywhere' }}>{asking.project.name || file.name}</Typography>
            <Typography variant="body2">
              {t('open.summary', { date: dateText(locale, asking.project.savedAt), count: asking.project.photoCount })}
            </Typography>
          </Box>
          {openWarnings(locale, asking.project).map((notice, at) => <NoticeBox key={at} notice={notice} />)}
          {replaces && asking.changed && <NoticeBox notice={{ severity: 'info', lines: [t('open.changed', { name: replaces.name })] }} />}
          {replaces && (offersSave
            ? <NoticeBox notice={{ severity: 'warning', lines: [t('open.replaces', { name: replaces.name })] }} />
            : <Line>{t('open.replacesEmpty', { name: replaces.name })}</Line>)}
          {replaces && asking.old && asking.old.openIn.length > 0 && (
            <NoticeBox notice={{ severity: 'warning', lines: [t('open.replacesElsewhere', { name: replaces.name, apps: appNames(locale, asking.old.openIn) })] }} />
          )}
        </>
      )}
    </Frame>
  );
}
