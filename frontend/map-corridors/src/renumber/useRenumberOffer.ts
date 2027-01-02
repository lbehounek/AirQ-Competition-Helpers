import { useCallback, useMemo, useState } from 'react'
import type { Discipline, PhotoLabel } from '@airq/shared-discipline'
import type { PhotoMarker } from '@airq/shared-route-core'
import { givenBack, renumbered, strangers, type LabelBefore } from './renumber'

/** What the page shows: the offer, the way back after it was taken, or nothing. */
export type RenumberNotice =
  | { readonly kind: 'offer'; readonly onTake: () => void; readonly onClose: () => void }
  | { readonly kind: 'done'; readonly onTakeBack: () => void; readonly onClose: () => void }

const keyOf = (competitionId: string | null) => `airq.renumber-declined.${competitionId ?? ''}`

/** Whether the offer was closed for this competition before. A browser without storage asks again, which is harmless. */
function wasDeclined(competitionId: string | null): boolean {
  try { return window.localStorage.getItem(keyOf(competitionId)) !== null } catch { return false }
}

function rememberDeclined(competitionId: string | null): void {
  try { window.localStorage.setItem(keyOf(competitionId), new Date().toISOString()) } catch { /* Asked again next time. */ }
}

/**
 * The offer to number the photos of a competition that became one of ultralights while its
 * photos had letters. Offered once, in the page, never as a dialog (the owner, 2027-01-02):
 * closing it is remembered for the competition. Only for the ultralights: precision flying
 * has numbers too, but its screens stay as they are.
 */
export function useRenumberOffer({ competitionId, discipline, labels, markers, setMarkers }: {
  competitionId: string | null; discipline: Discipline; labels: readonly PhotoLabel[]
  markers: readonly PhotoMarker[]
  /** Changes the photos as they are at that moment, as every other change of them does. */
  setMarkers: (change: (now: readonly PhotoMarker[]) => readonly PhotoMarker[]) => unknown
}): RenumberNotice | null {
  const [taken, setTaken] = useState<ReadonlyMap<string, LabelBefore> | null>(null)
  const [isDeclined, setDeclined] = useState(() => wasDeclined(competitionId))
  const hasStrangers = useMemo(() => discipline === 'ul' && strangers(markers, labels).length > 0, [discipline, markers, labels])

  const onTake = useCallback(() => {
    const step = renumbered(markers, labels, new Date().toISOString())
    setTaken(step.before)
    // Computed again over what is stored at that moment: a photo imported meanwhile stays.
    void setMarkers((now) => renumbered(now, labels, new Date().toISOString()).markers)
  }, [markers, labels, setMarkers])
  const onTakeBack = useCallback(() => {
    if (taken) void setMarkers((now) => givenBack(now, taken))
    setTaken(null)
  }, [taken, setMarkers])
  const onCloseOffer = useCallback(() => { rememberDeclined(competitionId); setDeclined(true) }, [competitionId])
  const onCloseDone = useCallback(() => setTaken(null), [])

  return useMemo(() => {
    if (discipline !== 'ul') return null
    if (taken) return { kind: 'done', onTakeBack, onClose: onCloseDone }
    return hasStrangers && !isDeclined ? { kind: 'offer', onTake, onClose: onCloseOffer } : null
  }, [discipline, taken, hasStrangers, isDeclined, onTake, onTakeBack, onCloseOffer, onCloseDone])
}
