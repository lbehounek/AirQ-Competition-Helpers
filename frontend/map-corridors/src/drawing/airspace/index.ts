// The airspace of a map: reading it, its picker, its layers and its warning. The photo map
// takes it from here, too, and no other part of the drawing comes with it.
export { AirspaceButton } from './AirspaceButton'
export { AirspaceLayers } from './AirspaceLayers'
export { useAirspaceNotice } from './AirspaceWarning'
export { FIRST_GROUPS, GROUPS, groupOf, inOrder, limitsOf, type AirspaceGroup } from './groups'
export { isOldAirspace, useAirspace, type AirspaceState } from './useAirspace'
