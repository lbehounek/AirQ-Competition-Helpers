import { createContext, useContext } from 'react'
import { DEFAULT_UL_CLASS, type Discipline, type UlClass } from '@airq/shared-discipline'

/** What decides about units, names of points and checks: the discipline, and the class of an ultralight competition. */
export interface CompetitionKind { readonly discipline: Discipline; readonly ulClass: UlClass }

/**
 * The kind of the open competition, for the drawing and the map sheet. The texts of both are
 * asked for in tens of places, as the language is, so it comes the same way and not through
 * the props of every panel. `DrawingScreen` fills it in. Without that it is a competition by
 * the FAI rules, which both only knew before.
 */
export const CompetitionKindContext = createContext<CompetitionKind>({ discipline: 'rally', ulClass: DEFAULT_UL_CLASS })

export const useCompetitionKind = (): CompetitionKind => useContext(CompetitionKindContext)
