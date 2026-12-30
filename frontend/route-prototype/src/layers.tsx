import type { ReactElement } from 'react'
import AltRouteIcon from '@mui/icons-material/AltRoute'
import AddRoadIcon from '@mui/icons-material/AddRoad'
import AgricultureIcon from '@mui/icons-material/Agriculture'
import BoltIcon from '@mui/icons-material/Bolt'
import HorizontalRuleIcon from '@mui/icons-material/HorizontalRule'
import TrainIcon from '@mui/icons-material/Train'
import WaterIcon from '@mui/icons-material/Water'
import type { LegOption } from '@airq/shared-route-network'

export type Along = LegOption['along']

/** Name, icon and colour of everything a leg can follow; the same in the list and on the map. */
export const LOOK: Record<Along, { name: string; icon: ReactElement; color: string }> = {
  straight: { name: 'Rovně', icon: <HorizontalRuleIcon />, color: '#455a64' },
  road: { name: 'Silnice', icon: <AddRoadIcon />, color: '#d84315' },
  track: { name: 'Polní cesta', icon: <AgricultureIcon />, color: '#8d6e63' },
  rail: { name: 'Železnice', icon: <TrainIcon />, color: '#6a1b9a' },
  water: { name: 'Řeka', icon: <WaterIcon />, color: '#0277bd' },
  mix: { name: 'Kombinace', icon: <AltRouteIcon />, color: '#2e7d32' },
  power: { name: 'Vysoké napětí', icon: <BoltIcon />, color: '#ad8b00' },
}

/** SP, TP1 … FP by the order of the points. */
export const pointName = (index: number, count: number) => (index === 0 ? 'SP' : index === count - 1 ? 'FP' : `TP${index}`)
