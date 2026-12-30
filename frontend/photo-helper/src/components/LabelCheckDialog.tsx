import {
  Button, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle, List, ListItem, Typography,
} from '@mui/material';
import { PictureAsPdf, Undo, Warning } from '@mui/icons-material';
import { useI18n } from '../contexts/I18nContext';
import type { LabelProblems, SheetPlace } from '../utils/findLabelProblems';

interface LabelCheckDialogProps {
  problems: LabelProblems;
  /** Name of a sheet as on screen. */
  sheetName: (setKey: SheetPlace['setKey']) => string;
  onBack: () => void;
  onExport: () => void;
}

/** One kind of problem: what is wrong and which photos it concerns. */
function ProblemList({ title, places, sheetName }: {
  title: string;
  places: readonly SheetPlace[];
  sheetName: LabelCheckDialogProps['sheetName'];
}) {
  const { t } = useI18n();
  return (
    <>
      <Typography sx={{ mt: 2, fontWeight: 600 }}>{title}</Typography>
      <List dense disablePadding sx={{ listStyle: 'disc', pl: 3 }}>
        {places.map(place => (
          // Camera names have no spaces, so they must be allowed to break: at
          // 320 px they would otherwise stick out of the dialog.
          <ListItem
            key={`${place.setKey}-${place.position}`}
            sx={{ display: 'list-item', px: 0, py: 0.25, overflowWrap: 'anywhere' }}
          >
            {t(place.named ? 'labelCheck.placeOfPoint' : place.label ? 'labelCheck.place' : 'labelCheck.placeUnlabelled', {
              sheet: sheetName(place.setKey),
              position: place.position,
              name: place.filename,
              label: place.label,
              named: place.named ?? '',
            })}
          </ListItem>
        ))}
      </List>
    </>
  );
}

/**
 * Asked before a PDF whose labels would not match the answer sheet, or the names of the
 * turning points. It asks
 * instead of refusing: the organiser may know better, for example when a photo is
 * on the sheet on purpose without being scored.
 */
export function LabelCheckDialog({ problems, sheetName, onBack, onExport }: LabelCheckDialogProps) {
  const { t } = useI18n();
  return (
    <Dialog open onClose={onBack} maxWidth="sm" fullWidth aria-labelledby="label-check-title">
      <DialogTitle id="label-check-title" sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
        <Warning color="warning" />
        {t('labelCheck.title')}
      </DialogTitle>
      <DialogContent>
        {problems.otherPoint.length === 0 && <DialogContentText>{t('labelCheck.intro')}</DialogContentText>}
        {problems.otherPoint.length > 0 && (
          <>
            <DialogContentText>{t('labelCheck.introPoints')}</DialogContentText>
            <ProblemList title={t('labelCheck.otherPoint')} places={problems.otherPoint} sheetName={sheetName} />
          </>
        )}
        {problems.duplicates.map(({ label, places }) => (
          <ProblemList key={label} title={t('labelCheck.duplicate', { label })} places={places} sheetName={sheetName} />
        ))}
        {(['unlabelled', 'notInAnswerSheet', 'notMeasured', 'onMarker'] as const).map(kind => problems[kind].length > 0 && (
          <ProblemList key={kind} title={t(`labelCheck.${kind}`)} places={problems[kind]} sheetName={sheetName} />
        ))}
      </DialogContent>
      <DialogActions sx={{ flexWrap: 'wrap' }}>
        <Button onClick={onExport} startIcon={<PictureAsPdf />}>
          {t('labelCheck.exportAnyway')}
        </Button>
        {/* Focused first, so that Enter never prints a wrong sheet. */}
        <Button onClick={onBack} variant="contained" autoFocus startIcon={<Undo />}>
          {t('labelCheck.back')}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
