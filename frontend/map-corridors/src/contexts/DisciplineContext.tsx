import { createContext, useContext, useMemo, type ReactNode } from 'react'
import { DEFAULT_UL_CLASS, formatLength, shownPointName, unitsOf, type Discipline, type UlClass, type Units } from '@airq/shared-discipline'
import { useI18n } from './I18nContext'

/** What the screens of the map need to know about the discipline of the open competition. */
export interface DisciplineWords {
  readonly discipline: Discipline
  /** The class of a competition of ultralights; it decides only what is checked. */
  readonly ulClass: UlClass
  readonly units: Units
  /**
   * A stored name of a point (SP, TP 4, FP) as this competition reads it: VBT, OB 4, KBT for
   * ultralights in Czech, unchanged everywhere else. For the screen and the print only:
   * whatever is stored, compared or put into a file keeps the stored name.
   */
  readonly pointName: (stored: string) => string
  /** "7,42 km" or "4.01 NM": metres in the unit of the discipline, two decimals, in the language of the page. */
  readonly length: (metres: number) => string
}

/** The names and units for a discipline in a language. Outside React for what has no component around it. */
export function disciplineWords(discipline: Discipline, ulClass: UlClass, locale: 'cz' | 'en'): DisciplineWords {
  const units = unitsOf(discipline), language = locale === 'cz' ? 'cs' : 'en'
  return {
    discipline, ulClass, units,
    pointName: (stored) => shownPointName(stored, discipline, language),
    length: (metres) => formatLength(metres, units.length, locale === 'cz' ? 'cs-CZ' : 'en-GB'),
  }
}

// A rally in English changes no name and measures in nautical miles, which is what every
// screen did before there was a choice: a component rendered without the provider (a test
// of one window) behaves as it always has.
const DisciplineContext = createContext<DisciplineWords>(disciplineWords('rally', DEFAULT_UL_CLASS, 'en'))

/**
 * Gives the discipline of the open competition to everything under it.
 *
 * WHY a context and not props: the names of points and the unit are needed in a dozen places
 * (windows over the map, lists, the answer sheet, warnings), most of them behind the memoized
 * map, whose props would all have to carry them.
 */
export function DisciplineProvider({ discipline, ulClass, children }: { discipline: Discipline; ulClass: UlClass; children: ReactNode }) {
  const { locale } = useI18n()
  const words = useMemo(() => disciplineWords(discipline, ulClass, locale), [discipline, ulClass, locale])
  return <DisciplineContext.Provider value={words}>{children}</DisciplineContext.Provider>
}

export const useDiscipline = (): DisciplineWords => useContext(DisciplineContext)
