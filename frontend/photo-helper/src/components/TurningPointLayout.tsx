import React, { useCallback, useMemo } from 'react';
import { Box, Typography, useMediaQuery, useTheme } from '@mui/material';
import { GridSizedDropZone } from './GridSizedDropZone';
import { PhotoGridApi } from './PhotoGridApi';
import { SheetCard } from './sheets/SheetCard';
import { useI18n } from '../contexts/I18nContext';
import { usePointWords } from '../hooks/usePointWords';
import { shownLabels } from '../utils/pointWords';
import { computeSheetLabels } from '../utils/sheetLabels';
import type { ApiPhoto, ApiPhotoSet } from '../types/api';
import type { OnPhotoFiles } from '../hooks/usePhotoDropZone';
import { useLayoutMode } from '../contexts/LayoutModeContext';
import { gridShapeFor } from '../utils/gridShapeFor';
import { getGridCapacity } from '../utils/getGridCapacity';
import type { SheetDrop } from '../utils/sheetDrop';

interface TurningPointLayoutProps {
  set1: ApiPhotoSet;
  set2: ApiPhotoSet;
  loading: boolean;
  /** Added files are being checked and saved. */
  processing?: boolean;
  error: string | null;
  onFilesDropped: (setKey: 'set1' | 'set2', ...files: Parameters<OnPhotoFiles>) => void;
  /**
   * Called when the user makes the FIRST (empty-state) drop. In Rally this
   * can be up to 18 photos and needs to span both sets — the caller is
   * responsible for distributing. Falls back to set1 drop if omitted.
   */
  onInitialFilesDropped?: OnPhotoFiles;
  onPhotoClick: (photo: ApiPhoto, setKey: 'set1' | 'set2') => void;
  onPhotoUpdate: (setKey: 'set1' | 'set2', photoId: string, canvasState: ApiPhoto['canvasState']) => void;
  onPhotoRemove: (setKey: 'set1' | 'set2', photoId: string) => void;
  /** Photos dropped on a page, from it, the other one or Candidates (`utils/sheetDrop`). */
  onPhotosDropped: (setKey: 'set1' | 'set2', drop: SheetDrop) => void;
  /** Insert a "no photo" placeholder at a slot in the given set (turning-point only). */
  onAddPlaceholder?: (setKey: 'set1' | 'set2', slotIndex: number) => void;
  totalPhotoCount: number;
  /**
   * Precision discipline only uses a single set of up to 9 photos
   * (SP + TP1…TP7 + FP), rally spreads its photos over two pages. The number
   * itself comes from `getGridCapacity`.
   */
  isPrecision?: boolean;
}

