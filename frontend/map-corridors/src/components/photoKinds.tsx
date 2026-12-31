import type { ReactElement } from 'react'
import { DoNotDisturbAlt, LocationOff, RadioButtonUnchecked, Route, TurnRight } from '@mui/icons-material'
import type { PhotoFlag } from '@airq/shared-route-core'
import type { PanelGroupKey } from '../recategorize/recategorize'

interface PhotoKind {
  flag: PhotoFlag | null
  /** Key of the text on the button. */
  text: string
  /** The colour of its pins on the map (photoLayers/photoMarkerStyle.ts), dark enough for white text. */
  color: string
  icon: ReactElement
}

/** What a photo can be, in the order of the buttons. The first two icons are those of the editor's sheets. */
export const PHOTO_KINDS: readonly PhotoKind[] = [
  { flag: 'pick-track', text: 'photo.popup.pickTrack', color: '#1976d2', icon: <Route /> },
  { flag: 'pick-turning', text: 'photo.popup.pickTurning', color: '#7b1fa2', icon: <TurnRight /> },
  { flag: null, text: 'photo.popup.skip', color: '#b45309', icon: <RadioButtonUnchecked /> },
  { flag: 'reject', text: 'photo.popup.reject', color: '#d32f2f', icon: <DoNotDisturbAlt /> },
]

/** The same icon and colour in the heading of each group of the photo list. */
export const GROUP_LOOK: Record<PanelGroupKey, { color: string; icon: ReactElement }> = {
  picksTrack: PHOTO_KINDS[0],
  picksTurning: PHOTO_KINDS[1],
  neutral: PHOTO_KINDS[2],
  rejects: PHOTO_KINDS[3],
  noGps: { color: '#4a5568', icon: <LocationOff /> },
}
