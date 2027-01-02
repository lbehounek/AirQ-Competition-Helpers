import { Box, Typography, useMediaQuery, useTheme } from '@mui/material';
import { useI18n } from '../../contexts/I18nContext';
import { useLayoutMode } from '../../contexts/LayoutModeContext';
import { usePointWords } from '../../hooks/usePointWords';
import type { OnPhotoFiles } from '../../hooks/usePhotoDropZone';
import type { ApiPhoto, ApiPhotoSession } from '../../types/api';
import { getGridCapacity } from '../../utils/getGridCapacity';
import { gridShapeFor } from '../../utils/gridShapeFor';
import type { SheetDrop } from '../../utils/sheetDrop';
import type { SheetLabels } from '../../utils/sheetLabels';
import { shownTitles } from '../../utils/shownTitles';
import { EditableHeading } from '../EditableHeading';
import { GridSizedDropZone } from '../GridSizedDropZone';
import { PhotoGridApi } from '../PhotoGridApi';
import { SheetCard } from './SheetCard';

type SetKey = 'set1' | 'set2';

/** What one sheet can do. All of lasting identity, or no grid would ever skip a render. */
export interface SheetHandlers {
  onPhotoUpdate: (photoId: string, canvasState: ApiPhoto['canvasState']) => void;
  onPhotoRemove: (photoId: string) => void;
  onPhotoClick: (photo: ApiPhoto) => void;
  onFilesDropped: OnPhotoFiles;
  onPhotosDropped: (drop: SheetDrop) => void;
}

interface TrackLayoutProps {
  sets: ApiPhotoSession['sets'];
  handlers: Record<SetKey, SheetHandlers>;
  onTitleChange: (setKey: SetKey, title: string) => void;
  labels: SheetLabels | null;
  /** Precision has one sheet. */
  isPrecision: boolean;
  loading: boolean;
  processing: boolean;
  error: string | null;
}

/**
 * The sheets with photos of the track. A sheet without photos is a small drop target;
 * two empty ones lie next to each other, so that both fit on the first screen.
 */
export function TrackLayout({ sets, handlers, onTitleChange, labels, isPrecision, loading, processing, error }: TrackLayoutProps) {
  const { t } = useI18n();
  const { names } = usePointWords();
  const { layoutMode } = useLayoutMode();
  const theme = useTheme();
  const isLarge = useMediaQuery(theme.breakpoints.up('lg'));
  const keys: readonly SetKey[] = isPrecision ? ['set1'] : ['set1', 'set2'];
  const capacity = getGridCapacity({ mode: 'track', layoutMode }, isPrecision);
  const allEmpty = keys.every(key => sets[key].photos.length === 0);
  const sideBySide = keys.length > 1 && isLarge && (layoutMode === 'portrait' || allEmpty);

  // An untouched default is shown in the words of the reader. Closing the field without a
  // change stores nothing, so it stays a default.
  const titles = shownTitles({ set1: sets.set1.title, set2: sets.set2.title }, names);

  /** One sheet, empty or not. */
  const sheet = (key: SetKey) => {
    const { photos } = sets[key];
    const on = handlers[key];
    if (photos.length === 0) {
      return (
        <SheetCard heading={<Typography variant="h5" component="h2" color="primary">{t(`sets.${key}`)}</Typography>}>
          <GridSizedDropZone
            onFilesDropped={on.onFilesDropped}
            // Follows the layout, for precision too: a place promised here that the sheet
            // does not have would send the photo to Candidates.
            maxPhotos={capacity}
            columns={layoutMode === 'portrait' ? 2 : 3}
            loading={loading}
            processing={processing}
            error={error}
            onPhotosDropped={on.onPhotosDropped}
          />
        </SheetCard>
      );
    }
    // Every photo the sheet holds is shown. It can carry 10 in landscape (a full portrait
    // sheet switched over), and the PDF prints them as 5×2; a fixed 3×3 hid the tenth
    // until it appeared on paper.
    const grid = gridShapeFor(photos.length, layoutMode);
    return (
      <SheetCard heading={
        <EditableHeading value={titles[key]} defaultValue={t(`sets.${key}`)} onChange={(next) => onTitleChange(key, next)} variant="h5" color="primary" />
      }>
        <PhotoGridApi
          photoSet={sets[key]}
          setKey={key}
          onPhotoUpdate={on.onPhotoUpdate}
          onPhotoRemove={on.onPhotoRemove}
          onPhotoClick={on.onPhotoClick}
          onFilesDropped={on.onFilesDropped}
          onPhotosDropped={on.onPhotosDropped}
          capacity={capacity}
          labels={labels?.[key] ?? []}
          labelMode="track"
          slotsOverride={grid.slots}
          columnsOverride={grid.columns}
        />
      </SheetCard>
    );
  };

  return (
    <Box sx={{ display: 'grid', gridTemplateColumns: sideBySide ? 'repeat(2, minmax(0, 1fr))' : 'minmax(0, 1fr)', gap: { xs: 2, sm: 3 }, mb: 4, alignItems: 'start' }}>
      {keys.map(key => <Box key={key} sx={{ minWidth: 0 }}>{sheet(key)}</Box>)}
    </Box>
  );
}
