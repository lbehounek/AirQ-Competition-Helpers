import { isUntouchedCorridorsSession } from '@airq/competitions'

// What a competition already contains, read from the two files the apps keep.
// Only reads: the start page must never repair or rewrite an app's work.

/** A point as a share of the picture, 0 to 1 from the top left corner. */
export type SketchPoint = readonly [x: number, y: number]

/** The route and the photos on it, scaled for a small picture. */
export interface RouteSketch {
  lines: SketchPoint[][]
  photos: SketchPoint[]
}

export interface MapProgress {
  hasRoute: boolean
  /** A course, or a change of it, was drawn and not used yet. */
  hasDraft: boolean
  /** Photos with a position, without the rejected ones. */
  placed: number
  /** Photos waiting beside the map because they have no GPS position. */
  withoutPosition: number
  /** Null when there is nothing to draw. */
  sketch: RouteSketch | null
}

export interface EditorProgress {
  track: number
  turning: number
  /** Photos in the tray, not on any sheet yet. */
  waiting: number
  /** Ids of the first photos on the sheets, for the picture on the start page. */
  photoIds: string[]
}

type Json = Record<string, unknown>
const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v)
const list = (v: unknown): Json[] => (Array.isArray(v) ? v.filter(isObject) : [])
const position = (lng: unknown, lat: unknown): [number, number][] =>
  Number.isFinite(lng) && Number.isFinite(lat) ? [[lng as number, lat as number]] : []

/** Enough points for a picture 400 px wide; a recorded track has thousands. */
const MAX_LINE_POINTS = 200
/** Photos shown on the picture of the editor. */
export const PICTURE_PHOTOS = 8

/** Every n-th point, the last one always included. */
const thin = <T>(points: T[]): T[] => {
  const every = Math.ceil(points.length / MAX_LINE_POINTS)
  return points.filter((_, i) => i % every === 0 || i === points.length - 1)
}

/** Lines of a GeoJSON file; anything that is not a line is left out. */
function linesOf(geojson: unknown): [number, number][][] {
  if (!isObject(geojson)) return []
  return list(geojson.features)
    .map((f) => f.geometry)
    .filter(isObject)
    .flatMap((g): unknown[] =>
      g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' && Array.isArray(g.coordinates) ? g.coordinates : [])
    .map((line) => (Array.isArray(line) ? line.flatMap((p) => (Array.isArray(p) ? position(p[0], p[1]) : [])) : []))
    .filter((line) => line.length > 1)
}

/** The legs of an unfinished drawing, shown while there is no course yet. */
function draftLinesOf(draft: unknown): [number, number][][] {
  if (!isObject(draft)) return []
  return list(draft.legs)
    .map(({ line }) => (Array.isArray(line) ? line.flatMap((p) => (Array.isArray(p) ? position(p[0], p[1]) : [])) : []))
    .filter((line) => line.length > 1)
}

/**
 * Scale the route and the photos into one square, north up, keeping the shape.
 * A degree of longitude is shorter than one of latitude; without the cosine a
 * Czech route would look a third too wide.
 */
function sketchOf(lines: [number, number][][], photos: [number, number][]): RouteSketch | null {
  const all = [...lines.flat(), ...photos]
  if (all.length < 2) return null
  // Not Math.min(...all): spreading a long track overflows the call stack.
  const range = (i: 0 | 1) => all.reduce(([lo, hi], p) => [Math.min(lo, p[i]), Math.max(hi, p[i])], [Infinity, -Infinity])
  const [west, east] = range(0)
  const [south, north] = range(1)
  const squeeze = Math.cos(((south + north) / 2) * (Math.PI / 180))
  const width = (east - west) * squeeze
  const height = north - south
  const size = Math.max(width, height)
  if (size === 0) return null
  const place = ([lng, lat]: [number, number]): SketchPoint => [
    ((lng - west) * squeeze + (size - width) / 2) / size,
    (north - lat + (size - height) / 2) / size,
  ]
  return { lines: lines.map((line) => thin(line).map(place)), photos: photos.map(place) }
}

/** Summary of `corridors/session.json`; null when it holds something else. */
export function mapProgress(session: unknown): MapProgress | null {
  if (!isObject(session)) return null
  const kept = list(session.markers).filter((m) => m.flag !== 'reject')
  const lines = linesOf(session.geojson)
  return {
    hasRoute: lines.length > 0,
    hasDraft: isObject(session.drawingDraft),
    placed: kept.length,
    withoutPosition: list(session.noGpsPhotos).length,
    sketch: sketchOf(lines.length > 0 ? lines : draftLinesOf(session.drawingDraft), kept.flatMap((m) => position(m.lng, m.lat))),
  }
}

/** Photos of both sheets of one kind. */
const photosOf = (sets: unknown): Json[] =>
  isObject(sets) ? [sets.set1, sets.set2].filter(isObject).flatMap((s) => list(s.photos)) : []

/** Summary of the editor's `session.json`; null when it holds something else. */
export function editorProgress(session: unknown): EditorProgress | null {
  if (!isObject(session)) return null
  // `sets` is what is open in the editor; the copy of the same kind may be older.
  const openIsTurning = session.mode === 'turningpoint'
  // A cell left without a photo on purpose is not a photo: three photos and one such cell
  // were "Fotek otočných bodů: 4" (2026-12-31).
  const realPhotosOf = (sets: unknown) => photosOf(sets).filter((p) => p.isPlaceholder !== true)
  const track = realPhotosOf(openIsTurning ? session.setsTrack : session.sets)
  const turning = realPhotosOf(openIsTurning ? session.sets : session.setsTurning)
  const waiting = isObject(session.candidates) ? list(session.candidates.photos) : []
  return {
    track: track.length,
    turning: turning.length,
    waiting: waiting.filter((p) => p.flag !== 'reject').length,
    photoIds: [...track, ...turning]
      .flatMap((p) => (typeof p.id === 'string' ? [p.id] : []))
      .slice(0, PICTURE_PHOTOS),
  }
}

/**
 * Is there nothing in the competition anybody could miss? Then a new one is started
 * without offering to save it. Rejected photos and points on the ground count as content, although
 * the cards do not show them, and so does anything that could not be read. Variants of the
 * course are in a file of their own, which `readProgress` looks at.
 */
export function isEmptyCompetition(mapSession: unknown, editorSession: unknown): boolean {
  if (!isObject(editorSession)) return false
  const { sets, setsTrack, setsTurning, candidates, removedMapPhotos } = editorSession
  return isUntouchedCorridorsSession(mapSession)
    && [sets, setsTrack, setsTurning].every((kind) => photosOf(kind).length === 0)
    && !(isObject(candidates) && list(candidates.photos).length > 0)
    // The editor can still return these, and nothing else may hold their pictures.
    && list(removedMapPhotos).length === 0
}

/**
 * The step to offer first: the editor once photos are on the sheets, or once
 * every photo has its place on the map; the map in all other cases, and always while a
 * drawing of the course waits to be used, because it can still change the sheets.
 */
export function nextStep(map: MapProgress | null, editor: EditorProgress | null): 'map' | 'editor' {
  if (map?.hasDraft) return 'map'
  if (editor && editor.track + editor.turning + editor.waiting > 0) return 'editor'
  return map && map.placed > 0 && map.withoutPosition === 0 ? 'editor' : 'map'
}
