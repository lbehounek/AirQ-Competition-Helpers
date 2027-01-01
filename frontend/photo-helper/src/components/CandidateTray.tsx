/**
 * CandidateTray — slotless workspace pool of photos the user is still
 * triaging. See docs/CANDIDATE_PHOTOS.md.
 *
 * Thumbs are SOURCE-photo previews served by the thumbnail tier
 * (`utils/candidateThumbs.ts`, persisted at `photos/thumbs/{id}.jpg` through
 * `StorageInterface`); a candidate's adjustments are visible in the editor
 * modal only. `PhotoEditorApi` is deliberately NOT mounted here: one
 * full-resolution decode, two 600 px canvases, a window pointermove + keydown
 * listener and a 3 s idle timer PER CANDIDATE was the tray's dominant cost.
 *
 * Drag/drop wire format (shared with PhotoGridApi):
 *   application/x-airq-photo = JSON.stringify({ kind: 'tray', photoId })   ← drag source
 *                            | JSON.stringify({ kind: 'slot', setKey, index, photoId }) ← drop target
 */
import React, { useMemo, useState } from 'react';
import {
  Box,
  Paper,
  Typography,
  IconButton,
  Switch,
  FormControlLabel,
  Snackbar,
  Tooltip,
  Button,
  CircularProgress,
} from '@mui/material';
import {
  ExpandMore,
  ExpandLess,
  Star,
  StarBorder,
  Block,
  PhotoLibrary,
  AddPhotoAlternate,
  AutoAwesomeMosaic,
  Route,
  TurnRight,
  DeleteOutlined,
  CheckCircleOutlined,
} from '@mui/icons-material';
import { useTheme, alpha } from '@mui/material/styles';
import { CandidateThumbImage } from './CandidateThumbImage';
import { SelectMark } from './sheets/SelectMark';
import { SheetNumber } from './sheets/SheetNumber';
import { DeleteAllCandidates } from './DeleteAllCandidates';
import { useI18n } from '../contexts/I18nContext';
import { useSelection } from '../contexts/SelectionContext';
import { usePhotoKeys } from '../hooks/usePhotoKeys';
import { usePhotoDropZone, type OnPhotoFiles } from '../hooks/usePhotoDropZone';
import { filterCandidates, countByFlag } from '../utils/candidateFilter';
import { isPickFlag } from '@airq/shared-handoff';
import { setCurrentDrag, useCurrentDrag } from '../utils/currentDrag';
import { draggedIds, parseDragPayload, serializeDragPayload, type DragPayload, DRAG_PAYLOAD_MIME } from '../utils/dragPayload';
import type { DirectoryHandle } from '@airq/shared-storage';
import type { ApiPhoto, ApiPhotoSession, CandidateFlag } from '../types/api';
import { unlessClickedAway } from '../utils/closeMessage';

// Pick (star) / reject (block) flagging in the candidate tray is intentionally
// hidden: that selection workflow now lives in the Map Corridors app, and
// surfacing it here too confused users (feedback 2026-05-30). The code paths
// (onSetFlag, flag state, candidateFilter) are kept intact — flip this to
// re-enable the per-thumb star/block toolbar buttons.
const SHOW_CANDIDATE_FLAG_UI = false;

