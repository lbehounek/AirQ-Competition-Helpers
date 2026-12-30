import { useState } from 'react'
import { Alert, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, Divider, InputAdornment, Link, ListItemIcon, ListItemText, Menu, MenuItem, Stack, TextField, Typography } from '@mui/material'
import CheckIcon from '@mui/icons-material/Check'
import CloseIcon from '@mui/icons-material/Close'
import ForestIcon from '@mui/icons-material/Forest'
import KeyIcon from '@mui/icons-material/Key'
import LayersIcon from '@mui/icons-material/Layers'
import MapIcon from '@mui/icons-material/Map'
import PublicIcon from '@mui/icons-material/Public'
import SatelliteAltIcon from '@mui/icons-material/SatelliteAlt'
import { BASE_MAPS, keyWorks, type BaseMap } from './baseMaps.ts'

const ICONS = { basic: <MapIcon />, outdoor: <ForestIcon />, aerial: <SatelliteAltIcon />, esri: <PublicIcon /> }

interface Props { map: BaseMap; mapKey: string; onMap: (map: BaseMap) => void; onKey: (key: string) => void }

/** The button over the map that changes what is under the course, and asks for a key once. */
export function BaseMapPicker({ map, mapKey, onMap, onKey }: Props) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  /** The map to show once there is a key; null while the dialog is closed. */
  const [wanted, setWanted] = useState<BaseMap | null>(null)
  const [draft, setDraft] = useState('')
  const [state, setState] = useState<'idle' | 'checking' | 'wrong' | 'offline'>('idle')

  const askKey = (next: BaseMap) => { setAnchor(null); setDraft(mapKey); setState('idle'); setWanted(next) }
  const pick = (next: BaseMap) => {
    if (BASE_MAPS[next].needsKey && !mapKey) { askKey(next); return }
    setAnchor(null)
    onMap(next)
  }
  const save = async () => {
    setState('checking')
    try {
      if (!await keyWorks(draft.trim())) { setState('wrong'); return }
      onKey(draft.trim())
      if (wanted) onMap(wanted)
      setWanted(null)
    } catch { setState('offline') }
  }

  return (
    <>
      <Button variant="contained" color="inherit" size="small" startIcon={<LayersIcon />} onClick={(event) => { if (BASE_MAPS[map].needsKey && !mapKey) askKey(map); else setAnchor(event.currentTarget) }} sx={{ bgcolor: '#fff', textTransform: 'none' }}>
        {BASE_MAPS[map].needsKey && !mapKey ? 'Mapy.cz: zadat klíč' : BASE_MAPS[map].name}
      </Button>
      <Menu anchorEl={anchor} open={Boolean(anchor)} onClose={() => setAnchor(null)}>
        {(Object.keys(BASE_MAPS) as BaseMap[]).map((id) => (
          <MenuItem key={id} selected={id === map} onClick={() => pick(id)}><ListItemIcon>{ICONS[id]}</ListItemIcon><ListItemText>{BASE_MAPS[id].name}</ListItemText></MenuItem>
        ))}
        <Divider />
        <MenuItem onClick={() => askKey(BASE_MAPS[map].needsKey ? map : 'basic')}><ListItemIcon><KeyIcon /></ListItemIcon><ListItemText>{mapKey ? 'Změnit klíč' : 'Zadat klíč'}</ListItemText></MenuItem>
      </Menu>
      <Dialog open={wanted !== null} onClose={() => setWanted(null)} fullWidth maxWidth="xs">
        <DialogTitle>Klíč k Mapy.cz</DialogTitle>
        <DialogContent>
          <Stack spacing={2} component="form" id="mapy-key" onSubmit={(event) => { event.preventDefault(); void save() }}>
            <Typography variant="body2">
              Klíč je zdarma na <Link href="https://developer.mapy.com" target="_blank" rel="noopener noreferrer">developer.mapy.com</Link>. Uloží se jen v tomto prohlížeči.
            </Typography>
            <TextField autoFocus fullWidth size="small" label="Klíč" type="password" autoComplete="off" value={draft} error={state === 'wrong'}
              onChange={(event) => { setDraft(event.target.value); setState('idle') }}
              slotProps={{ input: { startAdornment: <InputAdornment position="start"><KeyIcon fontSize="small" /></InputAdornment> } }} />
            {state === 'wrong' && <Alert severity="error">Mapy.cz tento klíč odmítly.</Alert>}
            {state === 'offline' && <Alert severity="warning">Klíč se nepodařilo ověřit. Zkuste to znovu.</Alert>}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button startIcon={<CloseIcon />} onClick={() => setWanted(null)}>Zrušit</Button>
          <Button variant="contained" type="submit" form="mapy-key" disabled={!draft.trim() || state === 'checking'}
            startIcon={state === 'checking' ? <CircularProgress size={16} color="inherit" /> : <CheckIcon />}>
            {state === 'checking' ? 'Ověřuji…' : 'Použít'}
          </Button>
        </DialogActions>
      </Dialog>
    </>
  )
}
