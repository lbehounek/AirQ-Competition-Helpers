/** One tab sends a competition at a time. */

/**
 * Run `run` unless another tab is just backing the same competition up; `'busy'` then, and
 * `run` was not called. A lock of its own, not the one of the competition: sending takes
 * minutes, and the map or the editor in another tab must be able to go on saving.
 * Where there are no locks (the Windows app has one window) it simply runs.
 */
export async function withBackupLock<T>(competitionId: string, run: () => Promise<T>): Promise<T | 'busy'> {
  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
  if (!locks) return run();
  return locks.request(`airq-backup-${competitionId}`, { ifAvailable: true }, (lock) => (lock ? run() : 'busy' as const));
}
