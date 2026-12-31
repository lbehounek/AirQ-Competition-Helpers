import { useEffect, useMemo, useState, type ComponentProps } from 'react'
import type { ReadCourseData } from '@airq/shared-route-network'
import { AirspaceButton, AirspaceLayers, FIRST_GROUPS, groupOf, inOrder, useAirspace, useAirspaceNotice, type AirspaceGroup } from '../drawing/airspace'
import type { NoticeBoard } from '../components/notices'
import { AirspaceMapButton } from './PhotoMapAirspace'

export interface AirspaceOnMapProps {
  /** The map itself, once it has loaded. */
  map: ComponentProps<typeof AirspaceLayers>['map']
  /** The lowest layer that the areas must not cover. */
  beforeId?: string
  /** Saves the work and loads the page anew, when the data of this version are gone. */
  onReload: () => void
  /** Where to say that the areas are missing, old or still on the way. */
  board: NoticeBoard
  /** For tests. */
  readData?: ReadCourseData
}

/** The areas with their picker, the same as while drawing the course. */
export default function AirspaceOnMap({ map, beforeId, onReload, board, readData }: AirspaceOnMapProps) {
  const airspace = useAirspace(readData)
  const [groups, setGroups] = useState<readonly AirspaceGroup[]>(FIRST_GROUPS)
  const areas = useMemo(() => inOrder(airspace.file?.areas ?? []).filter(area => groups.includes(groupOf(area))), [airspace.file, groups])
  const airspaceNotice = useAirspaceNotice(airspace, onReload)
  // Without any group chosen nobody expects to see areas, so nothing is missing.
  const notice = groups.length > 0 ? airspaceNotice : null
  useEffect(() => board.put('airspace', notice), [board, notice])
  useEffect(() => () => board.put('airspace', null), [board])
  return (
    <>
      <AirspaceButton
        airspace={airspace} shown={groups} onChange={setGroups} onReload={onReload}
        button={props => <AirspaceMapButton {...props} isOn={groups.length > 0} />}
      />
      <AirspaceLayers areas={areas} map={map} beforeId={beforeId} />
    </>
  )
}
