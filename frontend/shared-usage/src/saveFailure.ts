import { track } from './track';

/**
 * Reports the state of saving: one event when it starts to fail and one when it
 * works again, however many saves fail in between. Returns a function to call
 * with the current state; repeating the same state says nothing. Kept free of
 * React like the rest of this package: the apps call it from an effect.
 */
export function saveFailureReporter(): (isFailing: boolean) => void {
  let reported = false;
  return (isFailing) => {
    if (isFailing === reported) return;
    reported = isFailing;
    if (isFailing) track('save_failed');
    else track('save_recovered');
  };
}
