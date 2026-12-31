import { useId, useState, type ReactElement } from 'react'
import { Box, Checkbox, CircularProgress, FormControlLabel, FormGroup, IconButton, Popover, Stack, Typography } from '@mui/material'
import FlightIcon from '@mui/icons-material/Flight'
import CloseIcon from '@mui/icons-material/Close'
import CopyrightIcon from '@mui/icons-material/Copyright'
import EventIcon from '@mui/icons-material/Event'
import MapIcon from '@mui/icons-material/Map'
import MenuBookIcon from '@mui/icons-material/MenuBook'
import { useTexts, type TextKey } from '../texts'
import { useAirspaceNotice } from './AirspaceWarning'
import { ALL_GROUPS, GROUPS, type AirspaceGroup } from './groups'
import { Licences } from './Licences'
import { swatchOf } from './patterns'
import type { AirspaceState } from './useAirspace'

interface Props {
  airspace: AirspaceState
  shown: readonly AirspaceGroup[]
  onChange: (shown: AirspaceGroup[]) => void
  /** What to do when only loading the page anew can help, see `useAirspaceNotice`. */
  onReload?: () => void
  /** What else is good to know about the choice. */
  note?: string
  /** The button that opens it, in the look of the tools around it. */
  button: (props: { icon: ReactElement; label: string; onClick: (event: { currentTarget: HTMLElement }) => void; 'aria-haspopup': 'dialog'; 'aria-expanded': boolean }) => ReactElement
}

/** One line under the list: an icon and a small text. */
const Fact = ({ icon, text }: { icon: ReactElement; text: string }) => (
  <Stack direction="row" spacing={1} sx={{ alignItems: 'flex-start', color: 'text.secondary', '& svg': { fontSize: 18, mt: '1px' } }}>
    {icon}<Typography variant="caption" sx={{ color: 'inherit' }}>{text}</Typography>
  </Stack>
)

/** The button and the window in which the user chooses what airspace is drawn. It is the legend of the map, too. */
export function AirspaceButton({ airspace, shown, onChange, onReload, note, button }: Props) {
  const { t, day } = useTexts()
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  const title = useId()
  const { file, failure, readLicences } = airspace, notice = useAirspaceNotice(airspace, onReload)
  const toggle = (group: AirspaceGroup) => onChange(ALL_GROUPS.filter((other) => shown.includes(other) !== (other === group)))
  return (
    <>
      {button({ icon: file || failure ? <FlightIcon /> : <CircularProgress size={18} color="inherit" />, label: t('bar.airspace'), onClick: (event) => setAnchor(event.currentTarget), 'aria-haspopup': 'dialog', 'aria-expanded': Boolean(anchor) })}
      <Popover
        open={Boolean(anchor)} anchorEl={anchor} onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
        slotProps={{ paper: { role: 'dialog', 'aria-labelledby': title, sx: { width: 330, maxWidth: 'calc(100vw - 32px)', p: 1.5 } } }}
      >
        <Stack direction="row" sx={{ alignItems: 'center' }}>
          <Typography id={title} component="h2" sx={{ flex: 1, fontWeight: 600, color: 'text.primary' }}>{t('airspace.title')}</Typography>
          <IconButton size="small" aria-label={t('bar.close')} onClick={() => setAnchor(null)}><CloseIcon fontSize="small" /></IconButton>
        </Stack>
        <FormGroup sx={{ my: 0.5 }}>
          {ALL_GROUPS.map((group) => (
            <FormControlLabel
              key={group} sx={{ mr: 0, minHeight: 40, '& .MuiFormControlLabel-label': { display: 'flex', alignItems: 'center', gap: 1, minWidth: 0, fontSize: 14, color: 'text.primary' } }}
              control={<Checkbox size="small" checked={shown.includes(group)} onChange={() => toggle(group)} />}
              label={(
                <>
                  <Box aria-hidden sx={{ flexShrink: 0, width: 26, height: 18, border: 2, borderRadius: 0.5, borderColor: GROUPS[group].color, backgroundImage: swatchOf(group) }} />
                  <Box aria-hidden sx={{ display: 'flex', color: GROUPS[group].color, '& svg': { fontSize: 20 } }}>{GROUPS[group].icon}</Box>
                  {t(`airspace.${group}` satisfies TextKey)}
                </>
              )}
            />
          ))}
        </FormGroup>
        <Stack spacing={0.75}>
          {notice?.node}
          {file && <Fact icon={<EventIcon />} text={t('airspace.day', { day: day(file.data) })} />}
          {note && <Fact icon={<MapIcon />} text={note} />}
          <Fact icon={<MenuBookIcon />} text={t('airspace.onlyPlanning')} />
          <Fact icon={<CopyrightIcon />} text={t('airspace.source')} />
          <Licences read={readLicences} />
        </Stack>
      </Popover>
    </>
  )
}
