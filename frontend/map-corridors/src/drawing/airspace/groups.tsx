import type { ReactElement } from 'react'
import FlightLandIcon from '@mui/icons-material/FlightLand'
import GppBadIcon from '@mui/icons-material/GppBad'
import ParaglidingIcon from '@mui/icons-material/Paragliding'
import RadarIcon from '@mui/icons-material/Radar'
import ScheduleIcon from '@mui/icons-material/Schedule'
import { isInside, type Airspace, type AirspaceKind, type LngLat } from '@airq/shared-route-network'

export type AirspaceGroup = 'forbidden' | 'controlled' | 'temporary' | 'airfield' | 'sport'

/** How the kinds are shown, in the order of how much they matter to a course. How they are drawn is in look.ts. */
export const GROUPS: Record<AirspaceGroup, { color: string; icon: ReactElement; kinds: readonly AirspaceKind[] }> = {
  forbidden: { color: '#c62828', icon: <GppBadIcon />, kinds: ['P', 'R', 'D'] },
  controlled: { color: '#1565c0', icon: <RadarIcon />, kinds: ['CTR', 'TMA', 'RMZ', 'TMZ'] },
  temporary: { color: '#bf5000', icon: <ScheduleIcon />, kinds: ['TRA', 'TSA'] },
  airfield: { color: '#00737c', icon: <FlightLandIcon />, kinds: ['ATZ', 'MATZ'] },
  sport: { color: '#7b1fa2', icon: <ParaglidingIcon />, kinds: ['drop', 'glide'] },
}
export const ALL_GROUPS = Object.keys(GROUPS) as AirspaceGroup[]

/** Shown at first: all but the jump and paragliding areas, which would cover the rest. */
export const FIRST_GROUPS: readonly AirspaceGroup[] = ['forbidden', 'controlled', 'temporary', 'airfield']

/** Nobody can switch these off, because prohibited areas must never be overlooked. */
export const isAlwaysShown = (group: AirspaceGroup): boolean => group === 'forbidden'

/** The group of an area. A kind nobody knows yet counts as forbidden: better a warning too many. */
export const groupOf = (area: Airspace): AirspaceGroup => ALL_GROUPS.find((group) => GROUPS[group].kinds.includes(area.kind)) ?? 'forbidden'

/** Whether nobody may fly there at all. An unknown kind counts, as above. */
export const isProhibited = (area: Airspace): boolean => groupOf(area) === 'forbidden' && area.kind !== 'R' && area.kind !== 'D'

export const limitsOf = ({ from, to }: Airspace) => `${from} – ${to}`

/** An area in words, by which two of them are told apart. */
export const textOf = (area: Airspace) => `${area.name} ${limitsOf(area)}`

/** Each area once: one can consist of two parts with the same name and limits, such as LKPN ATZ. */
export const distinct = (areas: readonly Airspace[]) => [...new Map(areas.map((area) => [textOf(area), area])).values()]

/** The areas at a place, each once and in their given order. */
export const areasAt = (at: LngLat, areas: readonly Airspace[]): Airspace[] => distinct(areas.filter(({ ring }) => isInside(at, ring)))

/** Areas with the ones that matter most first, and those that reach the ground before those above. */
export function inOrder(areas: readonly Airspace[]): Airspace[] {
  const rank = (area: Airspace) => ALL_GROUPS.indexOf(groupOf(area)) + (area.ground ? 0 : 0.5)
  return [...areas].sort((a, b) => rank(a) - rank(b))
}
