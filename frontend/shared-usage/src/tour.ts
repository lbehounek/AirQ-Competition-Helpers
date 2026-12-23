import { countBucket } from './buckets';
import type { UsageEvents } from './events';
import { track } from './track';

type TourName = UsageEvents['tour_started']['tour'];
export type TourStart = UsageEvents['tour_started']['start'];

/**
 * Reports one run of a guided tour. Returns two hooks for the tour library:
 * `shown(index)` on every step, `closed()` once at the end. A tour counts as
 * finished when its last step was on screen, whichever button closed it.
 */
export function reportTour(tour: TourName, start: TourStart, stepCount: number) {
  let furthest = -1;
  track('tour_started', { tour, start });
  return {
    shown: (index: number | undefined): void => {
      furthest = Math.max(furthest, index ?? -1);
    },
    closed: (): void => {
      if (furthest >= stepCount - 1) track('tour_finished', { tour });
      else track('tour_skipped', { tour, seen: countBucket(furthest + 1) });
    },
  };
}
