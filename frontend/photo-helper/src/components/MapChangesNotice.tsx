import { useEffect, useRef, useState, type MouseEvent, type Ref } from 'react';
import { Alert, AlertTitle, Box, Button } from '@mui/material';
import { Check } from '@mui/icons-material';
import { watchPageReturn } from '@airq/shared-shell';
import { useI18n } from '../contexts/I18nContext';
import { usePointWords } from '../hooks/usePointWords';
import type { MapChange, PrintedPlace } from '../utils/mapChanges';
import { LISTED_FILES } from '../utils/shortFileList';

/**
 * How long the confirmation stays off after a change and after coming back to the
 * window. Longer than a double click, and than the click that was already on its way.
 */
export const READING_TIME_MS = 1000;

/**
 * The button that confirms the changes. Only a deliberate click counts: one that began
 * on this very button after the reading time (2026-12-29: the click that brought the
 * window to the front, and the second half of a double click, printed an order nobody
 * had seen).
 *
 * The parent gives it a `key` per version of the changes. Another change then means a
 * new button, which knows nothing about a press on the old one.
 */
function ConfirmChangesButton({ onConfirm }: { onConfirm: () => void }) {
  const { t } = useI18n();
  const [ready, setReady] = useState(false);
  // Whether the press that ends in a click began here while the button was on.
  const pressed = useRef<boolean | null>(null);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    /** Turn the button off and start the reading time again. */
    const wait = () => {
      clearTimeout(timer);
      pressed.current = null;
      setReady(false);
      timer = setTimeout(() => setReady(true), READING_TIME_MS);
    };
    wait();
    const stopWatching = watchPageReturn(wait);
    return () => {
      clearTimeout(timer);
      stopWatching();
    };
  }, []);

  /** Accept a click with a press of its own, or one made by a screen reader, which has none. */
  const handleClick = (event: MouseEvent) => {
    const byPointer = event.detail > 0;
    const counts = ready && event.detail <= 1 && (byPointer ? pressed.current === true : pressed.current !== false);
    pressed.current = null;
    if (counts) onConfirm();
  };

  return (
    <Button
      variant="contained"
      color="warning"
      size="small"
      startIcon={<Check />}
      disabled={!ready}
      onPointerDown={() => { pressed.current = ready; }}
      // A key held down since before must not confirm by its repetition.
      onKeyDown={event => { pressed.current = ready && !event.repeat; }}
      onClick={handleClick}
      data-testid="map-changes-confirm"
    >
      {t('mapChanges.confirm')}
    </Button>
  );
}

interface MapChangesNoticeProps {
  changes: readonly MapChange[];
  version: number;
  sheetName: (set: PrintedPlace['set']) => string;
  /** Precision has one sheet, so naming it says nothing. */
  oneSheet: boolean;
  /** Turning points: the labels follow the order of the photos, so that is what to check. */
  byOrder: boolean;
  onConfirm: (version: number) => void;
  ref?: Ref<HTMLDivElement>;
}

/**
 * What the last syncs from the map changed on the sheets. The PDF waits for its button,
 * see `useMapChanges`. One message for all changes, however many syncs brought them.
 */
export function MapChangesNotice({ changes, version, sheetName, oneSheet, byOrder, onConfirm, ref }: MapChangesNoticeProps) {
  const { t } = useI18n();
  const { shown, names } = usePointWords();
  const labelOf = (place: PrintedPlace) => shown(place.label) || t('mapChanges.noLabel');
  /** The sheet and the label, as the user finds the photo on screen. */
  const placeOf = (place: PrintedPlace) => (oneSheet
    ? labelOf(place)
    : t('mapChanges.place', { sheet: sheetName(place.set), label: labelOf(place) }));
  /** One change in words. */
  const describe = ({ filename: file, before, after }: MapChange): string => {
    if (!before) return after ? t('mapChanges.added', { file, place: placeOf(after) }) : '';
    if (!after) return t('mapChanges.takenOff', { file, from: placeOf(before) });
    if (before.set !== after.set) return t('mapChanges.moved', { file, from: placeOf(before), place: placeOf(after) });
    return t('mapChanges.relabelled', { file, from: labelOf(before), to: labelOf(after) });
  };
  return (
    <Alert severity="warning" ref={ref} tabIndex={-1} sx={{ mb: 3, scrollMarginTop: 80 }} data-testid="map-changes">
      <AlertTitle>{t('mapChanges.title')}</AlertTitle>
      {t(byOrder ? 'mapChanges.hintTurning' : 'mapChanges.hint', names)}
      {/* A camera's file name is one long word; it must break on a phone. */}
      <Box component="ul" sx={{ my: 1, pl: 2.5, listStyle: 'disc', overflowWrap: 'anywhere' }}>
        {changes.slice(0, LISTED_FILES).map(change => <li key={change.photoId}>{describe(change)}</li>)}
        {changes.length > LISTED_FILES && <li>{t('common.andMore', { count: changes.length - LISTED_FILES })}</li>}
      </Box>
      <ConfirmChangesButton key={version} onConfirm={() => onConfirm(version)} />
    </Alert>
  );
}
