// Counts and durations leave the page only as one of a few ranges. An exact
// number ("37 photos in 143 s") adds nothing to the questions we ask, while
// several exact numbers together could single out one competition.

export type CountBucket = '0' | '1' | '2-5' | '6-10' | '11-20' | '21+';
export type SecondsBucket = '0-2' | '3-10' | '11-30' | '31-60' | '61+';

/**
 * Range a count falls into. Anything that is not a positive number (NaN from a
 * missing length included) is '0', because this must never throw.
 */
export function countBucket(count: number): CountBucket {
  if (!(count >= 1)) return '0';
  if (count < 2) return '1';
  if (count <= 5) return '2-5';
  if (count <= 10) return '6-10';
  if (count <= 20) return '11-20';
  return '21+';
}

/** Range, in whole seconds, a duration in milliseconds falls into. */
export function secondsBucket(milliseconds: number): SecondsBucket {
  const seconds = Math.floor(milliseconds / 1000);
  if (!(seconds >= 3)) return '0-2';
  if (seconds <= 10) return '3-10';
  if (seconds <= 30) return '11-30';
  if (seconds <= 60) return '31-60';
  return '61+';
}
