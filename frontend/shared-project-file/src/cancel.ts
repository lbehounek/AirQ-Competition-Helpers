/** Thrown inside the package when the caller's signal was aborted; never leaves it. */
export class CancelledError extends Error {
  override name = 'CancelledError';
}

/** Stop here when the user has cancelled. Called between any two steps that take time. */
export function stopIfCancelled(signal: AbortSignal | undefined): void {
  if (signal?.aborted) throw new CancelledError('Cancelled');
}

/** How far a save or an opening is, counted in photos. */
export interface ProjectProgress {
  /** Saving reads; opening first checks the whole file and then writes. */
  phase: 'reading' | 'checking' | 'writing';
  done: number;
  total: number;
}
