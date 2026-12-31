import React, { useState, useEffect, useMemo, useRef, useLayoutEffect, useCallback } from 'react';
import { Box, Button, Typography, Paper, CircularProgress } from '@mui/material';
import { useTheme, alpha } from '@mui/material/styles';
import { Image as ImageIcon, CloudUpload, HideImageOutlined } from '@mui/icons-material';
import { DropHintOverlay } from './sheets/DropHintOverlay';
import { PhotoTile } from './sheets/PhotoTile';
import { usePhotoDropZone, type OnPhotoFiles } from '../hooks/usePhotoDropZone';
import { droppedFiles } from '../photoImport/droppedFiles';
import { useAspectRatio } from '../contexts/AspectRatioContext';
import { useI18n } from '../contexts/I18nContext';
import { useLayoutMode } from '../contexts/LayoutModeContext';
import { getImageCache } from '../utils/imageCache';
import { useStableCallback } from '../hooks/useStableCallback';
import { parseDragPayload, serializeDragPayload, DRAG_PAYLOAD_MIME, type DragPayload } from '../utils/dragPayload';
import { dispatchSlotDrop } from '../utils/slotDropDispatch';
import { setCurrentDrag, useCurrentDrag } from '../utils/currentDrag';
import { dropHintFor, type DropHint } from '../utils/dropHint';
import { cellByArrow } from '../utils/gridKeys';
import type { ApiPhoto, ApiPhotoSet } from '../types/api';

interface PhotoGridApiProps {
  photoSet: ApiPhotoSet;
  setKey: 'set1' | 'set2';
  onPhotoUpdate: (photoId: string, canvasState: ApiPhoto['canvasState']) => void;
  onPhotoRemove: (photoId: string) => void;
  onPhotoClick?: (photo: ApiPhoto) => void;
  onFilesDropped?: OnPhotoFiles; // Files for this set, dropped on or chosen in a slot
  onPhotoMove?: (fromIndex: number, toIndex: number) => void; // For drag-and-drop reordering
  /**
   * Candidate-tray → slot promotion handler. Receives the candidate's photo
   * id and the target slot index. The hook layer handles swap-on-occupied
   * semantics; the grid just decides where to drop. See
   * docs/CANDIDATE_PHOTOS.md "Drag/drop interactions".
   */
  onCandidateDropped?: (candidateId: string, slotIndex: number) => void;
  /**
   * Optional hint hook for the (out-of-scope-in-v1) cross-set slot→slot drag.
   * Fired when a user drops a slot photo from another set onto this grid.
   * AppApi uses it to nudge the user toward the tray (PR #62 review I4 —
   * previously silently ignored).
   */
  onCrossSetDropRejected?: () => void;
  /**
   * Label of each cell, photos first, from `computeSheetLabels`. The grid only
   * shows them, so it cannot disagree with the edit dialog or the PDF.
   */
  labels: string[];
  /** Kind of sheet; the label burned into the photo is sized by it. */
  labelMode: 'track' | 'turningpoint';
  /**
   * Override the rendered grid slot count and column count. Used by rally
   * turning-point mode (feedback 2026-05-03): per-set capacity is 10 in both
   * orientations, so a landscape grid with 10 photos must render as 5×2
   * instead of the default 3×3 (which silently hid the 10th photo).
   */
  slotsOverride?: number;
  columnsOverride?: number;
  /**
   * Insert a "no photo" placeholder at the given slot index. Provided only in
   * turning-point mode (the affordance is hidden on track sheets). Wired to the
   * hook's `addPlaceholderToSet`.
   */
  onAddPlaceholder?: (slotIndex: number) => void;
}

interface GridSlot {
  id: string;
  index: number;
  label: string;
  photo: ApiPhoto | null;
}

