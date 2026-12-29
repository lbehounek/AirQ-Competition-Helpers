import { useCallback, useLayoutEffect, useRef } from 'react'

type Find = () => HTMLElement | null | undefined

/**
 * Puts the focus where the work goes on after the focused button has left the page
 * (a deleted row, a closed form). Without it the focus was nowhere: a screen reader
 * fell silent and nobody working by keyboard saw where they were (2026-12-29).
 *
 * @returns a function to call with a way to find the element. It is looked for after
 *   every render until it is there and can be focused, because a change only shows
 *   once the list has been read again.
 */
export function useNextFocus(): (find: Find) => void {
  const wanted = useRef<Find | null>(null)
  // Right with the render that shows the change. A plain effect may still be waiting
  // from the render before, and would focus behind a dialog that is just closing.
  useLayoutEffect(() => {
    const target = wanted.current?.()
    if (!target || target.matches(':disabled')) return
    wanted.current = null
    target.focus()
  })
  return useCallback((find: Find) => { wanted.current = find }, [])
}
