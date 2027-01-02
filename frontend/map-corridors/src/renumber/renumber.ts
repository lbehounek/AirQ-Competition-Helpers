// Photos that hold letters in a competition that numbers them, after its discipline was
// changed. One step gives them the numbers, one step gives the letters back.

import { ALL_PHOTO_LABELS, type PhotoLabel } from '@airq/shared-discipline'
import { heldLabel, type PhotoMarker } from '@airq/shared-route-core'

/** What one photo held before the step, to give it back. */
export interface LabelBefore { readonly label: PhotoLabel; readonly labelUpdatedAt?: string; readonly given: PhotoLabel }

/** The photos after the step, and what it has changed, by the id of the photo. */
export interface Renumbered { readonly markers: readonly PhotoMarker[]; readonly before: ReadonlyMap<string, LabelBefore> }

/** The photos whose label the discipline does not know: letters among numbers. In the order of the labels. */
export function strangers(markers: readonly PhotoMarker[], labels: readonly PhotoLabel[]): PhotoMarker[] {
  const order = (marker: PhotoMarker) => ALL_PHOTO_LABELS.indexOf(heldLabel(marker)!)
  return markers
    .filter((marker) => { const label = heldLabel(marker); return label !== undefined && !labels.includes(label) })
    .sort((a, b) => order(a) - order(b))
}

/**
 * Give the photos with a strange label the free labels of the discipline, in the order of the
 * strange ones: A, B, C become 1, 2, 3. A label of the discipline somebody holds already is
 * left to him, so nothing the author has numbered by hand changes. A photo for which no label
 * is left keeps what it has. `now` is the time for `labelUpdatedAt`, ISO 8601.
 */
export function renumbered(markers: readonly PhotoMarker[], labels: readonly PhotoLabel[], now: string): Renumbered {
  const taken = new Set(markers.map(heldLabel))
  const free = labels.filter((label) => !taken.has(label))
  const before = new Map<string, LabelBefore>()
  strangers(markers, labels).slice(0, free.length).forEach((marker, i) => {
    before.set(marker.id, { label: marker.label!, labelUpdatedAt: marker.labelUpdatedAt, given: free[i] })
  })
  return {
    before,
    markers: markers.map((marker) => {
      const change = before.get(marker.id)
      return change ? { ...marker, label: change.given, labelUpdatedAt: now } : marker
    }),
  }
}

/**
 * The step taken back. Only for a photo that still holds the label the step gave it, and only
 * while nobody else holds its old one: what the author has changed since then is his.
 */
export function givenBack(markers: readonly PhotoMarker[], before: ReadonlyMap<string, LabelBefore>): readonly PhotoMarker[] {
  const isOurs = (marker: PhotoMarker) => before.get(marker.id)?.given === heldLabel(marker)
  const heldByOthers = new Set(markers.filter((marker) => !isOurs(marker)).map(heldLabel))
  return markers.map((marker) => {
    const change = before.get(marker.id)
    if (!change || !isOurs(marker) || heldByOthers.has(change.label)) return marker
    const { labelUpdatedAt: _stamp, ...rest } = marker
    return { ...rest, label: change.label, ...(change.labelUpdatedAt ? { labelUpdatedAt: change.labelUpdatedAt } : {}) }
  })
}
