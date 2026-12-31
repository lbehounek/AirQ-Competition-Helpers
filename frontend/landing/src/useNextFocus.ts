import { useCallback, useLayoutEffect, useRef } from 'react'

type Find = () => HTMLElement | null | undefined

/**
 * Whether nothing usable has the focus. A button disabled while its change is stored
 * counts too: browsers take the focus from it only a moment later.
 */
function isFocusLost(): boolean {
  const at = document.activeElement
  return !at || at === document.body || at.matches(':disabled')
}

/**
 * Puts the focus where the work goes on after the focused button has left the page
 * (a deleted row, a closed form). Without it the focus was nowhere: a screen reader
 * fell silent and nobody working by keyboard saw where they were (2026-12-29).
 *
 * Only a lost focus is placed. The list may be read for seconds after a change, and
 * whoever went on to the search field meanwhile must not be torn out of it.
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
    if (!wanted.current) return
    if (!isFocusLost()) {
      // The user is already somewhere else; later it would be even less expected.
      wanted.current = null
      return
    }
    const target = wanted.current()
    if (!target || target.matches(':disabled')) return
    wanted.current = null
    target.focus()
  })
  return useCallback((find: Find) => { wanted.current = find }, [])
}
