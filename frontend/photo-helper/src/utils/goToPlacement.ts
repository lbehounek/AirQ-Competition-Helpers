/**
 * Leave the editor for Map Corridors, keeping the open competition. Like
 * `goToStart`, it tears the page down: unsaved work is the caller's concern.
 * The other app opens the SAME competition directory, so an owed write has to
 * land before this is called.
 *
 * `openId` is the competition on screen. The address does not name one when the
 * editor was opened without it, and the map would then show its own, empty place
 * instead of the competition whose name is in the bar (2026-12-28).
 */
export async function goToPlacement(openId?: string): Promise<void> {
  const params = new URLSearchParams(window.location.search);
  const compId = params.get('competitionId') ?? openId ?? null;
  const api = window.electronAPI;
  if (!api) {
    // Web build. Carry competitionId AND discipline across: map-corridors reads
    // its labelling mode from `?discipline=`, and in the desktop path main.js
    // stamps that from the competitions index. There is no launcher in between
    // here, so this is the only place that can.
    const qs = new URLSearchParams();
    if (compId) qs.set('competitionId', compId);
    const disc = params.get('discipline');
    if (disc) qs.set('discipline', disc);
    window.location.href = `/map-corridors/?${qs.toString()}`;
    return;
  }
  if (!api.navigateToApp) {
    console.error('electronAPI.navigateToApp is missing — desktop shell is out of date');
    return;
  }
  await api.navigateToApp('map-corridors', compId)
    .catch((err: unknown) => console.error('navigateToApp failed', err));
}
