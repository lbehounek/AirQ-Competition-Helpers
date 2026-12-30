import type { ReactElement } from 'react'
import AddRoadIcon from '@mui/icons-material/AddRoad'
import AgricultureIcon from '@mui/icons-material/Agriculture'
import AltRouteIcon from '@mui/icons-material/AltRoute'
import BoltIcon from '@mui/icons-material/Bolt'
import DescriptionIcon from '@mui/icons-material/Description'
import HorizontalRuleIcon from '@mui/icons-material/HorizontalRule'
import TrainIcon from '@mui/icons-material/Train'
import WaterIcon from '@mui/icons-material/Water'
import type { Along } from '@airq/shared-route-network'

/** Icon and colour of everything a leg can go along; the same in the list and on the map. */
export const LOOK: Record<Along, { icon: ReactElement; color: string }> = {
  straight: { icon: <HorizontalRuleIcon />, color: '#455a64' },
  road: { icon: <AddRoadIcon />, color: '#d84315' },
  lane: { icon: <AgricultureIcon />, color: '#795548' },
  rail: { icon: <TrainIcon />, color: '#6a1b9a' },
  water: { icon: <WaterIcon />, color: '#0277bd' },
  mix: { icon: <AltRouteIcon />, color: '#2e7d32' },
  power: { icon: <BoltIcon />, color: '#8a6d00' },
  own: { icon: <DescriptionIcon />, color: '#283593' },
}
