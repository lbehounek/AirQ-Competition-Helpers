/**
 * Leave the editor for the start screen: over the app's own bridge on the desktop,
 * the landing page at `/` on the web. One definition for the header button and
 * the start-up error screen.
 *
 * This tears the page down, so with a competition open the caller must have
 * dealt with unsaved work first (see `leaveEditor` in AppApi).
 */
export async function goToStart(): Promise<void> {
  const api = window.electronAPI;
  if (!api) {
    window.location.href = '/';
    return;
  }
  // A bridge WITHOUT the channel is version skew. A plain `?.()` would leave a
  // dead button with nothing logged, so it is reported.
  if (!api.goHome) {
    console.error('electronAPI.goHome is missing — desktop shell is out of date');
    return;
  }
  // Caught, so a rejected IPC is not an unhandled rejection.
  await api.goHome().catch((err: unknown) => console.error('goHome failed', err));
}
