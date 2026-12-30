import { openTool } from '@airq/shared-platform';

/**
 * Leave the editor for Map Corridors, keeping the open competition. Like
 * `goToStart`, it tears the page down: unsaved work is the caller's concern.
 * The other app opens the SAME competition directory, so an owed write has to
 * land before this is called. Never rejects: when it fails, the editor stays.
 *
 * `openId` is the competition on screen. The address does not name one when the
 * editor was opened without it, and the map would then show its own, empty place
 * instead of the competition whose name is in the bar (2026-12-28).
 */
export async function goToPlacement(openId?: string): Promise<void> {
  const params = new URLSearchParams(window.location.search);
  try {
    await openTool('map-corridors', {
      competitionId: params.get('competitionId') ?? openId ?? null,
      discipline: params.get('discipline'),
    });
  } catch (error) {
    console.error('Failed to open Map Corridors:', error);
  }
}