export const TurningPointLayout: React.FC<TurningPointLayoutProps> = ({
  set1,
  set2,
  loading,
  processing = false,
  error,
  onFilesDropped,
  onInitialFilesDropped,
  onPhotosDropped,
  onAddPlaceholder,
  onPhotoClick,
  onPhotoUpdate,
  onPhotoRemove,
  totalPhotoCount,
  isPrecision = false
}) => {
  const { t } = useI18n();
  const words = usePointWords();
  const { layoutMode } = useLayoutMode();
  const theme = useTheme();
  const isLargeScreen = useMediaQuery(theme.breakpoints.up('lg'));

  // The same function the edit dialog and the PDF use. The alphabets do not
  // matter here: turning points are SP, TP1 ... FP by position. A fresh pair of
  // arrays per render is fine, `PhotoGridApi` compares them by content.
  const turningPointLabels = shownLabels(computeSheetLabels({
    mode: 'turningpoint', isPrecision, set1, set2, chosen: 'letters', onMap: 'letters',
  }), words);
  const maxPerSet = getGridCapacity({ mode: 'turningpoint', layoutMode }, isPrecision);
  const initialDropMax = isPrecision ? maxPerSet : 2 * maxPerSet;
  // What is left in precision's hidden set 2 must not replace the big drop zone
  // with an empty grid.
  const shownPhotoCount = isPrecision ? set1.photos.length : totalPhotoCount;

  // Per-set adapters for the (setKey, …) props this component receives. All of
  // them used to be inline arrows, which made every prop of both grids change
  // identity on every render and defeated `React.memo(PhotoGridApi)` outright.
  const handleSet1Update = useCallback(
    (photoId: string, canvasState: ApiPhoto['canvasState']) => onPhotoUpdate('set1', photoId, canvasState),
    [onPhotoUpdate],
  );
  const handleSet2Update = useCallback(
    (photoId: string, canvasState: ApiPhoto['canvasState']) => onPhotoUpdate('set2', photoId, canvasState),
    [onPhotoUpdate],
  );
  const handleSet1Remove = useCallback((photoId: string) => onPhotoRemove('set1', photoId), [onPhotoRemove]);
  const handleSet2Remove = useCallback((photoId: string) => onPhotoRemove('set2', photoId), [onPhotoRemove]);
  const handleSet1Click = useCallback((photo: ApiPhoto) => onPhotoClick(photo, 'set1'), [onPhotoClick]);
  const handleSet2Click = useCallback((photo: ApiPhoto) => onPhotoClick(photo, 'set2'), [onPhotoClick]);
  const handleSet1Drop = useCallback((drop: SheetDrop) => onPhotosDropped('set1', drop), [onPhotosDropped]);
  const handleSet2Drop = useCallback((drop: SheetDrop) => onPhotosDropped('set2', drop), [onPhotosDropped]);
  const handleSet1Files = useCallback<OnPhotoFiles>((...files) => onFilesDropped('set1', ...files), [onFilesDropped]);
  const handleSet2Files = useCallback<OnPhotoFiles>((...files) => onFilesDropped('set2', ...files), [onFilesDropped]);
  // These two stay conditionally undefined — the grid treats "absent" as
  // "this affordance does not exist", so a wrapper must not be substituted.
  const handleSet1AddPlaceholder = useMemo(
    () => (onAddPlaceholder ? (idx: number) => onAddPlaceholder('set1', idx) : undefined),
    [onAddPlaceholder],
  );
  const handleSet2AddPlaceholder = useMemo(
    () => (onAddPlaceholder ? (idx: number) => onAddPlaceholder('set2', idx) : undefined),
    [onAddPlaceholder],
  );
  // Empty-state zone: `onInitialFilesDropped` wins, otherwise everything lands
  // in set1 (an empty set always fills slot 0).
  const handleInitialFiles = useCallback<OnPhotoFiles>(
    (...files) => (onInitialFilesDropped ? onInitialFilesDropped(...files) : onFilesDropped('set1', ...files)),
    [onInitialFilesDropped, onFilesDropped],
  );

  // As many cells as the set may hold, in both orientations. Logic is in
  // `utils/gridShapeFor.ts` so the boundary at count === 10 is unit-testable
  // (round-5 follow-up to feedback 2026-05-03). A precision sheet saved with ten
  // photos shows nine: AppApi warns about the tenth and refuses the PDF until it
  // is taken off, see `findOverfilledSets`.
  const set1Grid = gridShapeFor(set1.photos.length, layoutMode, maxPerSet);
  const set2Grid = gridShapeFor(set2.photos.length, layoutMode, maxPerSet);

  /**
   * Note under a page whose grid looks full although one more photo fits: the
   * landscape grid shows 3×3 until the tenth photo turns it into 5×2. Never in
   * precision, whose limit is those nine cells.
   */
  const roomForOneMore = (count: number, slots: number) =>
    count === slots && count < maxPerSet && (
      <Typography variant="body2" sx={{ mt: 1, textAlign: 'center', color: 'text.secondary' }}>
        {t('turningpoint.roomForTenth')}
      </Typography>
    );

  /** Heading of a sheet. Its name is given, unlike the titles of the track sheets. */
  const heading = (text: string) => (
    <Typography variant="h5" component="h2" color="primary">{text}</Typography>
  );

  return (
    <Box>
      {shownPhotoCount === 0 ? (
        /* Empty - Show Grid-Sized DropZone in Grid 1 position */
        <SheetCard heading={heading(t('turningpoint.photos'))}>
          <GridSizedDropZone
            onFilesDropped={handleInitialFiles}
            maxPhotos={initialDropMax}
            columns={layoutMode === 'portrait' ? 2 : maxPerSet > 9 ? 5 : 3}
            sheets={isPrecision ? 1 : 2}
            loading={loading}
            processing={processing}
            error={error}
            // Photos of the page itself go to its first sheet, also when files fill both.
            onPhotosDropped={handleSet1Drop}
          />
        </SheetCard>
      ) : (
        /* Has photos - Show both grids */
        (() => {
          const Set1 = (
            <SheetCard heading={heading(t('sets.set1'))}>
              <PhotoGridApi
                photoSet={set1}
                setKey="set1"
                onPhotoUpdate={handleSet1Update}
                onPhotoRemove={handleSet1Remove}
                onPhotoClick={handleSet1Click}
                onFilesDropped={handleSet1Files}
                onPhotosDropped={handleSet1Drop}
                capacity={maxPerSet}
                onAddPlaceholder={handleSet1AddPlaceholder}
                labels={turningPointLabels.set1}
                labelMode="turningpoint"
                slotsOverride={set1Grid.slots}
                columnsOverride={set1Grid.columns}
              />
              {roomForOneMore(set1.photos.length, set1Grid.slots)}
            </SheetCard>
          );

          const Set2 = (
            <SheetCard heading={heading(t('sets.set2'))}>
              <PhotoGridApi
                photoSet={set2}
                setKey="set2"
                onPhotoUpdate={handleSet2Update}
                onPhotoRemove={handleSet2Remove}
                onPhotoClick={handleSet2Click}
                onFilesDropped={handleSet2Files}
                onPhotosDropped={handleSet2Drop}
                capacity={maxPerSet}
                onAddPlaceholder={handleSet2AddPlaceholder}
                labels={turningPointLabels.set2}
                labelMode="turningpoint"
                slotsOverride={set2Grid.slots}
                columnsOverride={set2Grid.columns}
              />
              {roomForOneMore(set2.photos.length, set2Grid.slots)}
            </SheetCard>
          );

          // Precision: only ever render the first set (no second page).
          if (isPrecision) {
            return <Box>{Set1}</Box>;
          }

          const shouldSideBySide = isLargeScreen && layoutMode === 'portrait';
          if (shouldSideBySide) {
            return (
              <Box sx={{ display: 'flex', gap: 2, alignItems: 'flex-start', mb: 4 }}>
                <Box sx={{ flex: 1 }}>{Set1}</Box>
                <Box sx={{ flex: 1 }}>{Set2}</Box>
              </Box>
            );
          }

          return (
            <>
              <Box sx={{ mb: 4 }}>{Set1}</Box>
              <Box>{Set2}</Box>
            </>
          );
        })()
      )}
    </Box>
  );
};
