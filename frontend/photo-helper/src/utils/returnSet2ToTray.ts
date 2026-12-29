import type { ApiPhoto, ApiPhotoSession, CandidateFlag } from '../types/api';

type Mode = ApiPhotoSession['mode'];
type ModeSets = ApiPhotoSession['sets'];

/** Tray flag that remembers which kind of sheet a photo came from. */
const FLAG_FOR_MODE: Record<Mode, CandidateFlag> = { track: 'pick-track', turningpoint: 'pick-turning' };

/** Photos stranded in set 2; a "no photo" cell is not one, it has no picture. */
const strandedIn = (sets: ModeSets | undefined): ApiPhoto[] =>
  (sets?.set2?.photos ?? []).filter(p => !p.isPlaceholder);

/** The same sheets with only the "no photo" cells left in set 2. */
const withoutStranded = (sets: ModeSets): ModeSets => ({
  ...sets,
  set2: { ...sets.set2, photos: sets.set2.photos.filter(p => p.isPlaceholder) },
});

/**
 * Move every photo out of set 2, in both modes, to the end of the candidate tray.
 * Returns the session and how many photos moved; the same session reference and
 * 0 when there is nothing to move, so the caller saves it only once.
 *
 * WHY: precision flying has one sheet, and set 2 is neither shown nor printed.
 * Photos still got there ("Send to set 2" in turning-point mode, or a competition
 * worked on as rally and then changed to precision) and silently disappeared from
 * the screen and from the answer sheet (LPH-14, 2026-12-29).
 *
 * The photo objects move whole, so crop, adjustments and label survive. They go
 * to the tray and not to set 1, because only the user knows where on the sheet
 * they belong. "No photo" cells stay behind: they cannot live in the tray, are
 * not photos, and are in their place again if the competition becomes rally.
 *
 * The caller must be SURE the competition is precision; for a rally one this
 * would empty its second answer sheet.
 */
export function returnSet2ToTray(session: ApiPhotoSession): { session: ApiPhotoSession; returned: number } {
  // The active mode is read from `sets`; its own bucket is only a copy and can
  // be out of date, so photos listed there alone were already removed.
  const activeKey = session.mode === 'turningpoint' ? 'setsTurning' : 'setsTrack';
  const hiddenKey = activeKey === 'setsTrack' ? 'setsTurning' : 'setsTrack';
  const hiddenMode: Mode = hiddenKey === 'setsTrack' ? 'track' : 'turningpoint';
  const hidden = session[hiddenKey];

  const active = strandedIn(session.sets);
  const inactive = strandedIn(hidden);
  if (active.length + inactive.length === 0) return { session, returned: 0 };

  const tray = session.candidates?.photos ?? [];
  const known = new Set(tray.map(p => p.id));
  const returned: ApiPhoto[] = [];
  const collect = (photos: ApiPhoto[], mode: Mode) => {
    for (const photo of photos) {
      // The tray is keyed by id, a second copy would break it.
      if (known.has(photo.id)) continue;
      known.add(photo.id);
      returned.push({ ...photo, flag: FLAG_FOR_MODE[mode], returnedFromSet2: true });
    }
  };
  collect(active, session.mode === 'turningpoint' ? 'turningpoint' : 'track');
  collect(inactive, hiddenMode);

  const sets = active.length > 0 ? withoutStranded(session.sets) : session.sets;
  return {
    session: {
      ...session,
      version: session.version + 1,
      updatedAt: new Date().toISOString(),
      sets,
      // Mirrored, or the next mode switch would bring the photos back to set 2.
      [activeKey]: sets,
      ...(hidden && inactive.length > 0 ? { [hiddenKey]: withoutStranded(hidden) } : {}),
      candidates: { photos: [...tray, ...returned] },
    },
    returned: returned.length,
  };
}
