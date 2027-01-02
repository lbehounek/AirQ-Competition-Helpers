import { useEffect } from 'react'
import type { Discipline, UlClass } from '@airq/shared-discipline'

interface UltralightRecord {
  /** What the map has stored; null before it is loaded. */
  session: { readonly discipline: Discipline; readonly ulClass?: UlClass } | null
  /** What the competition is, by the list. */
  discipline: Discipline
  ulClass: UlClass
  save: (discipline: Discipline, ulClass?: UlClass) => Promise<boolean>
}

/**
 * Keeps in the map's session that the competition is one of ultralights, and its class.
 *
 * WHY: the list of competitions holds both, but a lost list is rebuilt from the folders, and
 * there only the map can tell. Without it the user of a rebuilt list would be asked again and
 * the prints made meanwhile would be those of a rally. Sessions of rally and precision are
 * left as they are: every one of them would be rewritten by merely being opened.
 */
export function useUltralightRecord({ session, discipline, ulClass, save }: UltralightRecord): void {
  const stored = session?.discipline, storedClass = session?.ulClass
  useEffect(() => {
    if (stored === undefined) return
    const isUl = discipline === 'ul'
    if (isUl ? stored !== 'ul' || storedClass !== ulClass : stored === 'ul') {
      // The class stays when the discipline changes, as it does in the list. A failed write
      // never rejects; the save status above the map reports it.
      void save(discipline, isUl ? ulClass : undefined)
    }
  }, [stored, storedClass, discipline, ulClass, save])
}