export interface CandidateTrayProps {
  photos: ApiPhoto[];
  onAddFiles: OnPhotoFiles;
  onPhotoClick: (photo: ApiPhoto) => void;
  onSetFlag: (photoId: string, flag: CandidateFlag) => void;
  onDelete: (photoId: string) => void;
  onSendToSet: (photoId: string, setKey: 'set1' | 'set2') => void;
  /** Kind of the sheets on screen; the button to the other kind is named by it. */
  mode: ApiPhotoSession['mode'];
  /**
   * Send a photo to the sheets of the OTHER kind, which stay out of sight. It used to
   * switch the whole screen, and the next click in the same place hit another button
   * (2026-12-31).
   */
  onSendToOtherKind: (photoId: string) => void;
  /** Fill the free cells of the sheets from the tray; the button waits for it. */
  onPlaceAll: () => Promise<void>;
  /** How many of the photos wait for the sheets of the other kind; named before "Delete all". */
  waitingForOtherKind: number;
  /** Delete these photos, after the question. */
  onDeleteAll: (photoIds: string[]) => void;
  /** The question before it is open. */
  onAskingDeleteAll: (asking: boolean) => void;
  /** Whether there is a photo to place and a free cell for it. */
  canPlaceAll: boolean;
  /** Photos of a sheet were dropped into the tray. */
  onSheetPhotosDropped: (photoIds: readonly string[]) => void;
  /** Begin selecting photos, here and on the sheets. */
  onStartSelecting: () => void;
  /** Hide "Send to Set 2" in the context menu (precision has a single set, in both modes). */
  hideSet2?: boolean;
  /**
   * Competition photos dir (`competitions/{compId}/photos`); tray thumbs are
   * persisted in its `thumbs/` subdir. TRI-STATE:
   *   `undefined` — still resolving (thumbs wait, no I/O). AppApi passes this
   *     while `pmcPhotosDir` is null and `pmcSyncUnavailable` is false, which
   *     includes the window right after a competition switch — generating then
   *     would write into the PREVIOUS competition's `thumbs/`.
   *   `null` — resolution failed: thumbs are generated in memory only.
   *   a handle — normal operation.
   * Required (not optional) so a caller cannot silently leave every thumb
   * stuck in the waiting state.
   */
  photosDir: DirectoryHandle | null | undefined;
}

const THUMB_WIDTH = 144;
/** Lower in a low window: the tray stays in sight there and would hide too much of the sheets. */
const THUMB_IMAGE_HEIGHT = 'clamp(76px, 10vh, 100px)';

