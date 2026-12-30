import { useMemo, useState, type ComponentProps } from 'react'
import { Box } from '@mui/material'
import type { ReadCourseData } from '@airq/shared-route-network'
import { AirspaceButton, AirspaceLayers, AirspaceWarning, FIRST_GROUPS, groupOf, inOrder, useAirspace, type AirspaceGroup } from '../drawing/airspace'
import { AirspaceMapButton } from './PhotoMapAirspace'

export interface AirspaceOnMapProps {
  /** The map itself, once it has loaded. */
  map: ComponentProps<typeof AirspaceLayers>['map']
  /** The lowest layer that the areas must not cover. */
  beforeId?: string
  /** Saves the work and loads the page anew, when the data of this version are gone. */
  onReload: () => void
  /** For tests. */
  readData?: ReadCourseData
}

/** The areas with their picker, the same as while drawing the course. */
export default function AirspaceOnMap({ map, beforeId, onReload, readData }: AirspaceOnMapProps) {
  const airspace = useAirspace(readData)
  const [groups, setGroups] = useState<readonly AirspaceGroup[]>(FIRST_GROUPS)
  const areas = useMemo(() => inOrder(airspace.file?.areas ?? []).filter(area => groups.includes(groupOf(area))), [airspace.file, groups])
  return (
    <>
      <AirspaceButton
        airspace={airspace} shown={groups} onChange={setGroups} onReload={onReload}
        button={props => <AirspaceMapButton {...props} isOn={groups.length > 0} />}
      />
      <AirspaceLayers areas={areas} map={map} beforeId={beforeId} />
      {/* Without any group chosen nobody expects to see areas, so nothing is missing. */}
      {groups.length > 0 && <Box sx={{ mt: 0.75, width: 'min(420px, calc(100vw - 24px))' }}><AirspaceWarning airspace={airspace} onReload={onReload} /></Box>}
    </>
  )
}
