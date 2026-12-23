/**
 * Pure half of the track ⇄ turning-point switch: which photos still need an
 * image link before the switch, what the session looks like after it, and which
 * links nothing uses any more.
 *
 * WHY pure: the switch must be ONE synchronous step on the live session. The
 * old version waited for storage and then rebuilt the session from a copy taken
 * at the click, so photos and titles still being saved were dropped (LPH-N01,
 * STO-N07; 2026-12-23). Everything asynchronous now happens before this runs.
 */
import type { ApiPhoto, ApiPhotoSession } from '../types/api';
import { defaultTrackSetTitles } from './defaultTrackSetTitles';

type Mode = ApiPhotoSession['mode'];
type ModeSets = ApiPhotoSession['sets'];

const bucketKey = (mode: Mode): 'setsTrack' | 'setsTurning' =>
  mode === 'track' ? 'setsTrack' : 'setsTurning';

/** The stored sheets of `mode`, or empty ones for a session that never had any. */
const bucketFor = (session: ApiPhotoSession, mode: Mode): ModeSets =>
  session[bucketKey(mode)] ?? { set1: { title: '', photos: [] }, set2: { title: '', photos: [] } };

/** Apply `change` to every photo of both sheets. */
const mapPhotos = (sets: ModeSets, change: (p: ApiPhoto) => ApiPhoto): ModeSets => ({
  set1: { ...sets.set1, photos: sets.set1.photos.map(change) },
  set2: { ...sets.set2, photos: sets.set2.photos.map(change) },
});

/**
 * Ids of photos in `mode`'s sheets that have no image link yet. Picks the map
 * sends into the hidden mode are stored that way. Placeholders are skipped:
 * they never have a picture.
 */
export function photoIdsMissingUrl(session: ApiPhotoSession, mode: Mode): string[] {
  const { set1, set2 } = bucketFor(session, mode);
  return [...set1.photos, ...set2.photos]
    .filter(p => !p.url && !p.isPlaceholder)
    .map(p => p.id);
}

/**
 * The session after switching to `mode`. Returns the same reference when that
 * mode is already active.
 *
 * The outgoing sheets are parked in their bucket WITH their image links: a
 * photo whose bytes are still being written can only be saved through its link,
 * and keeping it makes switching back instant. `urls` supplies links for the
 * incoming photos that had none.
 */
export function switchSessionMode(
  session: ApiPhotoSession,
  mode: Mode,
  options: { isPrecision: boolean; urls: ReadonlyMap<string, string> },
): ApiPhotoSession {
  if (session.mode === mode) return session;

  const incoming = mapPhotos(
    bucketFor(session, mode),
    p => (p.url ? p : { ...p, url: options.urls.get(p.id) ?? '' }),
  );
  // Untitled track sheets get the discipline's default title; turning-point
  // sheets are printed without one.
  const defaults = defaultTrackSetTitles(options.isPrecision);
  const titled = (key: 'set1' | 'set2') =>
    mode === 'track' && !incoming[key].title?.trim()
      ? { ...incoming[key], title: defaults[key] }
      : incoming[key];
  const sets: ModeSets = { set1: titled('set1'), set2: titled('set2') };

  return {
    ...session,
    mode,
    sets,
    [bucketKey(session.mode)]: session.sets,
    [bucketKey(mode)]: sets,
    version: session.version + 1,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * `blob:` URLs that `previous` holds and `next` no longer does — safe to revoke
 * once `next` is the live session.
 *
 * WHY they exist: opening a competition creates separate URLs for the active
 * sheets and for their bucket copy, and a switch replaces that copy. Comparing
 * the two sessions, rather than listing buckets, makes it impossible to revoke
 * a URL that is still on screen (feedback 2026-04-26 #4, photos disappearing).
 */
export function collectOrphanedBlobUrls(previous: ApiPhotoSession, next: ApiPhotoSession): string[] {
  const urlsOf = (session: ApiPhotoSession): string[] =>
    [session.sets, session.setsTrack, session.setsTurning]
      .flatMap(sets => [...(sets?.set1?.photos ?? []), ...(sets?.set2?.photos ?? [])])
      .concat(session.candidates?.photos ?? [])
      .map(p => p.url)
      .filter(url => url?.startsWith('blob:'));
  const alive = new Set(urlsOf(next));
  return [...new Set(urlsOf(previous))].filter(url => !alive.has(url));
}