export const CandidateTray: React.FC<CandidateTrayProps> = ({
  photos,
  onAddFiles,
  onPhotoClick,
  onSetFlag,
  onDelete,
  onSendToSet,
  mode,
  onSendToOtherKind,
  onPlaceAll,
  waitingForOtherKind,
  onDeleteAll,
  onAskingDeleteAll,
  canPlaceAll,
  onSheetPhotosDropped,
  onStartSelecting,
  hideSet2,
  photosDir,
}) => {
  const theme = useTheme();
  const { t } = useI18n();

  const [collapsed, setCollapsed] = useState(false);
  const [hideRejects, setHideRejects] = useState(false);
  const [dropActive, setDropActive] = useState(false);
  const [placing, setPlacing] = useState(false);
  // A photo from a sheet can be put back here; the tray says so as soon as it is dragged.
  const isWanted = useCurrentDrag()?.kind === 'slot';
  const { draggedWith, isPicking } = useSelection();

  const handlePlaceAll = async () => {
    setPlacing(true);
    try {
      await onPlaceAll();
    } finally {
      setPlacing(false);
    }
  };

  // Filter rejects out when "Hide rejects" is on. Rejects with the toggle off
  // render at 50% opacity to keep the cull-state visible without forcing a
  // mode switch. Logic lives in `utils/candidateFilter` so it stays unit-
  // testable in isolation (PR #62 review).
  const visiblePhotos = useMemo(
    () => filterCandidates(photos, { hideRejects }),
    [photos, hideRejects],
  );

  const counts = useMemo(() => countByFlag(photos), [photos]);

  // Outer drop zone — accepts native file drops AND slot-photo drags.
  // A populated tray must not open on a click, so that MUI Buttons
  // inside the dropzone (e.g. flag toggles) don't open the file picker on
  // every click. We expose `open()` and wire it explicitly to the "Add more"
  // Button below (PR #62 review C2: spreading rootProps onto the Button while
  // noClick was true made the Button click a no-op).
  const { getZoneProps, getInputProps, isDragActive, open: openFilePicker, importError, clearImportError } =
    usePhotoDropZone(onAddFiles, { clickOpens: photos.length === 0 });

  /** The native window did not open; without a word the button would look broken. */
  const importErrorToast = (
    <Snackbar
      open={Boolean(importError)}
      autoHideDuration={8000}
      onClose={unlessClickedAway(clearImportError)}
      anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      message={importError ?? ''}
    />
  );

  // Native HTML5 drag events for slot→tray transfers. react-dropzone owns the
  // file-drop path; we layer our intra-app slot/tray transfer protocol on top.
  // Parsing + literal-union guard live in `utils/dragPayload.ts` (PR #62
  // review G3) — formerly duplicated inline between this component and
  // `PhotoGridApi`.
  const handleDragOver = (e: React.DragEvent) => {
    const hasInternalPayload = e.dataTransfer.types.includes(DRAG_PAYLOAD_MIME);
    if (hasInternalPayload) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      setDropActive(true);
    }
  };
  const handleDragLeave = (e: React.DragEvent) => {
    // Over a photo inside the tray it is still over the tray.
    if (e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget)) return;
    setDropActive(false);
  };
  const handleDrop = (e: React.DragEvent) => {
    setDropActive(false);
    const payload = parseDragPayload(e.dataTransfer.getData(DRAG_PAYLOAD_MIME));
    if (payload?.kind === 'slot') {
      e.preventDefault();
      onSheetPhotosDropped(draggedIds(payload));
    }
  };

  const handleThumbDragStart = (e: React.DragEvent, photo: ApiPhoto) => {
    const together = draggedWith(photo.id);
    const payload: DragPayload = { kind: 'tray', photoId: photo.id, ...(together.length > 1 && { photoIds: [...together] }) };
    e.dataTransfer.setData(DRAG_PAYLOAD_MIME, serializeDragPayload(payload));
    e.dataTransfer.effectAllowed = 'move';
    setCurrentDrag(payload);
  };

  // Compose our slot/tray handlers WITH react-dropzone's internal handlers so
  // native file drops still work (PR #62 critical review CRIT-2). Previously
  // the JSX `{...getRootProps()}` spread was followed by explicit
  // `onDragOver`/`onDrop` props that OVERRODE dropzone's handlers — native
  // drops were dead despite `t('candidates.emptyHint')` promising they'd work.
  // Passing handlers through `getZoneProps({...})` chains them: our handler
  // runs first (for the internal `application/x-airq-photo` payload), then
  // react-dropzone's runs (for native files; idempotent preventDefault is
  // harmless). See react-dropzone `composeEventHandlers`.
  const rootProps = getZoneProps({
    onDragOver: handleDragOver,
    onDragLeave: handleDragLeave,
    onDrop: handleDrop,
  });

  // The way to select without a keyboard. It is here and not in the bar on top, which has no
  // room left on a phone, and it must not go away with the last unplaced photo.
  const selectButton = !isPicking && (
    <Button onClick={onStartSelecting} size="small" startIcon={<CheckCircleOutlined />} sx={{ minHeight: 34, px: 1.25, py: 0.25, flexShrink: 0 }}>
      {t('selection.start')}
    </Button>
  );

  // Empty-state — shows a wide drop hint. Only reached when slots have photos
  // (AppApi gates the whole tray on `candidates>0 OR slots>0`), so this acts
  // as the "add more to the candidates pool" entry point when slots are full.
  // Styled distinctly from slot dropzones (warning-tinted border, prominent
  // label) so the user can tell pool vs print at a glance — first dev-test
  // feedback 2026-05-12.
  if (photos.length === 0) {
    const active = isDragActive || dropActive || isWanted;
    return (
      <>
      {importErrorToast}
      {/* The background hides the sheets that scroll under it while it stays below the bar. */}
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 2, borderRadius: 2, bgcolor: 'background.default' }}>
      <Paper
        {...rootProps}
        data-testid="tray-drop"
        elevation={0}
        sx={{
          flex: 1, minWidth: 0, px: 2, py: 1.25, borderRadius: 2, cursor: 'pointer',
          display: 'flex', alignItems: 'center', gap: 1.5,
          border: '2px dashed', borderColor: active ? 'primary.main' : 'grey.400',
          bgcolor: active ? alpha(theme.palette.primary.main, 0.12) : 'background.paper',
          '&:hover': { borderColor: 'primary.main' },
        }}
      >
        <input {...getInputProps()} />
        <PhotoLibrary aria-hidden sx={{ fontSize: 28, color: 'primary.main' }} />
        <Box sx={{ minWidth: 0 }}>
          <Typography variant="subtitle2" component="h2">{t('candidates.poolLabel')}</Typography>
          <Typography variant="body2" sx={{ color: 'text.secondary' }}>
            {isWanted ? t('candidates.dropBack') : t('candidates.emptyHint')}
          </Typography>
        </Box>
      </Paper>
      {/* Beside it, not in it: the whole area opens the window for files. */}
      {selectButton}
      </Box>
      </>
    );
  }

  return (
    <>
    {importErrorToast}
    <Paper
      {...rootProps}
      data-testid="tray-drop"
      elevation={1}
      sx={{
        mb: 2,
        borderRadius: 2,
        border: '2px solid',
        borderColor: dropActive || isWanted ? 'primary.main' : 'grey.200',
        bgcolor: dropActive ? 'primary.light' : 'background.paper',
      }}
    >
      {/* Header */}
      <Box
        sx={{
          display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1, px: { xs: 1.5, sm: 2 }, py: 0.75,
          borderBottom: collapsed ? 'none' : '1px solid', borderColor: 'divider',
        }}
      >
        <PhotoLibrary aria-hidden sx={{ color: 'primary.main', fontSize: 20 }} />
        <Typography variant="subtitle2" component="h2" sx={{ fontWeight: 600 }}>
          {t('candidates.title', { count: counts.total })}
        </Typography>
        {/* Only where there is room and a mouse; the buttons under the photos do the same. */}
        <Typography variant="caption" sx={{ color: 'text.secondary', display: { xs: 'none', lg: 'block' } }}>
          {isWanted ? t('candidates.dropBack') : t('candidates.dragHint')}
        </Typography>
        {/* Pick/reject count chips + "Hide rejects" toggle are hidden together
            with the per-thumb star/block buttons (see SHOW_CANDIDATE_FLAG_UI). */}
        {SHOW_CANDIDATE_FLAG_UI && (
          <Box sx={{ display: 'flex', gap: 1, ml: 1, flexWrap: 'wrap' }}>
            <CountChip icon={<Star sx={{ fontSize: 14 }} />} count={counts.pick} color="warning" />
            <CountChip count={counts.neutral} color="default" />
            <CountChip icon={<Block sx={{ fontSize: 14 }} />} count={counts.reject} color="error" />
          </Box>
        )}
        <Box sx={{ flex: 1 }} />
        {SHOW_CANDIDATE_FLAG_UI && (
          <FormControlLabel
            control={
              <Switch
                size="small"
                checked={hideRejects}
                onChange={(_, v) => setHideRejects(v)}
              />
            }
            label={<Typography variant="caption">{t('candidates.hideRejects')}</Typography>}
            sx={{ mr: 1 }}
          />
        )}
        {selectButton}
        <DeleteAllCandidates
          photoIds={photos.map(p => p.id)}
          forOtherKind={{ kind: mode === 'track' ? 'turningpoint' : 'track', count: waitingForOtherKind }}
          onDelete={onDeleteAll}
          onAsking={onAskingDeleteAll}
        />
        <Tooltip title={t(canPlaceAll ? 'candidates.placeAllHint' : 'candidates.placeAllNoRoom')}>
          {/* A disabled button sends no events, so the tooltip needs something around it. */}
          <span>
            <Button
              onClick={() => void handlePlaceAll()}
              disabled={!canPlaceAll || placing}
              size="small"
              variant="contained"
              startIcon={placing ? <CircularProgress size={16} color="inherit" /> : <AutoAwesomeMosaic />}
              sx={{ minHeight: 34, px: 1.5, py: 0.25 }}
            >
              {t(placing ? 'candidates.placingAll' : 'candidates.placeAll')}
            </Button>
          </span>
        </Tooltip>
        <Button
          onClick={(e) => { e.stopPropagation(); openFilePicker(); }}
          size="small"
          variant="outlined"
          startIcon={<AddPhotoAlternate />}
          // On a phone the bar above, always in sight, has the same.
          sx={{ minHeight: 34, px: 1.5, py: 0.25, display: { xs: 'none', sm: 'inline-flex' } }}
        >
          {t('candidates.addMore')}
        </Button>
        {/* Hidden file input owned by the Paper-level dropzone (rendered once
            so the `Add more` button + native drop both feed the same picker). */}
        <input {...getInputProps()} />
        <IconButton
          size="small"
          onClick={() => setCollapsed((c) => !c)}
          aria-expanded={!collapsed}
          aria-label={t(collapsed ? 'candidates.expand' : 'candidates.collapse')}
        >
          {collapsed ? <ExpandMore /> : <ExpandLess />}
        </IconButton>
      </Box>

      {/* Thumb grid — wraps onto multiple rows instead of scrolling
          horizontally (first dev-test feedback 2026-05-12). */}
      {!collapsed && (
        <Box
          sx={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: 1,
            p: { xs: 1, sm: 1.25 },
            // One row and a bit of the next, so that it is seen that there are more.
            overflowY: 'auto',
            maxHeight: { xs: '52vh', md: 'clamp(150px, 27vh, 370px)' },
          }}
        >
          {visiblePhotos.map((photo) => (
            <CandidateThumb
              key={photo.id}
              photo={photo}
              photosDir={photosDir}
              hideSet2={hideSet2}
              onClick={() => onPhotoClick(photo)}
              onDragStart={(e) => handleThumbDragStart(e, photo)}
              onSetFlag={(flag) => onSetFlag(photo.id, flag)}
              // Dropping the cached thumb + bumping its epoch is NOT done here:
              // it belongs to every delete path (this button, the cleanup
              // dialog, clear-all), so `useCompetitionSystem` does it for all
              // of them. See `removeCandidate` / `deleteCandidates`.
              onDelete={() => onDelete(photo.id)}
              onSendToSet={(setKey) => onSendToSet(photo.id, setKey)}
              mode={mode}
              onSendToOtherKind={() => onSendToOtherKind(photo.id)}
            />
          ))}
          {visiblePhotos.length === 0 && (
            <Box sx={{ p: 2, color: 'text.secondary', fontStyle: 'italic' }}>
              <Typography variant="body2">{t('candidates.allFiltered')}</Typography>
            </Box>
          )}
        </Box>
      )}
    </Paper>
    </>
  );
};

