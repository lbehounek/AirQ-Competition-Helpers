/**
 * Cross-bucket reference check for a photo id within a session.
 *
 * A photo's OPFS file is shared across the active `sets` and the per-mode
 * buckets (`setsTrack`, `setsTurning`) plus the candidate pool and the list of
 * removed map photos, which can still be returned. Deleting the
 * file from disk while ANY container still references it would break the
 * inactive mode (or the slot) on next load (PR #62 review IMP-2/3/C3).
 *
 * Call this AFTER the source container has been mutated (the photo already
 * removed from where it's leaving). Returns true if any OTHER container
 * still references the id and the file must NOT be deleted.
 *
 * Slot deletions should mirror the removal into the active mode bucket
 * (`setsTrack` or `setsTurning`) before calling, otherwise the bucket's
 * stale reference will keep the check truthy forever and the file orphans
 * after a mode-switch round-trip.
 */
import { whereEditorHolds } from '@airq/shared-handoff';
import type { ApiPhotoSession } from '../types/api';

/**
 * Whether any container of the session has the photo. The rule is shared with the map,
 * which asks the same before it deletes a file. It tolerates sessions of older versions:
 * an exception on the delete path would strand files.
 */
export function isPhotoReferencedInSession(session: ApiPhotoSession, photoId: string): boolean {
  return whereEditorHolds(session, photoId) !== null;
}
