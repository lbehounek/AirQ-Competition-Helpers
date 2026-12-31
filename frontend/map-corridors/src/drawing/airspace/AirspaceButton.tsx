import { useState, type ReactElement } from 'react'
import { CircularProgress, Popover } from '@mui/material'
import FlightIcon from '@mui/icons-material/Flight'
import { useTexts } from '../texts'
import { AirspaceChoice, type AirspaceChoiceProps } from './AirspaceChoice'
import type { AirspaceState } from './useAirspace'

/** What a button that opens the choice gets, whatever it looks like. */
export interface AirspaceOpenerProps {
  icon: ReactElement
  label: string
  onClick: (event: { currentTarget: HTMLElement }) => void
  'aria-haspopup': 'dialog'
  'aria-expanded': boolean
}

/** The same icon wherever the areas are chosen; while they are being loaded, it is the wait. */
export const AirspaceIcon = ({ airspace: { file, failure } }: { airspace: AirspaceState }) => (file || failure ? <FlightIcon /> : <CircularProgress size={18} color="inherit" />)

/** The button of the photo map and the window in which the user chooses what airspace is drawn. */
export function AirspaceButton({ button, ...choice }: AirspaceChoiceProps & {
  /** The button that opens it, in the look of the tools around it. */
  button: (props: AirspaceOpenerProps) => ReactElement
}) {
  const { t } = useTexts()
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  const close = () => setAnchor(null)
  return (
    <>
      {button({ icon: <AirspaceIcon airspace={choice.airspace} />, label: t('bar.airspace'), onClick: (event) => setAnchor(event.currentTarget), 'aria-haspopup': 'dialog', 'aria-expanded': Boolean(anchor) })}
      <Popover
        open={Boolean(anchor)} anchorEl={anchor} onClose={close}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
        slotProps={{ paper: { sx: { width: 330, maxWidth: 'calc(100vw - 32px)' } } }}
      >
        <AirspaceChoice {...choice} onClose={close} />
      </Popover>
    </>
  )
}
