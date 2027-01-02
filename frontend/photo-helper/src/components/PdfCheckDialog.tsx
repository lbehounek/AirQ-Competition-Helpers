import { Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack, Typography } from '@mui/material';
import { AddPhotoAlternateOutlined, Edit, FactCheckOutlined, GridOn, PhotoLibraryOutlined, PictureAsPdf, RadioButtonUnchecked, Route, Title, TurnRight, WarningAmber } from '@mui/icons-material';
import type { ReactNode } from 'react';
import { useI18n } from '../contexts/I18nContext';
import { usePlural } from '../hooks/usePlural';
import { usePointWords } from '../hooks/usePointWords';
import { isOnlyToCorrect, placeholdersIn, trayOf, type PdfCheckPart, type PrintedPhoto } from '../utils/checkBeforePdf';
import type { LabelProblems, SheetPlace } from '../utils/findLabelProblems';
import type { WaitingTrackPhotos } from '../utils/findWaitingTrackPhotos';
import type { WaitingTurningPhotos } from '../utils/findWaitingTurningPhotos';
import { LISTED_FILES } from '../utils/shortFileList';
import { shownTitle } from '../utils/shownTitles';

type SheetName = (setKey: SheetPlace['setKey']) => string;

interface PdfCheckDialogProps {
  /** The checks of the sheets the PDF will have: one, or both kinds in one PDF. */
  parts: readonly PdfCheckPart[];
  /** Name of a sheet as on screen. */
  sheetName: (setKey: SheetPlace['setKey'], kind: PdfCheckPart['kind']) => string;
  /** Close without a PDF. */
  onClose: () => void;
  /** Close and go to the place where it can be put right. */
  onFix: () => void;
  onExport: () => void;
}

/** One thing to look at: an icon, one sentence, and what it is about. */
function Finding({ icon, title, children }: { icon: ReactNode; title: string; children?: ReactNode }) {
  return (
    <Box component="section" sx={{ display: 'flex', gap: 1.5, alignItems: 'flex-start' }}>
      <Box aria-hidden sx={{ display: 'flex', mt: 0.125 }}>{icon}</Box>
      <Box sx={{ minWidth: 0, flex: 1 }}>
        <Typography component="h3" variant="body1" sx={{ fontWeight: 600 }}>{title}</Typography>
        {children}
      </Box>
    </Box>
  );
}

/** A sentence of a finding, quieter than its title. */
const Note = ({ children }: { children: ReactNode }) => (
  <Typography variant="body2" sx={{ mt: 0.5, color: 'text.secondary' }}>{children}</Typography>
);

/**
 * File names or places. They have no spaces, so they must be allowed to break: at 320 px
 * they would otherwise stick out of the dialog.
 */
function Items({ items }: { items: readonly string[] }) {
  return (
    <Box component="ul" sx={{ my: 0.5, pl: 2.5, listStyle: 'disc', overflowWrap: 'anywhere', typography: 'body2' }}>
      {items.map((item, i) => <li key={i}>{item}</li>)}
    </Box>
  );
}

/**
 * Turning points of the map that the PDF would miss, or photos printed as turning points
 * although the map does not mark them so (LPH-25, 2026-12-29). The last photo is always
 * printed as FP, whichever it is, so nothing on the sheet would look wrong.
 */
function TurningFindings({ waiting, unmarked, icon }: { waiting: WaitingTurningPhotos; unmarked: readonly PrintedPhoto[]; icon: ReactNode }) {
  const { t } = useI18n();
  const { shown, names } = usePointWords();
  const { ids, onTrackSheets, removed, unreadable } = waiting;
  const someMissing = ids.length + onTrackSheets.length + removed.length + unreadable.length > 0;
  return (
    <>
      {someMissing && (
        <Finding icon={icon} title={t('turningWaiting.title')}>
          {ids.length > 0 && <Note>{t('turningWaiting.inCandidates', { count: ids.length })}</Note>}
          {onTrackSheets.length > 0 && <Note>{t('turningWaiting.onTrackSheets', { count: onTrackSheets.length })}</Note>}
          {removed.length > 0 && <Note>{t('turningWaiting.removed', { count: removed.length })}</Note>}
          {unreadable.length > 0 && (
            <>
              <Note>{t('turningWaiting.unreadable')}</Note>
              <Items items={unreadable.map(p => p.filename)} />
            </>
          )}
          <Note>{t('turningWaiting.consequence', names)}</Note>
        </Finding>
      )}
      {unmarked.length > 0 && (
        <Finding icon={icon} title={t('turningWaiting.titleUnmarked')}>
          <Note>{t('turningWaiting.unmarked')}</Note>
          <Items items={unmarked.map(({ photo, label }) => `${shown(label)}: ${photo.filename}`)} />
          <Note>{t('turningWaiting.unmarkedHint')}</Note>
        </Finding>
      )}
    </>
  );
}

