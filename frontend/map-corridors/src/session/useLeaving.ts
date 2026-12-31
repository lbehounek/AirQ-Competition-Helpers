import { useCallback, useRef, useState } from 'react'
import { reportLeaveChoice } from '../usageReports'

/** Where the map can be left for. */
export type LeaveTarget = 'home' | 'editor'

/**
 * Leaving for the menu or the editor: save first, and when that fails, stay and let the
 * user decide. `save` has to wait for running imports too: opening another page stops them,
 * and the photos not recorded yet would be lost without a word (review, 2026-12-30). `navigateTo` opens the page without any further saving.
 *
 * `troubles` counts the messages about imports the user has to read. When one more comes
 * during the wait, the page stays although everything is saved: the next page would replace
 * the message at once, and nobody would learn that a file was refused (review, 2026-12-31).
 * The message is on the screen by then, so the next click leaves.
 */
export function useLeaving({ save, navigateTo, troubles }: {
  save: () => Promise<boolean>
  troubles: () => number
  navigateTo: (target: LeaveTarget) => void
}) {
  // `leavingTo` covers the wait for the last save; `leaveTarget` is set when that
  // save failed and the user has to decide.
  const [leavingTo, setLeavingTo] = useState<LeaveTarget | null>(null)
  const [leaveTarget, setLeaveTarget] = useState<LeaveTarget | null>(null)
  // Set once the user has chosen to leave without saving, so the browser does
  // not ask the same question again (see the `beforeunload` effect in App.tsx).
  const leavingUnsavedRef = useRef(false)
  // `troubles` before the first try. Kept while the question after a failed save is open:
  // it covers the message, so that has not been read when saving works on another try.
  const knownTroublesRef = useRef<number | null>(null)

  /**
   * Save, then leave. When saving fails, stay and ask: the editor would open
   * against stale picks, and edits made since the last good save would be lost
   * (STO-20, UX-N11).
   */
  const leaveFor = useCallback(async (target: LeaveTarget) => {
    setLeavingTo(target)
    const known = knownTroublesRef.current ?? troubles()
    const saved = await save()
    knownTroublesRef.current = saved ? null : known
    // Reset even when navigating: the browser may restore this very page from its
    // back/forward cache, and the buttons must work then.
    setLeavingTo(null)
    setLeaveTarget(saved ? null : target)
    if (saved && troubles() === known) navigateTo(target)
  }, [save, navigateTo, troubles])

  /** The answers to the question after a failed save; null while there is none. */
  const unsavedChoices = leaveTarget && {
    onStay: () => {
      reportLeaveChoice('stay')
      knownTroublesRef.current = null
      setLeaveTarget(null)
    },
    onRetry: () => {
      reportLeaveChoice('retry')
      void leaveFor(leaveTarget)
    },
    onLeave: () => {
      reportLeaveChoice('leave')
      leavingUnsavedRef.current = true
      // The browser may bring this very page back; a message read since then would keep it.
      knownTroublesRef.current = null
      setLeaveTarget(null)
      navigateTo(leaveTarget)
    },
  }

  /** Whether the user has chosen to leave without saving. */
  const leavesUnsaved = useCallback(() => leavingUnsavedRef.current, [])

  return { leavingTo, leaveFor, unsavedChoices, leavesUnsaved }
}