interface PhotoGridSlotEmptyProps {
  label: string;
  position: number;
  /**
   * Always present (the parent wraps the optional prop in `useStableCallback`,
   * which never returns undefined). Whether a drop should actually do anything
   * is carried by `canDropFiles` instead — see that prop.
   */
  onFilesDropped: OnPhotoFiles;
  /**
   * False when the parent received no `onFilesDropped`. Replaces the old
   * `onFilesDropped && …` presence tests, which a stable wrapper would have
   * silently turned into "always true".
   */
  canDropFiles: boolean;
  /** Shows a "No photo" button that inserts a placeholder in this slot. */
  showAddNoPhoto: boolean;
  /** Stable; only called when `showAddNoPhoto` is true. */
  onAddNoPhoto: () => void;
  /** A photo that can be dropped here is being dragged somewhere on the page. */
  isWanted: boolean;
}

interface PhotoGridSlotProps {
  index: number;
  label: string;
  photo: ApiPhoto | null;
  setKey: 'set1' | 'set2';
  labelMode: 'track' | 'turningpoint';
  cssRatio: string;
  /** What a drop here will do, while something is dragged over this cell. */
  dropHint: DropHint;
  /** This cell is free and a photo that fits it is being dragged. */
  isWanted: boolean;
  isDragging: boolean;
  /** Every callback below is identity-stable (`useStableCallback` in the parent). */
  onSlotUpdate: (photoId: string, canvasState: ApiPhoto['canvasState']) => void;
  onSlotRemove: (photoId: string) => void;
  onSlotClick: (photo: ApiPhoto) => void;
  onDragStart: (e: React.DragEvent, index: number, photoId: string | undefined) => void;
  onDragEnd: (e: React.DragEvent) => void;
  onDragOver: (e: React.DragEvent, index: number) => void;
  onDragLeave: (e: React.DragEvent) => void;
  onDrop: (e: React.DragEvent, index: number) => void;
  canDropFiles: boolean;
  onFilesDropped: OnPhotoFiles;
  showAddPlaceholder: boolean;
  onAddPlaceholder: (index: number) => void;
}

/**
 * One grid cell: the frame, the drag affordances and either a photo editor, a
 * "no photo" placeholder card or the empty-slot dropzone.
 *
 * Memoized (shallow) — this is where the WP's win lands. Editing photo A
 * produces a new `photos` ARRAY but leaves every other `ApiPhoto` object's
 * identity intact (`updatePhotoState` maps only the edited one), and every
 * callback prop is stabilized by the parent, so B..N skip the render entirely
 * and never redraw their canvases. Returns the rendered cell.
 */