interface CountChipProps {
  count: number;
  icon?: React.ReactNode;
  color: 'warning' | 'error' | 'default';
}
const CountChip: React.FC<CountChipProps> = ({ count, icon, color }) => {
  const theme = useTheme();
  const bg =
    color === 'warning' ? alpha(theme.palette.warning.main, 0.12)
    : color === 'error' ? alpha(theme.palette.error.main, 0.12)
    : alpha(theme.palette.text.primary, 0.06);
  const fg =
    color === 'warning' ? theme.palette.warning.dark
    : color === 'error' ? theme.palette.error.dark
    : theme.palette.text.secondary;
  return (
    <Box sx={{
      display: 'inline-flex', alignItems: 'center', gap: 0.5,
      px: 0.75, py: 0.25, borderRadius: 1,
      bgcolor: bg, color: fg, fontSize: '0.75rem', fontWeight: 600
    }}>
      {icon}
      {count}
    </Box>
  );
};

interface CandidateThumbProps {
  photo: ApiPhoto;
  /** Tri-state competition photos dir — see `CandidateTrayProps.photosDir`. */
  photosDir: DirectoryHandle | null | undefined;
  hideSet2?: boolean;
  onClick: () => void;
  onDragStart: (e: React.DragEvent) => void;
  onSetFlag: (flag: CandidateFlag) => void;
  onDelete: () => void;
  onSendToSet: (setKey: 'set1' | 'set2') => void;
  mode: ApiPhotoSession['mode'];
  onSendToOtherKind: () => void;
}
/**
 * One candidate thumbnail. Memoized so a tray-level re-render (a flag filter
 * change, a new candidate arriving) doesn't re-render every existing thumb.
 * NOTE: the parent still passes inline arrows for the toolbar callbacks, so
 * this memo only bites once those are stabilized. The image itself is already
 * protected independently — `CandidateThumbImage` is memoized on the fields
 * the picture depends on, so a flag/label update never re-renders the <img>.
 */
