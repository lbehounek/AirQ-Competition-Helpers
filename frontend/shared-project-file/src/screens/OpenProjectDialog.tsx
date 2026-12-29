import { useCallback, useEffect, useRef, useState } from 'react';
import type { CompetitionMetadata } from '@airq/competitions';
import { appsWithOpenCompetition, type SafeReadStorage, type TabApp } from '@airq/shared-storage';
import type { ShellLocale } from '@airq/shared-shell/texts';
import { Box, Button, Typography } from '@mui/material';
import ArchiveOutlined from '@mui/icons-material/ArchiveOutlined';
import Refresh from '@mui/icons-material/Refresh';
import UnarchiveOutlined from '@mui/icons-material/UnarchiveOutlined';
import type { ProjectProgress } from '../cancel';
import { checkProjectFile, type CheckedProject } from '../checkProject';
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
  /** Known to have neither a route nor a photo, so there is nothing to save. */
  isEmpty: boolean;
}

export interface OpenedProject {
  competition: CompetitionMetadata;
  /** The replaced competition could not be deleted and is still in the list. */
  oldStayed: boolean;
}

export interface OpenProjectDialogProps {
  locale: ShellLocale;
  storage: SafeReadStorage;
  file: PickedFile;
  /** Null on Windows, which keeps a library, and when nothing is open. */
  replaces: ReplacedCompetition | null;
  /** Deletes the replaced competition, together with closing it in other tabs. */
  deleteCompetition: (id: string) => Promise<unknown>;
  onOpened: (opened: OpenedProject) => void;
  onClose: () => void;
}

type Phase =
  | { at: 'checking'; progress: ProjectProgress | null }
  | { at: 'asking'; project: CheckedProject; openIn: TabApp[] }
  | { at: 'saving-old'; project: CheckedProject; openIn: TabApp[] }
  | { at: 'opening'; project: CheckedProject; progress: ProjectProgress | null }
  | { at: 'removing-old' }
  | { at: 'failed'; notice: Notice; project?: CheckedProject };

/**
 * Opens a competition from a file. Asks only when there is something to decide: missing
 * photos, or a competition on the web that would be deleted. Mount it to open it.
 *
 * The order protects the work: the file is checked whole, then written as a new
 * competition, and the old one is deleted only after that has succeeded.
 */
export function OpenProjectDialog({ locale, storage, file, replaces, deleteCompetition, onOpened, onClose }: OpenProjectDialogProps) {
  const t = projectTexts(locale);
  const [phase, setPhase] = useState<Phase>({ at: 'checking', progress: null });
  const [cancelling, setCancelling] = useState(false);
  const running = useRef<AbortController | null>(null);
  const context = { isWindows: windowsBridge() !== null, replaces: replaces?.name };

  /** Nothing more will be read. Not in a clean-up of an effect: React may mount twice. */
  const close = () => {
    running.current?.abort();
    file.close?.();
    onClose();
  };

  /** Write the checked file as a new competition, then remove the one it replaces. */
  const open = async (project: CheckedProject) => {
    const controller = new AbortController();
    running.current = controller;
    const { signal } = controller;
    setCancelling(false);
    setPhase({ at: 'opening', project, progress: null });
    const bridge = windowsBridge();
    const result = await openProject(storage, project, {
      fallbackName: t('fallbackName'),
      acceptMissingPhotos: true, // asked for before this
      replaces: replaces?.id,
      signal,
      onProgress: (progress) => { if (!signal.aborted) setPhase({ at: 'opening', project, progress }); },
      ...(bridge ? { list: windowsList(bridge), freeSpace: () => bridge.projectFile.freeSpace() } : {}),
    });
    if (running.current !== controller) return; // the dialog is gone
    setCancelling(false);
    if (result.status === 'opened') {
      file.close?.();
      let oldStayed = false;
      if (replaces) {
        setPhase({ at: 'removing-old' });
        await deleteCompetition(replaces.id).catch((error: unknown) => {
          console.error('The replaced competition was not deleted:', error);
          oldStayed = true;
        });
      }
      onOpened({ competition: result.competition, oldStayed });
    } else if (result.status === 'cancelled' && result.cleanedUp) close();
    else if (result.status !== 'photos-missing') {
      console.error('The competition was not opened:', result);
      setPhase({ at: 'failed', project, notice: describeOpenFailure(locale, result, context) });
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
      await open(project);
      return;
    }
    const openIn = replaces ? await appsWithOpenCompetition(replaces.id).catch(() => []) : [];
    if (!signal.aborted) setPhase({ at: 'asking', project, openIn });
    // One file, one check: nothing else can change behind the dialog.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file]);

  useEffect(() => {
    void check();
    return () => running.current?.abort();
  }, [check]);

  useLeaveGuard(phase.at === 'opening' || phase.at === 'removing-old');

  /** Stop what is running. Writing first removes what it has written, then closes. */
  const cancel = () => {
    if (cancelling || phase.at === 'removing-old') return;
    if (phase.at !== 'opening') return close();
    setCancelling(true);
    running.current?.abort();
  };

  if (phase.at === 'saving-old' && replaces) {
    const { project, openIn } = phase;
    return (
      <SaveProjectDialog
        locale={locale}
        storage={storage}
        competitionId={replaces.id}
        onContinue={() => void open(project)}
        onClose={() => setPhase({ at: 'asking', project, openIn })}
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
  const offersSave = asking !== null && replaces !== null && !replaces.isEmpty;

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
            disabled={phase.at === 'removing-old'}
            onClick={cancel}
          />
          {phase.at === 'failed' && phase.project && (
            <Button data-action="retry" variant="contained" startIcon={<Refresh />} onClick={() => void open(phase.project!)}>{t('action.retry')}</Button>
          )}
          {asking && (
            <Button
              data-action="open"
              variant={offersSave ? 'text' : 'contained'}
              color={offersSave ? 'error' : 'primary'}
              startIcon={<UnarchiveOutlined />}
              onClick={() => void open(asking.project)}
            >
              {t(offersSave ? 'open.withoutSaving' : missing ? 'open.submitWithout' : 'open.submit')}
            </Button>
          )}
          {asking && offersSave && (
            <Button data-action="save-first" variant="contained" startIcon={<ArchiveOutlined />} onClick={() => setPhase({ ...asking, at: 'saving-old' })}>
              {t('open.saveFirst')}
            </Button>
          )}
        </>
      )}
    >
      {phase.at === 'checking' && progress(phase.progress, 'open.checkingPhotos', 'open.checking')}
      {phase.at === 'opening' && progress(phase.progress, 'open.writing', 'open.writingStart')}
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
          {replaces && (offersSave
            ? <NoticeBox notice={{ severity: 'warning', lines: [t('open.replaces', { name: replaces.name })] }} />
            : <Line>{t('open.replacesEmpty', { name: replaces.name })}</Line>)}
          {replaces && asking.openIn.length > 0 && (
            <NoticeBox notice={{ severity: 'warning', lines: [t('open.replacesElsewhere', { name: replaces.name, apps: appNames(locale, asking.openIn) })] }} />
          )}
        </>
      )}
    </Frame>
  );
}
