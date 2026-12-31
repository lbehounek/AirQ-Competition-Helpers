import { Box } from '@mui/material'
import AddIcon from '@mui/icons-material/Add'
import type { LngLat } from '@airq/shared-route-network'
import { MarkerDragHandle } from '../map/MarkerDragHandle'
import type { useEdgePanDrag } from '../map/useEdgePanDrag'
import { Marker } from '../mapEngine'
import { FINGER_PX, TOUCH } from './layout'

type Drag = ReturnType<typeof useEdgePanDrag>

interface Props extends Drag {
  /** The drag controller knows each plus under a name of its own; no point of a course has it. */
  id: 'insert' | 'insert-here'
  at: LngLat
  title: string
  onClick: () => void
  /** It was dragged to a place. */
  onInsert: (at: LngLat) => void
}

/** The yellow plus on a leg: dragged away it becomes a new point. It is gone while something else is dragged. */
export function InsertPlus({ id, at, title, activeDrag, controller, onClick, onInsert }: Props) {
  if (activeDrag && activeDrag.id !== id) return null
  const [lng, lat] = activeDrag ? [activeDrag.lng, activeDrag.lat] : at
  return (
    <Marker longitude={lng} latitude={lat} style={{ zIndex: 1 }}>
      <MarkerDragHandle controller={controller} id={id} lng={at[0]} lat={at[1]} onClick={onClick} onCommit={(x, y) => onInsert([x, y])}>
        <Box
          aria-hidden title={title} data-plus={id}
          sx={{ display: 'grid', placeItems: 'center', width: 26, height: 26, borderRadius: '50%', bgcolor: '#ffd54f', color: '#1A202C', border: '2px solid #fff', boxShadow: 2, cursor: 'copy', touchAction: 'none', [TOUCH]: { width: FINGER_PX, height: FINGER_PX } }}
        >
          <AddIcon fontSize="small" />
        </Box>
      </MarkerDragHandle>
    </Marker>
  )
}
