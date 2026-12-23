/**
 * Leave the editor for the start screen: the launcher window on the desktop,
 * the landing page at `/` on the web.
 *
 * One definition for the header button and the start-up error screen. `flush`
 * runs first, because both exits tear this page down and an owed write would be
 * lost with it; it must swallow its own errors (`flushPersistence` does).
 */
export async function goToStart(flush: () => Promise<void>): Promise<void> {
  const api = window.electronAPI;
  if (!api) {
    await flush();
    window.location.href = '/';
    return;
  }
  // A bridge WITHOUT the channel is version skew. A plain `?.()` would leave a
  // dead button with nothing logged, so it is reported.
  if (!api.goHome) {
    console.error('electronAPI.goHome is missing — desktop shell is out of date');
    return;
  }
  await flush();
  // Caught, so a rejected IPC is not an unhandled rejection.
  await api.goHome().catch((err: unknown) => console.error('goHome failed', err));
}