const CandidateThumb = React.memo(function CandidateThumb({
  photo,
  photosDir,
  hideSet2,
  onClick,
  onDragStart,
  onSetFlag,
  onDelete,
  onSendToSet,
  mode,
  onSendToOtherKind,
}: CandidateThumbProps) {
  const theme = useTheme();
  const { t } = useI18n();
  const { ids, isPicking } = useSelection();
  const name = t('photo.trayTile', { name: photo.filename });
  const actions = usePhotoKeys({ id: photo.id, onOpen: onClick, onRemove: onDelete });
  const flag: CandidateFlag = (photo.flag as CandidateFlag | undefined) ?? 'neutral';
  // Any pick category counts as picked for the status border/toggle. A
  // map-originated candidate now carries `pick-track`/`pick-turning`, not bare
  // `pick`, so a literal `=== 'pick'` would drop its picked highlight (A3 split).
  const isPick = isPickFlag(flag);
  const isReject = flag === 'reject';

  // Status border colour communicates flag at a glance.
  const borderColor =
    isPick ? theme.palette.warning.main
    : isReject ? theme.palette.error.main
    : theme.palette.divider;

  // Toolbar button — small, single-purpose. Stops click propagation so
  // clicking the toolbar doesn't open the editor modal.
  const tbBtn = (
    title: string,
    active: boolean,
    color: 'warning' | 'error' | 'primary' | 'default',
    icon: React.ReactNode,
    onClickFn: () => void,
  ) => {
    const palette =
      color === 'warning' ? theme.palette.warning
      : color === 'error' ? theme.palette.error
      : color === 'primary' ? theme.palette.primary
      : { main: theme.palette.text.secondary, dark: theme.palette.text.primary, light: theme.palette.action.hover, contrastText: theme.palette.text.primary };
    return (
      <Tooltip title={title} disableInteractive>
        <IconButton
          size="small"
          onClick={(e) => { e.stopPropagation(); onClickFn(); }}
          sx={{
            // As large as the width of the photo allows, for a finger.
            width: 32, height: 30, p: 0,
            borderRadius: 0.75,
            bgcolor: active ? alpha(palette.main, 0.15) : 'transparent',
            color: active ? palette.dark : 'text.secondary',
            '&:hover': {
              bgcolor: alpha(palette.main, 0.2),
              color: palette.dark,
            },
          }}
        >
          {icon}
        </IconButton>
      </Tooltip>
    );
  };

  return (
    <Box
      draggable
      onDragStart={onDragStart}
      onDragEnd={() => setCurrentDrag(null)}
      sx={{
        flex: '0 0 auto',
        // On a phone two side by side, over the whole width.
        width: { xs: 'calc(50% - 4px)', sm: THUMB_WIDTH },
        borderRadius: 1,
        overflow: 'hidden',
        bgcolor: 'background.paper',
        border: `2px solid ${borderColor}`,
        opacity: isReject ? 0.55 : 1,
        boxShadow: '0 1px 3px rgba(0,0,0,0.1)',
        transition: 'transform 0.12s, box-shadow 0.12s, border-color 0.15s',
        cursor: 'grab',
        position: 'relative',
        '&:hover .select-mark': { opacity: 1 },
        '&:hover': {
          transform: 'translateY(-1px)',
          boxShadow: '0 2px 8px rgba(33,150,243,0.35)',
        },
        '&:active': { cursor: 'grabbing' },
      }}
    >
      {/* Image area — click opens the edit modal. pointerEvents on the inner
          image wrapper are disabled so the parent's drag/click handlers
          receive the events instead of the <img>. */}
      <Box
        data-tray-photo={photo.id}
        role="button"
        aria-pressed={isPicking ? ids.has(photo.id) : undefined}
        tabIndex={0}
        aria-label={name}
        aria-keyshortcuts="Enter Control+Space Delete"
        {...actions}
        sx={{
          width: '100%',
          height: THUMB_IMAGE_HEIGHT,
          position: 'relative',
          cursor: 'pointer',
          '&:focus-visible': { outline: '3px solid', outlineColor: 'secondary.main', outlineOffset: '-3px' },
        }}
      >
        <Box sx={{ width: '100%', height: '100%', pointerEvents: 'none' }}>
          <CandidateThumbImage photo={photo} photosDir={photosDir} />
        </Box>
      </Box>
      <SelectMark id={photo.id} name={name} />

      {/* Filename caption — screen-only orientation aid shown above the move/
          delete controls (feedback 2026-06-19). Mirrors the print-set slot tiles
          (PhotoGridApi). The ellipsis clamp is mandatory: the thumb is a fixed
          width, so an unclamped name would wrap and break the flex-wrap grid.
          Full name on hover via the title attribute. */}
      {photo.filename && (
        <Typography
          variant="caption"
          title={photo.filename}
          sx={{
            display: 'block',
            px: 0.5,
            pt: 0.25,
            fontFamily: 'monospace',
            fontSize: '0.65rem',
            color: 'text.secondary',
            textAlign: 'center',
            lineHeight: 1.2,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {photo.filename}
        </Typography>
      )}

      {/* Always-visible control toolbar. Left-click only — no right-click menu
          (first dev-test feedback 2026-05-12). Flag toggles act radio-like:
          clicking the active flag clears it back to neutral. */}
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          px: 0.25,
          py: 0.25,
          borderTop: `1px solid ${theme.palette.divider}`,
          bgcolor: alpha(theme.palette.background.default, 0.6),
          // While selecting, the tools at the bottom do this for all; one of these hit by
          // mistake would delete a photo. They keep their place, so nothing jumps.
          visibility: isPicking ? 'hidden' : 'visible',
        }}
      >
        {/* Flag toggles — hidden (see SHOW_CANDIDATE_FLAG_UI). Empty span keeps
            the space-between layout so "Send to set" stays right-aligned. */}
        {SHOW_CANDIDATE_FLAG_UI ? (
          <Box sx={{ display: 'flex', gap: 0.25 }}>
            {tbBtn(
              t('candidates.flag.pick'),
              isPick,
              'warning',
              isPick ? <Star sx={{ fontSize: 16 }} /> : <StarBorder sx={{ fontSize: 16 }} />,
              () => onSetFlag(isPick ? 'neutral' : 'pick'),
            )}
            {tbBtn(
              t('candidates.flag.reject'),
              isReject,
              'error',
              <Block sx={{ fontSize: 16 }} />,
              () => onSetFlag(isReject ? 'neutral' : 'reject'),
            )}
          </Box>
        ) : <Box />}

        {/* The same buttons in the same places for both kinds of sheets. */}
        <Box sx={{ display: 'flex' }}>
          {tbBtn(t('candidates.sendToSet1'), false, 'primary',
            <SheetNumber>1</SheetNumber>, () => onSendToSet('set1'))}
          {!hideSet2 && tbBtn(t('candidates.sendToSet2'), false, 'primary',
            <SheetNumber>2</SheetNumber>, () => onSendToSet('set2'))}
          {tbBtn(t(mode === 'track' ? 'candidates.sendToTP' : 'candidates.sendToTrack'), false, 'primary',
            mode === 'track' ? <TurnRight sx={{ fontSize: 19 }} /> : <Route sx={{ fontSize: 18 }} />, onSendToOtherKind)}
          {tbBtn(t('candidates.delete'), false, 'error', <DeleteOutlined sx={{ fontSize: 18 }} />, onDelete)}
        </Box>
      </Box>
    </Box>
  );
});
