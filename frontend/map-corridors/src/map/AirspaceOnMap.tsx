import { useEffect, useMemo, type ComponentProps } from 'react'
import type { ReadCourseData } from '@airq/shared-route-network'
import { AirspaceButton, AirspaceLayers, FIRST_GROUPS, groupOf, inOrder, isAlwaysShown, useAirspace, useAirspaceNotice } from '../drawing/airspace'
import { readAirspaceChoice } from '../airspaceChoice/airspaceChoice'
import { useAirspaceChoice } from '../airspaceChoice/useAirspaceChoice'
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
  /** The base map is a dark picture from above, so the prohibited areas are drawn stronger. */
  isOnDark?: boolean
  /** For tests. */
  readData?: ReadCourseData
}

/**
 * The areas with their picker, the same as while drawing the course. Until somebody asks for
 * the other kinds, here or in the drawing, only the prohibited ones are on the map.
 */
export default function AirspaceOnMap({ map, beforeId, onReload, board, readData, isOnDark }: AirspaceOnMapProps) {
  const airspace = useAirspace(readData)
  const [groups, setGroups] = useAirspaceChoice({ waitsForChoice: true })
  const areas = useMemo(() => inOrder(airspace.file?.areas ?? []).filter(area => groups.includes(groupOf(area))), [airspace.file, groups])
  const notice = useAirspaceNotice(airspace, onReload)
  useEffect(() => board.put('airspace', notice), [board, notice])
  useEffect(() => () => board.put('airspace', null), [board])
  return (
    <>
      <AirspaceButton
        airspace={airspace} shown={groups} onChange={setGroups} onReload={onReload}
        button={({ onClick, ...props }) => (
          <AirspaceMapButton
            {...props} isOn={groups.some(group => !isAlwaysShown(group))}
            onClick={event => {
              // The first press asks for airspace, so the usual kinds come with the choice.
              if (!readAirspaceChoice()) setGroups(FIRST_GROUPS)
              onClick(event)
            }}
          />
        )}
      />
      <AirspaceLayers areas={areas} map={map} beforeId={beforeId} isOnDark={isOnDark} />
    </>
  )
}