/** Track photos of the map that the PDF would miss although the answer sheet has a line for them (2026-12-29). */
function TrackFinding({ waiting, icon }: { waiting: WaitingTrackPhotos; icon: ReactNode }) {
  const { t } = useI18n();
  return (
    <Finding icon={icon} title={t('trackWaiting.title')}>
      <Note>{t('trackWaiting.consequence')}</Note>
      {(['inTray', 'onTurningSheets', 'removed', 'unreadable'] as const).map(where => waiting[where].length > 0 && (
        <div key={where}>
          <Note>{t(`trackWaiting.${where}`)}</Note>
          <Items items={waiting[where].map(photo => photo.filename)} />
        </div>
      ))}
    </Finding>
  );
}

/** Labels that would not match the answer sheet, or the names of the turning points. */
function LabelFinding({ problems, sheetName, icon }: { problems: LabelProblems; sheetName: SheetName; icon: ReactNode }) {
  const { t } = useI18n();
  const { shown } = usePointWords();
  /** One photo as the user can find it, and what is printed on it. */
  const place = ({ setKey, position, filename, label, named }: SheetPlace) =>
    t(named ? 'labelCheck.placeOfPoint' : label ? 'labelCheck.place' : 'labelCheck.placeUnlabelled', {
      sheet: sheetName(setKey), position, name: filename, label: shown(label), named: shown(named ?? ''),
    });
  const groups: Array<[title: string, places: readonly SheetPlace[]]> = [
    [t('labelCheck.otherPoint'), problems.otherPoint],
    ...problems.duplicates.map(({ label, places }): [string, SheetPlace[]] => [t('labelCheck.duplicate', { label }), places]),
    ...(['unlabelled', 'notInAnswerSheet', 'notMeasured', 'onMarker'] as const)
      .map((kind): [string, SheetPlace[]] => [t(`labelCheck.${kind}`), problems[kind]]),
  ];
  return (
    <Finding icon={icon} title={t('labelCheck.title')}>
      <Note>{t(problems.otherPoint.length > 0 ? 'labelCheck.introPoints' : 'labelCheck.intro')}</Note>
      {groups.filter(([, places]) => places.length > 0).map(([title, places]) => (
        <div key={title}>
          <Typography variant="body2" sx={{ mt: 1 }}>{title}</Typography>
          <Items items={places.map(place)} />
        </div>
      ))}
    </Finding>
  );
}

/**
 * Track photos without a circle, by what is printed on them. In a UL competition only, see
 * `PdfCheck.uncircled`. The article stands small below, for who wants to look it up.
 */
function UncircledFinding({ photos }: { photos: readonly PrintedPhoto[] }) {
  const { t } = useI18n();
  const plural = usePlural();
  return (
    <Finding icon={<RadioButtonUnchecked color="action" />} title={plural('pdfCheck.uncircled', photos.length)}>
      <Note>{t('pdfCheck.uncircledHint', { photos: photos.map(({ label, photo }) => label || photo.filename).join(', ') })}</Note>
      <Typography variant="caption" component="p" sx={{ mt: 0.5, color: 'text.secondary' }}>{t('pdfCheck.uncircledArticle')}</Typography>
    </Finding>
  );
}

