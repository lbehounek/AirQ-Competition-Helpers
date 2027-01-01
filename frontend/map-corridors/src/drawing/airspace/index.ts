// The airspace of a map: reading it, its picker, its layers and its warning. The photo map
// takes it from here, too, and no other part of the drawing comes with it.
export { AirspaceButton, AirspaceIcon } from './AirspaceButton'
export { AirspaceCard } from './AirspaceCard'
export { AirspaceChoice } from './AirspaceChoice'
export { AirspaceLayers } from './AirspaceLayers'
export { useAirspaceNotice } from './AirspaceWarning'
export { areasAt, FIRST_GROUPS, GROUPS, groupOf, inOrder, isAlwaysShown, limitsOf, type AirspaceGroup } from './groups'
export { isOldAirspace, useAirspace, type AirspaceState } from './useAirspace'
