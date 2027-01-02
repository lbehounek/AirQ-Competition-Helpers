// The checks as lines of text with the place they are about. No React here, so that every
// sentence can be tested with the numbers a judge would compute.

import { heldLabel, photoMarkerDisplayName, type GroundMarker, type LaaObjectBreach, type PhotoMarker, type RouteWaypoint } from '@airq/shared-route-core'
import type { LaaCourseBreach, LngLat } from '@airq/shared-route-network'
import type { DisciplineWords } from '../contexts/DisciplineContext'
import type { LaaChecks } from './checks'

type Translate = (key: string, params?: Record<string, string | number>) => string

/** What a line is about, which decides its icon. */
export type CheckKind = 'leg' | 'course' | 'twice' | 'photo' | 'sign'

/** A window the map can open for what a line is about. */
export interface CheckWindow { readonly kind: 'photo' | 'point' | 'sign'; readonly id: string }

/** One breach, ready to be shown. */
export interface CheckLine {
  /** Stable while the breach is the same one, for React and for tests. */
  readonly key: string
  readonly kind: CheckKind
  readonly text: string
  /** "2.8.7(f)(4)", shown small beside the text. */
  readonly article: string
  /** What the map should show for it; empty for what has no place (too many photos). */
  readonly places: readonly LngLat[]
  /** The one object to open, when the line is about a single one. */
  readonly open?: CheckWindow
}

/** What the lines are made with. */
export interface LineSources {
  readonly t: Translate
  readonly words: Pick<DisciplineWords, 'pointName' | 'length'>
  readonly waypoints: readonly RouteWaypoint[]
  /** The lines of the legs, as `legLines` gives them. */
  readonly legs: readonly (readonly LngLat[])[]
  readonly photos: readonly PhotoMarker[]
  readonly signs: readonly GroundMarker[]
}

/**
 * A length as people say it: under a kilometre in metres (200 m from the axis, 150 m behind
 * the finish), from a kilometre on in kilometres with two decimals, as the rules measure.
 */
const lengthText = (valueM: number, { words }: LineSources): string =>
  (valueM < 1000 ? `${Math.round(valueM)}\u00A0m` : words.length(valueM))

/** The middle place of a line, by its points: near enough to aim the map at. */
const middleOf = (line: readonly LngLat[]): LngLat => line[Math.floor(line.length / 2)] ?? line[0]

/** "VBT → OB 1", the leg that starts in waypoint `at`. */
const legName = (at: number, { waypoints, words }: LineSources): string =>
  `${words.pointName(waypoints[at]?.name ?? '?')} → ${words.pointName(waypoints[at + 1]?.name ?? '?')}`

/** The two ends and the middle of a leg: the map fits them all. */
const legPlaces = (at: number, { legs }: LineSources): LngLat[] => {
  const line = legs[at] ?? []
  return line.length ? [line[0], middleOf(line), line[line.length - 1]] : []
}

/** One breach of the course as a line. */
function courseLine(breach: LaaCourseBreach, from: LineSources): CheckLine {
  const { t, words } = from, article = breach.article
  switch (breach.rule) {
    case 'legMin':
    case 'legMax':
      return {
        key: `${breach.rule}:${breach.at}`, kind: 'leg', article, places: legPlaces(breach.at, from),
        text: t(`laa.${breach.rule}`, { leg: legName(breach.at, from), value: words.length(breach.valueM), limit: words.length(breach.limitM) }),
      }
    case 'otherPointsMax':
      return { key: breach.rule, kind: 'course', article, places: [], text: t('laa.otherPointsMax', { value: breach.value, limit: breach.limit }) }
    case 'totalMax':
      return { key: breach.rule, kind: 'course', article, places: [], text: t('laa.totalMax', { value: words.length(breach.valueM), limit: words.length(breach.limitM) }) }
    case 'flownTwice': {
      const [one, other] = breach.legs, key = `twice:${one}:${other}`
      // Between art. 2.10.3(c) and (h) the rules do not say what holds for two legs along roads.
      const unclear = breach.alongFeatures ? ` ${t('laa.twiceAlongFeatures')}` : ''
      const text = breach.apartM === null
        ? t('laa.twiceSelf', { leg: legName(one, from) })
        : t('laa.twice', { leg: legName(one, from), other: legName(other, from), value: lengthText(breach.apartM, from) })
      return { key, kind: 'twice', article, places: [breach.at], text: text + unclear }
    }
  }
}

