import { useCallback, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { Alert, Box, Button, Slide } from '@mui/material';
import { DoneAll, Undo } from '@mui/icons-material';
import { PhotoEditorApi } from './PhotoEditorApi';
import { PhotoControls } from './PhotoControls';
import { DialogHeader } from './photoDialog/DialogHeader';
import { PhotoStage } from './photoDialog/PhotoStage';
import { formatSetting, settingName } from './photoDialog/editValues';
import { SIDE_BY_SIDE } from './photoDialog/layout';
import { MESSAGES_IN_FLOW } from './messagesInFlow';
import { useDebouncedCommit } from '../hooks/useDebouncedCommit';
import { useEditReport } from '../hooks/useEditReport';
import { usePlural } from '../hooks/usePlural';
import { useShownFor } from '../hooks/useShownFor';
import { useI18n } from '../contexts/I18nContext';
import { reportAppliedToAll } from '../usageReports';
import type { ApiPhoto } from '../types/api';
import { sameSetting, type CanvasSetting, type CanvasState, type LabelPosition } from '../utils/canvasStatePatch';

/** How long "set on 14 photos" stays: long enough to read it and reach "Undo", then the photo is free again. */
const BULK_MESSAGE_MS = 8_000;

/**
 * The photo dialog: its header, the photo with previous / next, and the column of
 * controls. It fills the window it is given; `AppApi` owns only the frame.
 *
 * WHY this is its own component rather than inline JSX in `AppApi`: it owns
 * the LIVE PREVIEW of an in-progress edit. A slider drag fires ~60 updates a
 * second, and while that state lived in `AppApi` every one of them re-rendered
 * the whole app — which means every mounted grid and candidate-tray canvas
 * redrew, because `AspectRatioContext.getCanvasSize` hands back a fresh object
 * each render and that object sits in `PhotoEditorApi`'s render dependencies.
 * Holding the preview here confines per-pointermove work to this subtree: one
 * canvas plus the controls. Only the COMMIT (debounced, once per interaction)
 * reaches `AppApi` and the persistence layer.
 */
export interface PhotoEditorModalBodyProps {
  /** The photo under edit, its bucket, and its printed label. Never null — the caller renders this component only when a photo is selected. */
  selected: {
    photo: ApiPhoto;
    setKey: 'set1' | 'set2' | 'candidates';
    label: string;
  };
  /** Discipline of the set, so the editor sizes the burned-in label correctly. */
  sessionMode?: 'track' | 'turningpoint';
  /** Persist a canvas-state DELTA for one photo. Called once per interaction, not once per frame. */
  onUpdate: (
    setKey: 'set1' | 'set2' | 'candidates',
    photoId: string,
    delta: Partial<CanvasState>,
  ) => void;
  onClose: () => void;
  /** 0-based position of this photo within `modalCount`, for "5 of 8" in the header. */
  modalIndex: number;
  modalCount: number;
  canPrev: boolean;
  canNext: boolean;
  onNavigate: (dir: -1 | 1) => void;
  onStartTour: () => void;
  /** Fan a numeric setting out to every photo. Absent → the button is hidden. */
  applySettingToAll?: (setting: CanvasSetting, value: number) => void;
  /** Fan the label corner out to every photo. Absent → the button is hidden. */
  applyLabelPositionToAll?: (position: LabelPosition) => void;
  /** How many photos such a fan-out changes, for the message after it. */
  photosOnSheets: number;
  /**
   * The newest step of the user when it is such a fan-out, and how to take it back. The
   * message after the fan-out offers it. Null when something else is the newest.
   */
  bulkStep?: { id: number; undo: () => void } | null;
  /**
   * What was taken back or made again while the photo is open. Shown over the photo: at the
   * bottom of the window it covered the controls, and the page behind the dialog is hidden
   * from a screen reader (2026-12-31).
   */
  message?: ReactNode;
}

/** The message after a fan-out. */
interface BulkMessage {
  text: string;
  /** The step that was the newest before it. The same one after it = nothing has changed. */
  before: number | undefined;
}

export function PhotoEditorModalBody({
  selected,
  sessionMode,
  onUpdate,
  onClose,
  modalIndex,
  modalCount,
  canPrev,
  canNext,
  onNavigate,
  onStartTour,
  applySettingToAll,
  applyLabelPositionToAll,
  photosOnSheets,
  bulkStep = null,
  message,
}: PhotoEditorModalBodyProps) {
  const { t } = useI18n();
  const plural = usePlural();
  const titleId = useId();
  /** What "use on all" has just done; the other photos are behind the dialog. */
  const [bulkMessage, showBulkMessage] = useShownFor<BulkMessage>(BULK_MESSAGE_MS);
  /** The step the message is about, once it is stored; its button must not take back another one. */
  const [toldStep, setToldStep] = useState<number | null>(null);
  const toldNow = bulkMessage && bulkStep && bulkStep.id !== bulkMessage.before ? bulkStep.id : null;
  if (toldNow !== null && toldNow !== toldStep) setToldStep(toldNow);
  // Taken back, by the button or by Ctrl+Z: "set on 14 photos" is not true any more.
  const isTakenBack = toldStep !== null && toldNow === null;

  // Moved down from AppApi: both flags are read ONLY inside the modal, so
  // toggling them no longer has to re-render the grid.
  const [showOriginal, setShowOriginal] = useState(false);
  const [circleMode, setCircleMode] = useState(false);

  /**
   * The un-persisted, in-flight edit. Keyed by photo id so a stale overlay
   * left behind by prev/next is ignored on sight — no effect, no cleanup race.
   */
  const [preview, setPreview] = useState<{ photoId: string; patch: Partial<CanvasState> } | null>(null);

  const photoId = selected.photo.id;

  /** What this dialog has stored last, to tell its own changes of the photo from those made elsewhere. */
  const [sent, setSent] = useState<{ photoId: string; patch: Partial<CanvasState> } | null>(null);
  const [stored, setStored] = useState(selected.photo);
  // The stored photo has changed to something this dialog did not send: an undo, a redo or
  // "use on all". That is newer than what the overlay still holds of these settings.
  if (stored !== selected.photo) {
    setStored(selected.photo);
    const overlaid = preview && preview.photoId === photoId && stored.id === photoId ? preview.patch : {};
    const mine = sent?.photoId === photoId ? sent.patch : {};
    const rest = Object.fromEntries(Object.entries(overlaid).filter(([name]) => {
      const key = name as keyof CanvasState;
      const now = selected.photo.canvasState[key];
      return sameSetting(now, stored.canvasState[key]) || (key in mine && sameSetting(now, mine[key]));
    })) as Partial<CanvasState>;
    if (Object.keys(rest).length < Object.keys(overlaid).length) setPreview(Object.keys(rest).length > 0 ? { photoId, patch: rest } : null);
  }
  const reportEdits = useEditReport(selected.photo);

  /**
   * Keys of the discrete action currently being committed, or null during a
   * debounced commit. Set for the duration of one synchronous `commitNow` call
   * (see `commitDiscrete`) and read by `commitFn` to pick its retirement rule.
   * A ref rather than an argument because the delta travels through
   * `useDebouncedCommit`, which merges it with the pending payload and so
   * cannot tell the two origins apart.
   */
  const authoritativeKeysRef = useRef<ReadonlySet<string> | null>(null);

  /** The photo as the user currently sees it: persisted state + live overlay. */
  const shownPhoto = useMemo(
    () => (preview && preview.photoId === photoId
      ? { ...selected.photo, canvasState: { ...selected.photo.canvasState, ...preview.patch } }
      : selected.photo),
    [selected.photo, preview, photoId],
  );

  /**
   * Persist one delta and retire the overlay in the SAME handler, so React
   * batches them into a single render: by the time the overlay is gone the
   * committed value has already been handed upstream, so nothing flickers back
   * to the pre-edit value in between.
   *
   * Retires only the fields this commit actually CARRIED, by one of two rules:
   *
   * - DEBOUNCED (`schedule`): retire only where the overlay still holds the very
   *   value being committed. A MUI slider fires `onPreview` per pointermove but
   *   `onCommit` only on release, so it never resets the debounce timer:
   *   re-grabbing a slider within 150 ms of letting go (a nudge, or a keyboard
   *   step followed by a drag) lets the timer fire mid-drag. Dropping the whole
   *   overlay there would discard the live value and snap the thumb and the
   *   canvas back to the just-committed one until the next pointermove — plus
   *   one wasted redraw. Compared by content (`sameSetting`): the controls build
   *   the nested ones (`whiteBalance`, `circle`) anew for the preview and for the
   *   commit. Compared as objects they never matched, the overlay stayed for the
   *   life of the dialog, and after an undo it went on showing the undone value and
   *   stored it again with the next pan (2026-12-31).
   *
   * - DISCRETE (`commitNow`: ↻ reset, global Reset, quick-zoom preset, auto or
   *   reset white balance, label corner, circle colour/remove): retire the
   *   action's OWN fields UNCONDITIONALLY. Such an action is authoritative — it
   *   sets a value rather than continuing a gesture — so an overlay entry that
   *   disagrees with it is stale by definition, not newer. Under the value
   *   identity rule alone a reset to 0 would leave the old preview (say 42)
   *   stuck in the overlay for the life of the modal: the editor and the
   *   controls would keep showing 42, and the next pan would commit that
   *   42 back to storage, silently undoing the reset.
   *
   * Only the discrete action's own keys get that treatment, never the pending
   * debounced payload `commitNow` folds in alongside them: a zoom drag still in
   * flight when the user clicks "label corner" must keep its live overlay.
   */
  const commitFn = useCallback((delta: Partial<CanvasState>) => {
    const authoritative = authoritativeKeysRef.current;
    setPreview(p => {
      if (!p || p.photoId !== photoId) return p;
      const committed = delta as Record<string, unknown>;
      const rest = Object.fromEntries(
        Object.entries(p.patch).filter(([key, value]) =>
          !(key in committed) || (!authoritative?.has(key) && !sameSetting(value, committed[key]))),
      ) as Partial<CanvasState>;
      return Object.keys(rest).length > 0 ? { photoId, patch: rest } : null;
    });
    setSent(prev => ({ photoId, patch: { ...(prev?.photoId === photoId ? prev.patch : {}), ...delta } }));
    reportEdits(photoId, delta);
    onUpdate(selected.setKey, photoId, delta);
  }, [onUpdate, reportEdits, selected.setKey, photoId]);

  // One debounce for all controls and the canvas: they edit the same photo, so a
  // separate timer each would let one pending delta race the other's commit.
  const { schedule, commitNow, flush } = useDebouncedCommit<Partial<CanvasState>>(commitFn, photoId);

  /**
   * `commitNow` for the discrete controls, flagging the action's own keys as
   * authoritative for the duration of the (synchronous) commit so `commitFn`
   * retires them from the overlay even when it holds a different value.
   * `finally` so a throw upstream cannot leave the flag set for the next
   * debounced commit.
   */
  const commitDiscrete = useCallback((delta: Partial<CanvasState>) => {
    authoritativeKeysRef.current = new Set(Object.keys(delta));
    try {
      commitNow(delta);
    } finally {
      authoritativeKeysRef.current = null;
    }
  }, [commitNow]);

  /** Merge a live value into the overlay (never persisted). */
  const handlePreview = useCallback((delta: Partial<CanvasState>) => {
    setPreview(p => ({
      photoId,
      patch: { ...(p && p.photoId === photoId ? p.patch : {}), ...delta },
    }));
  }, [photoId]);

  /**
   * `PhotoEditorApi` reports pan, circle drag and the auto-white-balance
   * result as FULL canvas-state snapshots. Preview first so its own
   * `localPosition` resync sees the new position immediately (otherwise the
   * photo snaps back mid-drag), then schedule — the 16-60 ms burst of a drag
   * coalesces into one write.
   */
  const handleEditorUpdate = useCallback((snapshot: CanvasState) => {
    handlePreview(snapshot);
    schedule(snapshot);
  }, [handlePreview, schedule]);

  /** Say what is now the same on all photos. */
  const bulkStepId = bulkStep?.id;
  const tellBulk = useCallback((what: string) => {
    setToldStep(null);
    showBulkMessage({ text: plural('modal.appliedToAll', photosOnSheets, { what }), before: bulkStepId });
  }, [showBulkMessage, plural, photosOnSheets, bulkStepId]);

  // Apply-to-all reads the hook's current competition, and
  // `updateCurrentCompetition` runs synchronously up to its first await — so
  // the pending delta has to be published BEFORE the fan-out, or it would be
  // fanned out from the pre-edit value and then overwritten by our own commit.
  const handleApplyToAll = useCallback((setting: CanvasSetting, value: number) => {
    flush();
    reportAppliedToAll(setting);
    applySettingToAll?.(setting, value);
    tellBulk(`${t(settingName(setting))} ${formatSetting(setting, value)}`);
  }, [flush, applySettingToAll, tellBulk, t]);

  const handleSyncLabelPositionToAll = useCallback((position: LabelPosition) => {
    flush();
    reportAppliedToAll('labelPosition');
    applyLabelPositionToAll?.(position);
    tellBulk(t('controls.labelPosition'));
  }, [flush, applyLabelPositionToAll, tellBulk, t]);

  return (
    <Box
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      sx={{ height: '100%', display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gridTemplateRows: 'auto minmax(0, 1fr)' }}
    >
      <DialogHeader
        titleId={titleId}
        label={selected.label}
        filename={selected.photo.filename}
        index={modalIndex}
        count={modalCount}
        onStartTour={onStartTour}
        onClose={onClose}
      />
      <Box sx={{
        minHeight: 0, display: 'grid',
        gridTemplateColumns: 'minmax(0, 1fr)', gridTemplateRows: 'auto minmax(0, 1fr)',
        [SIDE_BY_SIDE]: { gridTemplateColumns: 'minmax(0, 1fr) clamp(300px, 28vw, 400px)', gridTemplateRows: 'minmax(0, 1fr)' },
      }}>
        <Box sx={{ position: 'relative', minWidth: 0, minHeight: 0 }}>
          <PhotoStage showArrows={modalCount > 1} canPrev={canPrev} canNext={canNext} onNavigate={onNavigate}>
            {area => (
              <PhotoEditorApi
                photo={shownPhoto}
                label={selected.label}
                onUpdate={handleEditorUpdate}
                size="large"
                area={area}
                setKey={selected.setKey}
                showOriginal={showOriginal}
                circleMode={circleMode}
                mode={sessionMode}
              />
            )}
          </PhotoStage>
          {/* Always in the page: a screen reader reads out only what appears in a region it knows. */}
          <Box role="status" sx={{ position: 'absolute', left: 8, right: 8, bottom: 8, display: 'flex', justifyContent: 'center', pointerEvents: 'none', ...MESSAGES_IN_FLOW }}>
            {(!bulkMessage || isTakenBack) && message}
            {bulkMessage && !isTakenBack && (
              <Slide in direction="up" key={bulkMessage.text}>
                <Alert
                  severity="success"
                  icon={<DoneAll fontSize="inherit" />}
                  sx={{ boxShadow: 4, alignItems: 'center', pointerEvents: 'auto' }}
                  action={toldNow !== null && (
                    <Button size="small" variant="outlined" color="inherit" startIcon={<Undo />} onClick={bulkStep?.undo} sx={{ px: 1.25, py: 0.25, minHeight: 32 }}>
                      {t('undo.undo')}
                    </Button>
                  )}
                >
                  {bulkMessage.text}
                </Alert>
              </Slide>
            )}
          </Box>
        </Box>
        <Box data-tour="editor" sx={{ minHeight: 0, overflowY: 'auto', borderTop: 1, borderColor: 'divider', [SIDE_BY_SIDE]: { borderTop: 0, borderLeft: 1, borderColor: 'divider' } }}>
          <PhotoControls
            photo={shownPhoto}
            onPreview={handlePreview}
            onCommit={schedule}
            onUpdate={commitDiscrete}
            showOriginal={showOriginal}
            onShowOriginal={setShowOriginal}
            circleMode={circleMode}
            onCircleMode={setCircleMode}
            onApplyToAll={applySettingToAll ? handleApplyToAll : undefined}
            onSyncLabelPositionToAll={applyLabelPositionToAll ? handleSyncLabelPositionToAll : undefined}
          />
        </Box>
      </Box>
    </Box>
  );
}
