// How a line of an overlay is drawn, the same on the map and on the print. On its own,
// because the print must not need the map on screen.

/** What is read of an overlay, see `Overlay` in MapProviderView.tsx. */
interface LineOverlay {
  id: string
  paint?: Record<string, unknown>
  layout?: Record<string, unknown>
  dashedWhen?: unknown[]
}

/** Dash and gap in multiples of the width, as while drawing the course: long dashes, not dots. */
const DASHES = [2.4, 1]

/**
 * The layers of one line overlay: a single one, or a full and a dashed one. Two layers,
 * because a map library cannot take the dashes from the data.
 */
export function lineLayers({ id, paint, layout, dashedWhen }: LineOverlay) {
  const layer = { id: `${id}-line`, type: 'line' as const, paint: { 'line-color': '#00b3ff', 'line-width': 3, ...paint }, layout: layout ?? {} }
  if (!dashedWhen) return [layer]
  return [
    { ...layer, filter: ['!', dashedWhen] },
    { ...layer, id: `${id}-line-dashed`, filter: dashedWhen, paint: { ...layer.paint, 'line-dasharray': DASHES } },
  ]
}
