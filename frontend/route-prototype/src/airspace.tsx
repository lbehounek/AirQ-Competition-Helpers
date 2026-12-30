import { useEffect, useState, type ReactElement } from 'react'
import FlightLandIcon from '@mui/icons-material/FlightLand'
import GppBadIcon from '@mui/icons-material/GppBad'
import ParaglidingIcon from '@mui/icons-material/Paragliding'
import RadarIcon from '@mui/icons-material/Radar'
import ScheduleIcon from '@mui/icons-material/Schedule'
import type { Airspace, AirspaceFile, AirspaceKind } from '@airq/shared-route-network'

export type AirspaceGroup = 'forbidden' | 'controlled' | 'temporary' | 'airfield' | 'sport'

/** How the kinds are shown; in the order of how much they matter to a course. */
export const GROUPS: Record<AirspaceGroup, { name: string; color: string; icon: ReactElement; kinds: readonly AirspaceKind[] }> = {
  forbidden: { name: 'Zakázané, omezené, nebezpečné', color: '#c62828', icon: <GppBadIcon />, kinds: ['P', 'R', 'D'] },
  controlled: { name: 'Řízené (CTR, TMA, RMZ)', color: '#1565c0', icon: <RadarIcon />, kinds: ['CTR', 'TMA', 'RMZ', 'TMZ'] },
  temporary: { name: 'Dočasné (TRA, TSA)', color: '#ef6c00', icon: <ScheduleIcon />, kinds: ['TRA', 'TSA'] },
  airfield: { name: 'Letiště (ATZ)', color: '#00838f', icon: <FlightLandIcon />, kinds: ['ATZ', 'MATZ'] },
  sport: { name: 'Seskoky a paragliding', color: '#7b1fa2', icon: <ParaglidingIcon />, kinds: ['drop', 'glide'] },
}
export const ALL_GROUPS = Object.keys(GROUPS) as AirspaceGroup[]
/** Shown at first: all but the jump and paragliding areas, which would cover the rest. */
export const FIRST_GROUPS: readonly AirspaceGroup[] = ['forbidden', 'controlled', 'temporary', 'airfield']

export const groupOf = (area: Airspace) => ALL_GROUPS.find((group) => GROUPS[group].kinds.includes(area.kind))!
export const limitsOf = ({ from, to }: Airspace) => `${from} – ${to}`

/** The areas of the country; `failed` when they could not be read, which the user must know. */
export function useAirspace(attempt: number) {
  const [state, setState] = useState<{ file: AirspaceFile | null; failed: boolean }>({ file: null, failed: false })
  useEffect(() => {
    let current = true
    const read = async () => {
      const response = await fetch('airspace.json')
      const file = await response.json() as AirspaceFile
      if (!response.ok || file.format !== 1) throw new Error('unreadable')
      return file
    }
    read().then((file) => { if (current) setState({ file, failed: false }) }, () => { if (current) setState((before) => ({ ...before, failed: !before.file })) })
    return () => { current = false }
  }, [attempt])
  return state
}
