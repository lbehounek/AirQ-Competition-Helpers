import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { flushSync } from 'react-dom'

/**
 * What the row of tools gives up when it is too long, one after another: first the words
 * nobody misses, then what is used least. What is given up is in "More" (MoreTools.tsx).
 * Loading and drawing always stay, and the places for photos and signs stay the longest: with
 * a mouse they are dragged from here, which cannot be done from a window.
 */
export const GIVEN_UP = ['provider', 'option', 'placeWords', 'export', 'results', 'baseMap', 'place', 'importWords'] as const
export type GivenUp = typeof GIVEN_UP[number]

/** Whether the row has already given this up at `level`. */
export const isGivenUp = (what: GivenUp, level: number): boolean => GIVEN_UP.indexOf(what) < level

const isTooLong = (row: HTMLElement): boolean => row.scrollWidth > row.clientWidth + 1

/**
 * Call `onWidth` once before the next painting and then with every other width of the element.
 * Only the width: the height changes with what the row shows, and measuring again because of
 * that would never end. Returns the way to stop.
 */
function watchWidth(element: HTMLElement | null, onWidth: () => void): (() => void) | undefined {
  if (!element || typeof ResizeObserver === 'undefined') return undefined
  let width: number | null = null
  const observer = new ResizeObserver(([{ contentRect }]) => {
    if (contentRect.width === width) return
    width = contentRect.width
    onWidth()
  })
  observer.observe(element)
  return () => observer.disconnect()
}

/** Give up from the level `from` on until the row fits, and return where it ended. */
function giveUpUntilItFits(row: HTMLElement | null, from: number, show: (level: number) => void): number {
  let level = from
  // Every step is drawn at once, so that the next one measures what is really there.
  flushSync(() => show(level))
  while (row && isTooLong(row) && level < GIVEN_UP.length) {
    level += 1
    flushSync(() => show(level))
  }
  return level
}

/**
 * How much the row has to give up to stay one line, 0 when all of it fits. It is measured and
 * not guessed from the width of the window: the same tools are longer in one language than in
 * the other, and their number depends on the competition.
 *
 * `contents` names what is in the row; when it changes, or the width does, the row begins from
 * all of it again. `waits` names what only got longer for a while ("Exporting…"): then it
 * only gives up more, because to begin again would close the open window with the tool that works.
 */
export function useToolFit(row: RefObject<HTMLElement | null>, contents: string, waits: string): number {
  const [level, setLevel] = useState(0)
  const reached = useRef(0)
  useLayoutEffect(() => watchWidth(row.current, () => { reached.current = giveUpUntilItFits(row.current, 0, setLevel) }), [row, contents])
  useLayoutEffect(() => watchWidth(row.current, () => { reached.current = giveUpUntilItFits(row.current, reached.current, setLevel) }), [row, waits])
  useEffect(() => {
    // The letters of the app come later than its first look and have another width.
    let isHere = true
    void document.fonts?.ready.then(() => { if (isHere) reached.current = giveUpUntilItFits(row.current, 0, setLevel) })
    return () => { isHere = false }
  }, [row])
  return level
}
