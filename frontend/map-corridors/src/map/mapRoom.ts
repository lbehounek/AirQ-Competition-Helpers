import { OVER_MAP } from './points/overMap'

/** A part of the map in pixels from its left upper corner. */
export interface Room { left: number; top: number; right: number; bottom: number }

/** Marks what lies over the map, with where it lies (Cover). */
const COVER = 'data-map-cover'
/** Marks the area with the map and everything over it. */
export const MAP_AREA = 'data-map-area'
/** Marks an element over the map whose children may be covers, such as the one around the photo list. */
const LEVEL = 'data-map-level'
export const mapLevel = (isSheet = false) => ({ [LEVEL]: isSheet ? 'sheet' : '' })

/** Where a cover lies: a column along the right edge, or something in a corner. The logo of the map maker is at the left and the credits at the right of the bottom edge. */
export type Cover = 'right' | 'top-left' | 'top-right' | 'bottom-left' | 'logo' | 'credits'
/** What the map maker has over the map. It is low, so it is avoided last, and never at the cost of the others. */
const OF_MAP_MAKER: readonly Cover[] = ['logo', 'credits']
/** For an element over the map: the course is shown beside it, and the names of its points keep away from it. */
export const coverAt = (cover: Cover) => ({ [COVER]: cover, [OVER_MAP]: '' })
/** Less than this must stay free, otherwise the covers are not avoided: there is nowhere to go. */
const MIN_FREE = { width: 160, height: 110 }

/** What covers the map now, of the given kinds. */
const coversOf = (area: Element, kinds: readonly Cover[]): { cover: Cover; rect: DOMRect }[] =>
  [...area.querySelectorAll(`[${COVER}]`)]
    .map((element) => ({ cover: element.getAttribute(COVER) as Cover, rect: element.getBoundingClientRect() }))
    .filter(({ cover, rect }) => kinds.includes(cover) && rect.width > 0 && rect.height > 0)

/** The ways to stay clear of a cover. Something in a corner leaves free what is beside it, or what is above or below. */
function waysAround(free: Room, cover: Cover, rect: Room): Room[] {
  const left = { ...free, left: Math.max(free.left, rect.right) }, right = { ...free, right: Math.min(free.right, rect.left) }
  if (cover === 'right') return [right]
  const beside = cover === 'top-right' || cover === 'credits' ? right : left
  return [cover === 'bottom-left' || OF_MAP_MAKER.includes(cover) ? { ...free, bottom: Math.min(free.bottom, rect.top) } : { ...free, top: Math.max(free.top, rect.bottom) }, beside]
}

/** The largest part of `whole` which is left beside the covers, given in the same coordinates. */
export function roomBeside(whole: Room, covers: readonly { cover: Cover; rect: Room }[]): Room {
  const rooms = covers.reduce<Room[]>((all, { cover, rect }) => all.flatMap((free) => waysAround(free, cover, rect)), [whole])
    .filter(({ left, top, right, bottom }) => right - left >= MIN_FREE.width && bottom - top >= MIN_FREE.height)
  const size = ({ left, top, right, bottom }: Room) => (right - left) * (bottom - top)
  // None at all under an open list on a phone, which covers nearly the whole map.
  return rooms.reduce<Room | null>((best, room) => (best && size(best) >= size(room) ? best : room), null) ?? whole
}

/** The area with the map and all its covers. */
const areaOf = (container: HTMLElement): Element => container.closest(`[${MAP_AREA}]`) ?? container

/** The part of the map that nothing covers, of the kinds that matter. */
export function roomOf(container: HTMLElement, kinds: readonly Cover[] = ['right', 'top-left', 'top-right', 'bottom-left', ...OF_MAP_MAKER]): Room {
  const { left, top, right, bottom } = container.getBoundingClientRect()
  const covers = coversOf(areaOf(container), kinds), isLast = ({ cover }: { cover: Cover }) => OF_MAP_MAKER.includes(cover)
  const beside = roomBeside({ left, top, right, bottom }, covers.filter((one) => !isLast(one)))
  const free = roomBeside(beside, covers.filter(isLast))
  return { left: free.left - left, top: free.top - top, right: free.right - left, bottom: free.bottom - top }
}

/** Mark the credits which the map library has written, so that the course and the names of its points keep away from them. */
export function markCredits(container: HTMLElement): void {
  const credits = container.querySelector('.maplibregl-ctrl-attrib, .mapboxgl-ctrl-attrib')
  for (const [name, value] of Object.entries(coverAt('credits'))) credits?.setAttribute(name, value)
}

/** Tells for each measured element whether it is the credits and only got smaller. */
function creditsFolding(): (entry: ResizeObserverEntry) => boolean {
  const before = new WeakMap<Element, number>()
  return ({ target, contentRect: { width, height } }) => {
    if (target.getAttribute(COVER) !== 'credits') return false
    const was = before.get(target), now = width * height
    before.set(target, now)
    return was !== undefined && now <= was
  }
}

/**
 * Call `onChange` whenever a cover comes, goes or changes its size. Returns the way to stop.
 * The size of the map itself is not watched here, the map library tells about that.
 * When only the credits got smaller, `onCreditsFolded` is called instead: they fold by themselves
 * after a while (foldCredits.ts), and nobody expects the map to move then.
 */
export function watchCovers(container: HTMLElement, onChange: () => void, onCreditsFolded: () => void = onChange): () => void {
  if (typeof ResizeObserver === 'undefined') return () => {}
  const area = areaOf(container)
  const isFolding = creditsFolding()
  // Every one is asked, because each has to remember its size.
  const sizes = new ResizeObserver((entries) => (entries.filter((entry) => !isFolding(entry)).length > 0 ? onChange : onCreditsFolded)())
  let watched = new Set<Element>()
  const observeAll = () => {
    // Only those that came or went: a browser reports the size of each element it starts to observe,
    // so with all of them anew every change in the sheet of a phone looked like a change of the covers.
    const covers = new Set(area.querySelectorAll(`[${COVER}]`))
    watched.forEach((element) => { if (!covers.has(element)) sizes.unobserve(element) })
    covers.forEach((element) => { if (!watched.has(element)) sizes.observe(element) })
    watched = covers
    // Observing an element again changes nothing.
    levels().forEach((level) => comings.observe(level, { childList: true }))
  }
  // Only the elements directly over the map: the map library changes its own ones all the time.
  // The marked ones are looked for again each time, they may come later than the map.
  // What comes in the sheet of a phone covers nothing, and the map would jump under the finger that pulls it.
  const isInSheet = ({ target }: MutationRecord) => target instanceof Element && target.getAttribute(LEVEL) === 'sheet'
  const comings = new MutationObserver((changes) => { observeAll(); if (!changes.every(isInSheet)) onChange() })
  const levels = () => [area, container.closest('.map-surface') ?? area, ...area.querySelectorAll(`[${LEVEL}]`)]
  observeAll()
  return () => { sizes.disconnect(); comings.disconnect() }
}