const PhotoGridSlot = React.memo(function PhotoGridSlot({
  index,
  label,
  photo,
  setKey,
  labelMode,
  cssRatio,
  dropHint,
  isWanted,
  isDragging,
  onSlotUpdate,
  onSlotRemove,
  onSlotClick,
  onDragStart,
  onDragEnd,
  onDragOver,
  onDragLeave,
  onDrop,
  canDropFiles,
  onFilesDropped,
  showAddPlaceholder,
  onAddPlaceholder,
}: PhotoGridSlotProps) {
  // Bind the per-slot handlers to primitives only, so they stay stable while
  // the photo object is unchanged — otherwise `React.memo(PhotoEditorApi)`
  // inside the tile would never get a chance to skip.
  const photoId = photo?.id;

  const handleUpdate = useCallback(
    (canvasState: ApiPhoto['canvasState']) => {
      if (photoId) onSlotUpdate(photoId, canvasState);
    },
    [photoId, onSlotUpdate],
  );

  const handleClick = useCallback(() => {
    if (photo) onSlotClick(photo);
  }, [photo, onSlotClick]);

  const handleRemove = useCallback(() => {
    if (photoId) onSlotRemove(photoId);
  }, [photoId, onSlotRemove]);

  const handleDragStart = useCallback(
    (e: React.DragEvent) => onDragStart(e, index, photoId),
    [onDragStart, index, photoId],
  );
  const handleDragOver = useCallback(
    (e: React.DragEvent) => onDragOver(e, index),
    [onDragOver, index],
  );
  const handleDrop = useCallback((e: React.DragEvent) => onDrop(e, index), [onDrop, index]);
  const handleAddNoPhoto = useCallback(() => onAddPlaceholder(index), [onAddPlaceholder, index]);

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column' }}>
      <Paper
        elevation={photo ? 2 : 0}
        draggable={photo ? true : false}
        onDragStart={photo ? handleDragStart : undefined}
        onDragEnd={photo ? onDragEnd : undefined}
        onDragOver={handleDragOver}
        onDragLeave={onDragLeave}
        onDrop={handleDrop}
        sx={{
          aspectRatio: cssRatio,
          bgcolor: photo ? 'background.paper' : 'grey.50',
          border: 'none',
          borderRadius: 0, // Rectangular to match PDF output
          overflow: 'hidden',
          position: 'relative',
          transition: 'box-shadow 0.2s ease-in-out, opacity 0.2s ease-in-out',
          cursor: photo ? 'grab' : 'default',
          opacity: isDragging ? 0.5 : 1,
          boxShadow: photo ? '0 1px 6px rgba(33, 150, 243, 0.35)' : 'none',
          '&:hover': photo ? { boxShadow: '0 0 12px rgba(33, 150, 243, 0.6)' } : {},
        }}
      >
        {photo ? (
          <PhotoTile
            photo={photo}
            label={label}
            setKey={setKey}
            labelMode={labelMode}
            onUpdate={handleUpdate}
            onOpen={handleClick}
            onRemove={handleRemove}
          />
        ) : (
          <PhotoGridSlotEmpty
            label={label}
            position={index + 1}
            onFilesDropped={onFilesDropped}
            canDropFiles={canDropFiles}
            showAddNoPhoto={showAddPlaceholder}
            onAddNoPhoto={handleAddNoPhoto}
            isWanted={isWanted}
          />
        )}
        {/* Files over a free cell: its own drop zone says so. */}
        {dropHint && !(dropHint === 'files' && !photo) && <DropHintOverlay hint={dropHint} label={label} />}
      </Paper>
      {/* Filename caption — screen only; the PDF generator rasterizes
          canvases by data-photo-id, so this DOM text is never emitted
          to print. Keeps the photo itself undisturbed for the
          competitor's view (feedback 2026-04-23). */}
      {photo?.filename && !photo.isPlaceholder && (
        <Typography
          variant="caption"
          title={photo.filename}
          sx={{
            mt: 0.5,
            px: 0.5,
            fontFamily: 'monospace',
            fontSize: '0.65rem',
            color: 'text.secondary',
            textAlign: 'center',
            lineHeight: 1.2,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
            userSelect: 'text',
            '@media print': { display: 'none' },
          }}
        >
          {photo.filename}
        </Typography>
      )}
    </Box>
  );
});

/**
 * Element-wise comparison of the two label arrays.
 * @returns true when both hold the same strings in order.
 */
function sameStringArray(a: string[], b: string[]): boolean {
  return a === b || (a.length === b.length && a.every((value, i) => value === b[i]));
}

/**
 * `React.memo` comparator for the grid.
 *
 * Everything is compared by identity except `labels`: `computeSheetLabels`
 * builds a fresh array for every change of the session, mostly with the same
 * strings, which would defeat a plain shallow memo. Callbacks are deliberately NOT ignored: `useStableCallback`
 * refreshes its ref in a layout effect of THIS component's subtree, so
 * skipping the render would freeze the old closure and silently drop later
 * updates. That makes this memo correct today (it never serves a stale
 * handler) and effective once the callers pass stable callbacks.
 *
 * @returns true when the props are equivalent and the render can be skipped.
 */
