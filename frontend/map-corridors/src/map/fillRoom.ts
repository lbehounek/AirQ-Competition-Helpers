interface SizedMap { getContainer: () => HTMLElement; getCanvas: () => HTMLElement; resize: () => unknown }

/**
 * Give the map the size its place on the page has now. Nothing happens when it has it
 * already, because a resize also stops a movement of the map.
 */
export function fillRoom(map: SizedMap | undefined): void {
  if (!map) return
  const room = map.getContainer(), drawn = map.getCanvas()
  if (room.clientWidth !== drawn.clientWidth || room.clientHeight !== drawn.clientHeight) map.resize()
}
