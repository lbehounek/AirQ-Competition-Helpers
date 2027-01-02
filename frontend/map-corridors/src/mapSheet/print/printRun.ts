import { useSyncExternalStore } from 'react'

// The one print of a map that may run at a time, for the whole app. The sheet is printed from
// the drawing and from the photo map, the course from the photo map: two of them at once are
// what makes a weak graphics card give up, and the second was then refused as a failure of
// the network (2027-01-02). Whoever starts one gets the signal that gives it up; everybody
// can see that one runs and give it up (PrintWait.tsx), also after the panel it was started
// from has been closed.

let running: AbortController | null = null
/** What had the focus when the print began: it goes back there, not to the top of the page. */
let opener: Element | null = null
const listeners = new Set<() => void>()
const changed = () => { for (const listener of listeners) listener() }

/** Begin a print. Null when one runs already: the caller starts nothing. */
export function beginPrint(): AbortSignal | null {
  if (running) return null
  running = new AbortController()
  opener = document.activeElement
  changed()
  return running.signal
}

/** The print that got `signal` is over, however it went. */
export function endPrint(signal: AbortSignal): void {
  if (running?.signal !== signal) return
  running = null
  changed()
  // The button that was pressed is disabled while it waits, and the one that cancels goes
  // away: without this the keyboard would be left on the page itself.
  const back = opener
  opener = null
  setTimeout(() => {
    const held = document.activeElement
    if ((!held || held === document.body || !held.isConnected) && back instanceof HTMLElement && back.isConnected) back.focus()
  }, 0)
}

/** Give the running print up, whoever started it. */
export function cancelPrint(): void { running?.abort() }

/** Whether a print of a map runs, anywhere in the app. */
export function usePrintRunning(): boolean {
  return useSyncExternalStore((listener) => { listeners.add(listener); return () => { listeners.delete(listener) } }, () => running !== null)
}
