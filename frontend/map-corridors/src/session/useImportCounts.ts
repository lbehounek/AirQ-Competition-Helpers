import { useMemo, useRef } from 'react'

/**
 * What leaving has to know about imports: how many have been started, and how many messages
 * they left that the user has to read, such as names of refused files. Functions over refs,
 * because a wait that has already begun has to see the newest numbers. The returned object
 * stays the same for the life of the page.
 */
export function useImportCounts() {
  const startedRef = useRef(0)
  const troublesRef = useRef(0)
  return useMemo(() => ({
    noteStarted: () => { startedRef.current += 1 },
    noteTrouble: () => { troublesRef.current += 1 },
    started: () => startedRef.current,
    troubles: () => troublesRef.current,
  }), [])
}