function arePhotoGridPropsEqual(a: PhotoGridApiProps, b: PhotoGridApiProps): boolean {
  const keys = Object.keys({ ...a, ...b }) as (keyof PhotoGridApiProps)[];
  for (const key of keys) {
    if (key === 'labels') continue;
    if (!Object.is(a[key], b[key])) return false;
  }
  return sameStringArray(a.labels, b.labels);
}

const PhotoGridApiImpl: React.FC<PhotoGridApiProps> = ({
  photoSet,
  setKey,
  onPhotoUpdate,
  onPhotoRemove,
  onPhotoClick,
  onFilesDropped,
  onPhotoMove,
  onCandidateDropped,
  onCrossSetDropRejected,
  labels,
  labelMode,
  slotsOverride,
  columnsOverride,
  onAddPlaceholder,
}) => {
  const { t } = useI18n();
  const { currentRatio, isTransitioning } = useAspectRatio();
  const dragged = useCurrentDrag();
  const gridRef = useRef<HTMLDivElement>(null);

  // Drag and drop state
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null);
  // With the drag it belongs to: a drag ended by Esc does not always leave the cell, and
  // the hint then stayed there, saying something about files.
  const [dragOver, setDragOver] = useState<{ index: number; dragged: DragPayload | null } | null>(null);
  const dragOverIndex = dragOver?.dragged === dragged ? dragOver.index : null;

  // Preload images when the SET's contents actually change.
  //
  // WHY the key: `photoSet.photos` is a brand-new array on every canvasState
  // edit (`updatePhotoState` maps it) and again when the persisted session
  // lands, so an effect keyed on the array re-ran the whole preload pass twice
  // per slider tick. Identity + URL is what the cache actually keys on, so
  // this only re-runs when a photo is added, removed, reordered or re-blobbed.
  // The ref keeps the effect honest without an eslint-disable: the key decides
  // WHEN to preload, the ref supplies the current list to preload.
  const photosRef = useRef(photoSet.photos);
  useLayoutEffect(() => {
    photosRef.current = photoSet.photos;
  });
  const preloadKey = useMemo(
    () => photoSet.photos.map(p => `${p.id}:${p.url}`).join('\n'),
    [photoSet.photos],
  );
  useEffect(() => {
    if (!preloadKey) return;
    getImageCache().preloadImages(photosRef.current).catch(err => {
      console.error('Failed to preload images:', err);
    });
  }, [preloadKey]);

  // Import the layout mode hook
  const { layoutConfig } = useLayoutMode();
  // Effective grid: defaults to the layout config; rally turning-point in
  // landscape passes overrides so a 10-photo set renders as 5×2 instead of
  // the default 3×3 (feedback 2026-05-03).
  const effectiveSlots = slotsOverride ?? layoutConfig.slots;
  const effectiveColumns = columnsOverride ?? layoutConfig.columns;

  // Create grid slots based on layout mode (9 for landscape, 10 for portrait)
  const gridSlots: GridSlot[] = Array.from({ length: effectiveSlots }, (_, index) => {
    const photo = photoSet.photos[index] || null;

    return {
      id: `${setKey}-slot-${index}`,
      index,
      label: labels[index] ?? '',
      photo
    };
  });


  // Drag and drop handlers
  //
  // Two payload channels:
  //   text/plain                 — legacy in-grid reorder: just the slot index
  //   application/x-airq-photo   — structured payload for tray↔slot transfers.
  //                                 See `utils/dragPayload.ts` for the parser
  //                                 and the strict literal-union check on
  //                                 setKey (PR #62 review G3 — formerly
  //                                 duplicated inline in two components).
  // Slot drags emit both so the tray can recognise the source. The grid only
  // needs the structured payload on drops that *could* be from the tray.
  //
  // Every handler below goes through `useStableCallback`: they close over
  // props and state that change constantly, but the identity handed to the
  // memoized slots must not, or no slot would ever skip a render. The
  // latest-ref inside keeps the closures current.
  const handleDragStart = useStableCallback((e: React.DragEvent, index: number, photoId: string | undefined) => {
    setDraggedIndex(index);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', index.toString());
    if (photoId) {
      const payload = { kind: 'slot', setKey, index, photoId } as const;
      e.dataTransfer.setData(DRAG_PAYLOAD_MIME, serializeDragPayload(payload));
      setCurrentDrag(payload);
    }

    // Create custom drag image (optional - use default for now)
    (e.currentTarget as HTMLElement).style.opacity = '0.5';
  });

  const handleDragEnd = useStableCallback((e: React.DragEvent) => {
    setDraggedIndex(null);
    setDragOver(null);
    setCurrentDrag(null);
    (e.currentTarget as HTMLElement).style.opacity = '1';
  });

  const handleDragOver = useStableCallback((e: React.DragEvent, index: number) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    // The browser repeats this event all the time; without a change nothing renders.
    setDragOver(prev => (prev?.index === index && prev.dragged === dragged ? prev : { index, dragged }));
  });

  const handleDragLeave = useStableCallback((e: React.DragEvent) => {
    // Going over to something inside the cell is not leaving it; the hint would flicker.
    if (e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget)) return;
    setDragOver(null);
  });

  const handleDrop = useStableCallback((e: React.DragEvent, dropIndex: number) => {
    e.preventDefault();
    setCurrentDrag(null);

    // Dispatch decided by a pure helper (PR #62 review I4) — the component
    // stays in charge of drag-state resets but no longer holds the branch
    // logic, which is unit-tested in slotDropDispatch.test.ts.
    const action = dispatchSlotDrop({
      payload: parseDragPayload(e.dataTransfer.getData(DRAG_PAYLOAD_MIME)),
      textPlain: e.dataTransfer.getData('text/plain'),
      files: Array.from(e.dataTransfer.files),
      dropIndex,
      setKey,
    });

    switch (action.kind) {
      case 'promote':
        if (onCandidateDropped) onCandidateDropped(action.photoId, action.dropIndex);
        break;
      case 'cross-set-rejected':
        if (onCrossSetDropRejected) onCrossSetDropRejected();
        break;
      case 'reorder':
        if (onPhotoMove) onPhotoMove(action.fromIndex, action.toIndex);
        break;
      case 'files':
        // Files from the system on an OCCUPIED slot: they are for this set, and
        // what does not fit goes to Candidates. An empty slot has its own drop
        // zone inside, which has taken the files already; taking them here too
        // put every photo on the sheet twice (2026-12-29).
        if (onFilesDropped && photoSet.photos[dropIndex]) {
          void droppedFiles(e.dataTransfer).then((files) => { onFilesDropped(files); });
        }
        break;
      case 'none':
        break;
    }

    setDraggedIndex(null);
    setDragOver(null);
  });

  // Same treatment for the callbacks handed straight down to a slot. A stable
  // wrapper is never `undefined`, so the "is this handler present?" questions
  // the old inline JSX asked become explicit booleans computed here, from the
  // ORIGINAL props.
  const onSlotUpdate = useStableCallback(onPhotoUpdate);
  // The keyboard goes on from the photo that takes the place of the removed one. Without
  // it the focus was lost, and Tab began again at the top of the page.
  const focusNextRef = useRef<number | null>(null);
  const onSlotRemove = useStableCallback((photoId: string) => {
    const { photos } = photoSet;
    if (gridRef.current?.contains(document.activeElement)) {
      focusNextRef.current = photos.findIndex(p => p.id === photoId);
    }
    onPhotoRemove(photoId);
  });
  const tiles = () => gridRef.current?.querySelectorAll<HTMLElement>('[data-photo-tile]');
  useEffect(() => {
    const index = focusNextRef.current;
    if (index === null) return;
    focusNextRef.current = null;
    const all = tiles();
    all?.[Math.min(index, all.length - 1)]?.focus();
  }, [photoSet.photos]);

  /** Arrows move the focus from photo to photo. */
  const handleArrows = (e: React.KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
    const all = Array.from(tiles() ?? []);
    const index = all.indexOf(e.target as HTMLElement);
    const next = index === -1 ? null : cellByArrow(e.key, index, effectiveColumns, all.length);
    if (next === null) return;
    e.preventDefault();
    all[next].focus();
  };
  const onSlotClick = useStableCallback(onPhotoClick);
  const onSlotFilesDropped = useStableCallback(onFilesDropped);
  const onSlotAddPlaceholder = useStableCallback(onAddPlaceholder);
  const canDropFiles = !!onFilesDropped;
  const canAddPlaceholder = labelMode === 'turningpoint' && !!onAddPlaceholder;

  return (
    <Box sx={{ width: '100%', position: 'relative' }}>
      {isTransitioning ? (
        /* Loading State During Aspect Ratio Transition */
        <Box sx={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          minHeight: 400,
          bgcolor: 'background.paper',
          borderRadius: 2,
          // Removed outer grid border (redundant)
          border: 'none',
          boxShadow: 0,
          p: 4
        }}>
          <CircularProgress size={48} color="primary" sx={{ mb: 2 }} />
          <Typography variant="body1" sx={{
            color: "text.secondary"
          }}>
            {t('photoFormat.changing')}
          </Typography>
        </Box>
      ) : (
        /* Dynamic Photo Grid (3x3 or 2x5 based on layout) */
        <Box ref={gridRef} onKeyDown={handleArrows} sx={{
          display: 'grid',
          // `minmax(0, …)`: with a plain `1fr` a long file name, which does not wrap,
          // sets the width of its column and the sheet runs off the screen (2026-12-29).
          gridTemplateColumns: `repeat(${effectiveColumns}, minmax(0, 1fr))`,
          // On a phone every pixel belongs to the photos.
          gap: { xs: 0.75, sm: 2 },
          // Expand to fill parent width in all cases; parent handles xl constraint
          maxWidth: '100%',
          mx: 'unset'
        }}>
        {gridSlots.map((slot) => (
          <PhotoGridSlot
            key={slot.id}
            index={slot.index}
            label={slot.label}
            photo={slot.photo}
            setKey={setKey}
            labelMode={labelMode}
            cssRatio={currentRatio.cssRatio}
            dropHint={dragOverIndex === slot.index
              ? dropHintFor(dragged, { setKey, index: slot.index, hasPhoto: slot.photo !== null })
              : null}
            isWanted={!slot.photo && dragged !== null && (dragged.kind === 'tray' || dragged.setKey === setKey)}
            isDragging={draggedIndex === slot.index}
            onSlotUpdate={onSlotUpdate}
            onSlotRemove={onSlotRemove}
            onSlotClick={onSlotClick}
            onDragStart={handleDragStart}
            onDragEnd={handleDragEnd}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            canDropFiles={canDropFiles}
            onFilesDropped={onSlotFilesDropped}
            // The "No photo" affordance only ever sits on the first empty slot.
            showAddPlaceholder={canAddPlaceholder && slot.index === photoSet.photos.length}
            onAddPlaceholder={onSlotAddPlaceholder}
          />
        ))}
        </Box>
      )}
    </Box>
  );
};