/** What an object is called in a line, and how the map opens it. */
interface Named { readonly name: string; readonly at: LngLat; readonly kind: 'photo' | 'sign'; readonly open: CheckWindow }

/** Every photo and sign by its id, named as the author knows it: by its number, else by its name. */
function namedObjects({ t, photos, signs }: LineSources): ReadonlyMap<string, Named> {
  const named = new Map<string, Named>()
  for (const photo of photos) {
    const label = heldLabel(photo), shown = photoMarkerDisplayName(photo)
    named.set(photo.id, {
      name: label ? t('laa.photoLabelled', { label }) : shown ? t('laa.photoNamed', { name: shown }) : t('laa.photo'),
      at: [photo.lng, photo.lat], kind: 'photo', open: { kind: photo.photoId ? 'photo' : 'point', id: photo.id },
    })
  }
  for (const sign of signs) {
    named.set(sign.id, { name: t('laa.sign', { sign: t(`groundTypes.${sign.type}`) }), at: [sign.lng, sign.lat], kind: 'sign', open: { kind: 'sign', id: sign.id } })
  }
  return named
}

/** One breach of the photos and signs as a line; null for an object that is gone meanwhile. */
function objectLine(breach: LaaObjectBreach, objects: ReadonlyMap<string, Named>, from: LineSources): CheckLine | null {
  const { t, words } = from, article = breach.article
  /** A line about the one object `id`. */
  const about = (id: string, text: (what: string) => string): CheckLine | null => {
    const object = objects.get(id)
    return object ? { key: `${breach.rule}:${id}`, kind: object.kind, article, places: [object.at], open: object.open, text: text(object.name) } : null
  }
  switch (breach.rule) {
    case 'farFromAxis':
      return about(breach.id, (what) => t('laa.farFromAxis', { what, value: lengthText(breach.valueM, from), limit: lengthText(breach.limitM, from) }))
    case 'soonAfterPoint':
      return about(breach.id, (what) => t('laa.soonAfterPoint', { what, point: words.pointName(breach.from), value: words.length(breach.valueM), limit: words.length(breach.limitM) }))
    case 'outsideCourse':
      return about(breach.id, (what) => t('laa.outsideCourse', { what, value: lengthText(breach.valueM, from), start: words.pointName('SP'), finish: words.pointName('FP') }))
    case 'falseObject':
      return about(breach.id, (what) => (breach.why === 'far'
        ? t('laa.falseFar', { what, value: lengthText(breach.valueM, from) })
        : t('laa.falseNotInCatalogue', { what })))
    case 'letterAway':
      return about(breach.id, (what) => t('laa.letterAway', { what, value: lengthText(breach.valueM, from) }))
    case 'symbolAtPoint':
      return about(breach.id, (what) => t('laa.symbolAtPoint', { what, point: words.pointName(breach.point) }))
    case 'lettersZN':
      return { key: breach.rule, kind: 'sign', article, text: t('laa.lettersZN'), places: breach.ids.flatMap((id) => { const letter = objects.get(id); return letter ? [letter.at] : [] }) }
    case 'objectsMax':
    case 'signsMax':
      return { key: breach.rule, kind: breach.rule === 'signsMax' ? 'sign' : 'photo', article, places: [], text: t(`laa.${breach.rule}`, { value: breach.value, limit: breach.limit }) }
    case 'apartMin': {
      const [one, other] = breach.ids.map((id) => objects.get(id))
      if (!one || !other) return null
      return {
        key: `apart:${breach.ids.join(':')}`, kind: one.kind, article, places: [one.at, other.at],
        text: t('laa.apartMin', { what: one.name, other: other.name, value: words.length(breach.valueM), limit: words.length(breach.limitM) }),
      }
    }
  }
}

/** All the lines, the course first and then the photos and signs in the order they were found. */
export function checkLines(checks: LaaChecks, from: LineSources): CheckLine[] {
  const objects = namedObjects(from)
  return [
    ...checks.course.map((breach) => courseLine(breach, from)),
    ...checks.objects.flatMap((breach) => objectLine(breach, objects, from) ?? []),
  ]
}
