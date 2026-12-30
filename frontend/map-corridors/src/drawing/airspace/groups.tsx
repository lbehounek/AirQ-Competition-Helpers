import type { ReactElement } from 'react'
import FlightLandIcon from '@mui/icons-material/FlightLand'
import GppBadIcon from '@mui/icons-material/GppBad'
import ParaglidingIcon from '@mui/icons-material/Paragliding'
import RadarIcon from '@mui/icons-material/Radar'
import ScheduleIcon from '@mui/icons-material/Schedule'
import type { Airspace, AirspaceKind } from '@airq/shared-route-network'

export type AirspaceGroup = 'forbidden' | 'controlled' | 'temporary' | 'airfield' | 'sport'

/** How the kinds are shown, in the order of how much they matter to a course. The patterns are in patterns.ts. */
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

/** The group of an area. A kind nobody knows yet counts as forbidden: better a warning too many. */
export const groupOf = (area: Airspace): AirspaceGroup => ALL_GROUPS.find((group) => GROUPS[group].kinds.includes(area.kind)) ?? 'forbidden'

export const limitsOf = ({ from, to }: Airspace) => `${from} – ${to}`

/** Areas with the ones that matter most first, and those that reach the ground before those above. */
export function inOrder(areas: readonly Airspace[]): Airspace[] {
  const rank = (area: Airspace) => ALL_GROUPS.indexOf(groupOf(area)) + (area.ground ? 0 : 0.5)
  return [...areas].sort((a, b) => rank(a) - rank(b))
}
