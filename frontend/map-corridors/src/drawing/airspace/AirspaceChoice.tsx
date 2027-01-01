import { useId, type ReactElement } from 'react'
import { Box, Checkbox, FormControlLabel, FormGroup, IconButton, Stack, Typography } from '@mui/material'
import CloseIcon from '@mui/icons-material/Close'
import CopyrightIcon from '@mui/icons-material/Copyright'
import EventIcon from '@mui/icons-material/Event'
import FlightIcon from '@mui/icons-material/Flight'
import LockIcon from '@mui/icons-material/Lock'
import MapIcon from '@mui/icons-material/Map'
import MenuBookIcon from '@mui/icons-material/MenuBook'
import PublicOffIcon from '@mui/icons-material/PublicOff'
import { FINGER_BUTTONS, FINGER_PX, TOUCH } from '../layout'
import { useTexts, type TextKey } from '../texts'
import { useAirspaceNotice } from './AirspaceWarning'
import { ALL_GROUPS, GROUPS, isAlwaysShown, type AirspaceGroup } from './groups'
import { Licences } from './Licences'
import { swatchOf } from './patterns'
import type { AirspaceState } from './useAirspace'

export interface AirspaceChoiceProps {
  airspace: AirspaceState
  shown: readonly AirspaceGroup[]
  onChange: (shown: AirspaceGroup[]) => void
  /** What to do when only loading the page anew can help, see `useAirspaceNotice`. */
  onReload?: () => void
  /** What else is good to know about the choice. */
  note?: string
}

/** One line under the list: an icon and a small text. */
const Fact = ({ icon, text }: { icon: ReactElement; text: string }) => (
  <Stack direction="row" spacing={1} sx={{ alignItems: 'flex-start', color: 'text.secondary', '& svg': { fontSize: 18, mt: '1px' } }}>
    {icon}<Typography variant="caption" sx={{ color: 'inherit' }}>{text}</Typography>
  </Stack>
)

/**
 * The choice of what airspace is drawn, which is the legend of the map, too. A dialog that
 * stops nothing: it lies in a window over the photo map and in the panel beside the map
 * that is being drawn on. The prohibited areas have a tick that cannot be taken away; it can
 * still be reached by keys, so that a screen reader says why.
 */
export function AirspaceChoice({ airspace, shown, onChange, onReload, note, onClose }: AirspaceChoiceProps & { onClose: () => void }) {
  const { t, day } = useTexts()
  const title = useId(), why = useId()
  const { file, readLicences } = airspace, notice = useAirspaceNotice(airspace, onReload)
  const toggle = (group: AirspaceGroup) => { if (!isAlwaysShown(group)) onChange(ALL_GROUPS.filter((other) => shown.includes(other) !== (other === group))) }
  return (
    <Box role="dialog" aria-labelledby={title} sx={{ p: 1.5, ...FINGER_BUTTONS }}>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', color: 'text.primary' }}>
        <FlightIcon />
        <Typography id={title} component="h2" sx={{ flex: 1, fontWeight: 600, color: 'inherit' }}>{t('airspace.title')}</Typography>
        <IconButton autoFocus size="small" aria-label={t('bar.close')} title={t('bar.close')} onClick={onClose}><CloseIcon fontSize="small" /></IconButton>
      </Stack>
      <FormGroup sx={{ my: 0.5 }}>
        {ALL_GROUPS.map((group) => (
          <Box key={group}>
            <FormControlLabel
              sx={{ mr: 0, minHeight: 40, [TOUCH]: { minHeight: FINGER_PX }, '& .MuiFormControlLabel-label': { display: 'flex', alignItems: 'center', gap: 1, minWidth: 0, fontSize: 14, color: 'text.primary' } }}
              control={isAlwaysShown(group)
                ? <Checkbox size="small" checked color="default" onChange={() => toggle(group)} slotProps={{ input: { 'aria-disabled': true, 'aria-describedby': why } }} />
                : <Checkbox size="small" checked={shown.includes(group)} onChange={() => toggle(group)} />}
              label={(
                <>
                  <Box aria-hidden sx={{ flexShrink: 0, width: 26, height: 18, border: 2, borderRadius: 0.5, borderColor: GROUPS[group].color, backgroundImage: swatchOf(group) }} />
                  <Box aria-hidden sx={{ display: 'flex', color: GROUPS[group].color, '& svg': { fontSize: 20 } }}>{GROUPS[group].icon}</Box>
                  {t(`airspace.${group}` satisfies TextKey)}
                </>
              )}
            />
            {isAlwaysShown(group) && (
              <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center', pl: '30px', mb: 0.5, color: 'text.secondary', '& svg': { fontSize: 16 } }}>
                <LockIcon /><Typography id={why} variant="caption" sx={{ color: 'inherit' }}>{t('airspace.always')}</Typography>
              </Stack>
            )}
          </Box>
        ))}
      </FormGroup>
      <Stack spacing={0.75}>
        {notice?.node}
        {file && <Fact icon={<EventIcon />} text={t('airspace.day', { day: day(file.data) })} />}
        {/* Always, also without the data: an empty map abroad must not look like a free sky. */}
        <Fact icon={<PublicOffIcon />} text={t('airspace.covers')} />
        {note && <Fact icon={<MapIcon />} text={note} />}
        <Fact icon={<MenuBookIcon />} text={t('airspace.onlyPlanning')} />
        <Fact icon={<CopyrightIcon />} text={t('airspace.source')} />
        <Licences read={readLicences} />
      </Stack>
    </Box>
  )
}