/**
 * Memoized public export. See `arePhotoGridPropsEqual` for why `labels`
 * needs a content comparison and why the callbacks do not get one.
 */
export const PhotoGridApi = React.memo(PhotoGridApiImpl, arePhotoGridPropsEqual);
PhotoGridApi.displayName = 'PhotoGridApi';

/**
 * Empty grid cell: a react-dropzone target (or an Electron file-dialog button
 * where the native picker is available) plus the optional "No photo" action.
 * Memoized so a drag over a neighbouring slot doesn't re-run its drop zone
 * across the whole grid.
 */
const PhotoGridSlotEmpty = React.memo(function PhotoGridSlotEmpty({
  label,
  position: _position,
  onFilesDropped,
  canDropFiles,
  showAddNoPhoto,
  onAddNoPhoto,
  isWanted,
}: PhotoGridSlotEmptyProps) {
  const theme = useTheme();
  const { t } = useI18n();
  const zone = usePhotoDropZone(onFilesDropped, { disabled: !canDropFiles });
  const { isDragActive } = zone;

  return (
    <Box
      {...zone.getZoneProps()}
      sx={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        // `isWanted`: every free cell lights up while a photo is dragged, also those the
        // user is not over yet. Nobody knew where a photo may go (2026-12-31).
        bgcolor: isDragActive || isWanted ? alpha(theme.palette.primary.main, 0.12) : 'grey.50',
        color: isDragActive || isWanted ? 'primary.main' : 'grey.600',
        border: '2px dashed',
        borderColor: isDragActive || isWanted ? 'primary.main' : 'grey.400',
        borderRadius: 1,
        cursor: 'pointer',
        transition: 'all 0.2s ease-in-out',
        '&:hover': {
          bgcolor: alpha(theme.palette.primary.main, 0.08),
          borderColor: 'primary.main',
          color: 'primary.main'
        }
      }}
    >
      <input {...zone.getInputProps()} />

      {zone.importError ? (
        // Replace the slot's normal contents with an inline error so the
        // grid layout doesn't reflow — clicking the slot dismisses the
        // error and returns it to the dropzone state.
        <Box
          onClick={(e) => { e.stopPropagation(); zone.clearImportError(); }}
          sx={{ p: 1, textAlign: 'center', color: 'warning.dark' }}
        >
          <Typography variant="caption" sx={{ display: 'block', fontWeight: 500 }}>
            {zone.importError}
          </Typography>
          <Typography variant="caption" sx={{ display: 'block', opacity: 0.7, mt: 0.5 }}>
            {t('upload.clickOrDrop')}
          </Typography>
        </Box>
      ) : isDragActive ? (
        <>
          <CloudUpload sx={{ fontSize: 32, mb: 1, opacity: 0.7 }} />
          <Typography variant="body2" sx={{ fontWeight: 500, textAlign: 'center', px: 1 }}>
            {t('upload.dropImages')}
          </Typography>
        </>
      ) : (
        <>
          <ImageIcon sx={{ fontSize: { xs: 20, sm: 28 }, mb: { xs: 0, sm: 1 }, opacity: 0.6 }} />
          {label && (
            <Typography
              variant="h6"
              sx={{
                fontWeight: 700,
                fontSize: '1.1rem',
                color: 'text.secondary',
                mb: 0.5
              }}
            >
              {label}
            </Typography>
          )}
          {/* Three words per line would run out of a cell on a phone. */}
          <Typography variant="caption" sx={{ textAlign: 'center', px: 1, color: 'text.secondary', display: { xs: 'none', sm: 'block' } }}>
            {t('upload.clickOrDrop')}
          </Typography>
          {showAddNoPhoto && (
            // Turning-point only: reserve this slot as a "no photo" placeholder
            // so the surrounding TP numbering stays correct. stopPropagation +
            // preventDefault so it doesn't trigger the dropzone's file picker.
            <Button
              size="small"
              variant="text"
              startIcon={<HideImageOutlined />}
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => { e.stopPropagation(); e.preventDefault(); onAddNoPhoto(); }}
              // Its own keys: the cell around it would open the file window on Enter.
              onKeyDown={(e) => e.stopPropagation()}
              sx={{ mt: { xs: 0, sm: 0.75 }, py: 0.25, fontSize: '0.7rem', lineHeight: 1.2, color: 'text.secondary', minWidth: 0, px: 0.5, '&:hover': { color: 'primary.main' } }}
            >
              {t('photo.addNoPhoto')}
            </Button>
          )}
        </>
      )}
    </Box>
  );
});