/** Everything found on the sheets of one kind; nothing when they are in order. */
function KindFindings({ part: { kind, check, unmarked }, withHeading, sheetNameOf }: {
  part: PdfCheckPart;
  /** Whether to say which kind it is: only when the PDF has both. */
  withHeading: boolean;
  sheetNameOf: PdfCheckDialogProps['sheetName'];
}) {
  const { t } = useI18n();
  const plural = usePlural();
  const { names } = usePointWords();
  const warning = <WarningAmber color="warning" />;
  const sheetName: SheetName = setKey => sheetNameOf(setKey, kind);
  const { turning, track, labels, freeCells, titles, uncircled } = check;
  if (!turning && !track && !labels && !freeCells && titles.length === 0 && uncircled.length === 0) return null;
  const printedTitles = titles.map(({ setKey, title }) => ({ setKey, title: shownTitle(title, names) }));
  return (
    <Stack spacing={2.5} data-testid={`pdf-check-${kind}`}>
      {withHeading && (
        <Typography variant="subtitle2" component="h3" sx={{ display: 'flex', alignItems: 'center', gap: 1, color: 'primary.main', borderBottom: 1, borderColor: 'divider', pb: 0.5 }}>
          {kind === 'track' ? <Route fontSize="small" aria-hidden /> : <TurnRight fontSize="small" aria-hidden />}
          {t(`mode.${kind}.name`)}
        </Typography>
      )}
      {turning && <TurningFindings waiting={turning} unmarked={unmarked} icon={warning} />}
      {track && <TrackFinding waiting={track} icon={warning} />}
      {labels && <LabelFinding problems={labels} sheetName={sheetName} icon={warning} />}
      {freeCells && (
        <Finding
          icon={<GridOn color="action" />}
          title={plural('pdfCheck.freeCells', freeCells.count, { first: sheetName('set1'), second: sheetName('set2') })}
        />
      )}
      {titles.length > 0 && (
        <Finding icon={<Title color="action" />} title={t('pdfCheck.titles', { placeholder: placeholdersIn(printedTitles.map(({ title }) => title)) })}>
          <Items items={printedTitles.map(({ setKey, title }) => t('pdfCheck.titleOf', { sheet: sheetName(setKey), title }))} />
        </Finding>
      )}
      {uncircled.length > 0 && <UncircledFinding photos={uncircled} />}
    </Stack>
  );
}

/**
 * The one question before a PDF: everything that would be missing in it or would not match
 * the map, in one place (2026-12-31). Until then three dialogs could follow each other, and
 * photos left in Candidates or "TPX" in a title were printed without a word.
 *
 * For a PDF with both kinds the findings are grouped by kind. The tray is one for both, so
 * its leftovers come before the groups: after them they looked like a part of the last one.
 *
 * It asks instead of refusing, because the organiser may know better.
 */
export function PdfCheckDialog({ parts, sheetName, onClose, onFix, onExport }: PdfCheckDialogProps) {
  const { t } = useI18n();
  const plural = usePlural();
  const tray = trayOf(parts);
  const more = tray.length - LISTED_FILES;
  const leftovers = tray.length > 0 && (
    <Finding icon={<PhotoLibraryOutlined color="action" />} title={plural('pdfCheck.tray', tray.length)}>
      <Items items={[
        ...tray.slice(0, LISTED_FILES).map(p => p.filename),
        ...(more > 0 ? [t('common.andMore', { count: more })] : []),
      ]} />
    </Finding>
  );
  const correct = parts.every(({ check }) => isOnlyToCorrect(check));
  return (
    <Dialog open onClose={onClose} maxWidth="sm" fullWidth aria-labelledby="pdf-check-title">
      <DialogTitle id="pdf-check-title" sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
        <FactCheckOutlined color="primary" />
        {t('pdfCheck.title')}
      </DialogTitle>
      <DialogContent>
        <Stack spacing={2.5}>
          {parts.length > 1 && leftovers}
          {parts.map(part => <KindFindings key={part.kind} part={part} withHeading={parts.length > 1} sheetNameOf={sheetName} />)}
          {parts.length === 1 && leftovers}
        </Stack>
      </DialogContent>
      <DialogActions sx={{ flexWrap: 'wrap', px: 3, pb: 2 }}>
        <Button onClick={onExport} startIcon={<PictureAsPdf />}>
          {t('pdfCheck.exportAnyway')}
        </Button>
        {/* Focused first, so that Enter never prints a wrong sheet. */}
        <Button onClick={onFix} variant="contained" autoFocus startIcon={correct ? <Edit /> : <AddPhotoAlternateOutlined />}>
          {t(correct ? 'pdfCheck.correct' : 'pdfCheck.fix')}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
