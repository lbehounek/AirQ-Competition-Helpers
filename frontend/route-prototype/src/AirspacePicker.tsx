import { useState } from 'react'
import { Button, Checkbox, ListItemIcon, ListItemText, ListSubheader, Menu, MenuItem } from '@mui/material'
import FlightIcon from '@mui/icons-material/Flight'
import { ALL_GROUPS, GROUPS, type AirspaceGroup } from './airspace.tsx'

/** The button over the map that chooses which airspace is drawn; its menu is the legend, too. */
export function AirspacePicker({ shown, day, onChange }: { shown: readonly AirspaceGroup[]; day: string; onChange: (shown: AirspaceGroup[]) => void }) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  return (
    <>
      <Button variant="contained" color="inherit" size="small" startIcon={<FlightIcon />} onClick={(event) => setAnchor(event.currentTarget)} sx={{ bgcolor: '#fff', textTransform: 'none' }}>Prostory</Button>
      <Menu anchorEl={anchor} open={Boolean(anchor)} onClose={() => setAnchor(null)}>
        {ALL_GROUPS.map((group) => (
          <MenuItem key={group} dense onClick={() => onChange(ALL_GROUPS.filter((other) => shown.includes(other) !== (other === group)))}>
            <Checkbox edge="start" size="small" checked={shown.includes(group)} tabIndex={-1} disableRipple slotProps={{ input: { 'aria-label': GROUPS[group].name } }} />
            <ListItemIcon sx={{ color: GROUPS[group].color }}>{GROUPS[group].icon}</ListItemIcon><ListItemText sx={{ '& span': { whiteSpace: 'normal' } }}>{GROUPS[group].name}</ListItemText>
          </MenuItem>
        ))}
        <ListSubheader sx={{ lineHeight: 1.4, py: 1, maxWidth: 300 }}>openAIP{day && `, ${new Date(day).toLocaleDateString('cs')}`}. Jen pro přípravu, před letem platí AIP a NOTAM.</ListSubheader>
      </Menu>
    </>
  )
}
