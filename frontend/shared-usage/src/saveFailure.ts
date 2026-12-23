import { track } from './track';

/**
 * Reports the state of saving: one event when it starts to fail and one when it
 * works again, however many saves fail in between. Returns a function to call
 * with the current state; repeating the same state says nothing. Kept free of
 * React like the rest of this package: the apps call it from an effect.
 *
 * `workId` names the work being saved, where an app can open another one. It is
 * only compared, never sent. The unsaved work is then gone, not saved, so a
 * failure that disappears together with it is not a recovery.
 */
export function saveFailureReporter(): (isFailing: boolean, workId?: string) => void {
  let reported = false;
  let lastWorkId: string | undefined;
  return (isFailing, workId) => {
    if (workId !== lastWorkId) reported = false;
    lastWorkId = workId;
    if (isFailing === reported) return;
    reported = isFailing;
    if (isFailing) track('save_failed');
    else track('save_recovered');
  };
}
