import { useEffect, useMemo, useRef, type ComponentProps, type ReactNode } from 'react'
import { Box } from '@mui/material'
import type { ReadCourseData } from '@airq/shared-route-network'
import { AirspaceButton, AirspaceLayers, groupOf, inOrder, useAirspace, useAirspaceNotice } from '../drawing/airspace'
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
  /** The user has just asked for airspace, so the choice of its kinds opens. */
  opensPanel?: boolean
  /** For tests. */
  readData?: ReadCourseData
}

/** The areas with their picker, the same as while drawing the course. */
export default function AirspaceOnMap({ map, beforeId, onReload, board, opensPanel = false, readData }: AirspaceOnMapProps) {
  const airspace = useAirspace(readData)
  const [groups, setGroups] = useAirspaceChoice()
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
        button={props => (
          <OpenAtOnce isWanted={opensPanel} open={props.onClick}><AirspaceMapButton {...props} isOn={groups.length > 0} /></OpenAtOnce>
        )}
      />
      <AirspaceLayers areas={areas} map={map} beforeId={beforeId} />
    </>
  )
}

/** Opens the panel of the button inside without another press: this button took the place of the one that was pressed. */
function OpenAtOnce({ isWanted, open, children }: { isWanted: boolean; open: (event: { currentTarget: HTMLElement }) => void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  // Only once, when the button appears; later the user opens it.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (isWanted && box.current) open({ currentTarget: box.current }) }, [])
  return <Box ref={box}>{children}</Box>
}
