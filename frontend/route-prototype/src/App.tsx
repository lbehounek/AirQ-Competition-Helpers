import { useMemo, useRef, useState, type ChangeEvent } from 'react'
import {
  Alert, Box, Button, Chip, CircularProgress, IconButton, Paper, Stack, Tooltip, Typography,
} from '@mui/material'
import AutoAwesomeIcon from '@mui/icons-material/AutoAwesome'
import DeleteIcon from '@mui/icons-material/Delete'
import DownloadIcon from '@mui/icons-material/Download'
import ExploreIcon from '@mui/icons-material/Explore'
import FolderOpenIcon from '@mui/icons-material/FolderOpen'
import NoteAddIcon from '@mui/icons-material/NoteAdd'
import RefreshIcon from '@mui/icons-material/Refresh'
import RouteIcon from '@mui/icons-material/Route'
import TouchAppIcon from '@mui/icons-material/TouchApp'
import type { LegOption, LngLat } from '@airq/shared-route-network'
import { readPoints, writeKml } from './courseFile.ts'
import { LOOK, pointName, type Along } from './layers.tsx'
import { MapView } from './MapView.tsx'
import { SAMPLE } from './sample.ts'
import { suggest } from './suggest.ts'
import { useLegs } from './useLegs.ts'

/** A turning point and what the leg that starts in it follows. */
interface Stop { at: LngLat; along: Along }

const km = (metres: number) => `${(metres / 1000).toLocaleString('cs', { maximumFractionDigits: 1 })} km`
const nm = (metres: number) => `${(metres / 1852).toLocaleString('cs', { maximumFractionDigits: 1 })} NM`

export function App() {
  const [stops, setStops] = useState<Stop[]>([])
  const [active, setActive] = useState(0)
  const [fit, setFit] = useState(0)
  const [attempt, setAttempt] = useState(0)
  const [problem, setProblem] = useState('')
  const input = useRef<HTMLInputElement>(null)

  // Only a moved point makes new legs, not another choice of what to follow.
  const place = JSON.stringify(stops.map((stop) => stop.at))
  const points = useMemo(() => JSON.parse(place) as LngLat[], [place])
  const { legs, busy, failed, bytes, ms, data } = useLegs(points, attempt)
  /** What the user chose, or straight when a moved point took that way away. */
  const chosen = legs.map((options, i) => options && (options.find((option) => option.along === stops[i].along) ?? options[0]))
  const ready = chosen.length > 0 && chosen.every((option) => option !== null)
  const total = chosen.reduce((sum, option) => sum + (option?.lengthM ?? 0), 0)

  const open = (list: readonly LngLat[]) => {
    setProblem('')
    setStops(list.map((at) => ({ at, along: 'road' })))
    setActive(0)
    setFit((count) => count + 1)
  }
  const choose = (index: number, along: Along) => {
    setActive(index)
    setStops((before) => before.map((stop, i) => (i === index ? { ...stop, along } : stop)))
  }
  const openFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    try {
      const found = readPoints(await file.text())
      if (found.length < 2) setProblem('V souboru nejsou body SP, TP 1 … FP.')
      else open(found)
    } catch { setProblem('Soubor se nepodařilo přečíst. Otevřete KML nebo GPX.') }
  }
  const save = () => {
    const url = URL.createObjectURL(new Blob([writeKml(points, chosen as LegOption[], (i) => pointName(i, points.length))], { type: 'application/vnd.google-earth.kml+xml' }))
    Object.assign(document.createElement('a'), { href: url, download: 'trat.kml' }).click()
    setTimeout(() => URL.revokeObjectURL(url), 10_000)
  }

  return (
    <Box sx={{ height: '100dvh', display: 'flex', flexDirection: { xs: 'column', md: 'row' } }}>
      <Box sx={{ position: 'relative', flex: 1, minHeight: { xs: '45%', md: 0 } }}>
        <MapView
          points={points} chosen={chosen} offered={legs[active] ?? []} fit={fit}
          onAdd={(at) => setStops((before) => [...before, { at, along: 'road' }])}
          onMove={(index, at) => setStops((before) => before.map((stop, i) => (i === index ? { ...stop, at } : stop)))}
          onPickLeg={setActive}
        />
      </Box>
      <Paper square elevation={4} sx={{ width: { xs: '100%', md: 400 }, height: { xs: '55%', md: 'auto' }, display: 'flex', flexDirection: 'column', zIndex: 1 }}>
        <Box sx={{ p: 2, pb: 1 }}>
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
            <RouteIcon color="primary" />
            <Typography variant="h6" component="h1" sx={{ flex: 1 }}>Překreslení trati</Typography>
            <Chip size="small" label="Prototyp" />
          </Stack>
          <Stack direction="row" spacing={1} useFlexGap sx={{ mt: 1.5, flexWrap: 'wrap' }}>
            <Button size="small" variant="outlined" startIcon={<FolderOpenIcon />} onClick={() => input.current?.click()}>Otevřít KML</Button>
            <Button size="small" variant="outlined" startIcon={<ExploreIcon />} onClick={() => open(SAMPLE)}>Ukázka</Button>
            <Button size="small" variant="outlined" startIcon={<NoteAddIcon />} disabled={!stops.length} onClick={() => { setStops([]); setProblem('') }}>Nová trať</Button>
          </Stack>
          <input ref={input} type="file" accept=".kml,.gpx" hidden onChange={(event) => void openFile(event)} />
        </Box>
        {problem && <Alert severity="warning" onClose={() => setProblem('')} sx={{ mx: 2 }}>{problem}</Alert>}
        {failed && (
          <Alert severity="error" sx={{ mx: 2 }} action={<Button color="inherit" size="small" startIcon={<RefreshIcon />} onClick={() => setAttempt((count) => count + 1)}>Znovu</Button>}>
            Mapová data se nenačetla.
          </Alert>
        )}
        <Box sx={{ flex: 1, overflowY: 'auto', px: 2, pb: 1 }}>
          {stops.length < 2 && (
            <Stack sx={{ alignItems: 'center', py: 4, color: 'text.secondary', textAlign: 'center' }} spacing={1}>
              <TouchAppIcon sx={{ fontSize: 44 }} />
              <Typography>{stops.length ? 'Klikněte na mapu na další bod.' : 'Klikněte do mapy na SP, otočné body a FP.'}</Typography>
            </Stack>
          )}
          {stops.length === 1 && <PointRow name="SP" onDelete={() => setStops([])} />}
          {legs.map((options, i) => (
            <Box key={i} sx={{ py: 1, borderBottom: 1, borderColor: 'divider' }}>
              <PointRow
                name={`${pointName(i, stops.length)} → ${pointName(i + 1, stops.length)}`} active={i === active}
                length={chosen[i] ? `${km(chosen[i].lengthM)} · ${nm(chosen[i].lengthM)}` : undefined} onSelect={() => setActive(i)}
                onDelete={() => setStops((before) => before.filter((_, index) => index !== i + 1))} deletes={pointName(i + 1, stops.length)}
              />
              <Stack direction="row" useFlexGap spacing={0.75} sx={{ flexWrap: 'wrap', mt: 0.5 }}>
                {options ? options.map((option) => {
                  const look = LOOK[option.along], on = chosen[i] === option
                  return (
                    <Tooltip key={option.along} title={`${km(option.lengthM)}${option.gapM > 200 ? `, z toho ${km(option.gapM)} k linii a od ní rovně` : ''}`}>
                      <Chip
                        icon={look.icon} label={option.along === 'straight' ? look.name : `${look.name} +${Math.round((option.detour - 1) * 100)} %`}
                        aria-pressed={on} onClick={() => choose(i, option.along)} variant={on ? 'filled' : 'outlined'}
                        sx={{ borderColor: look.color, color: on ? '#fff' : look.color, bgcolor: on ? look.color : undefined, '& .MuiChip-icon': { color: 'inherit' }, '&&:hover, &&:focus-visible': { bgcolor: on ? look.color : `${look.color}22` } }}
                      />
                    </Tooltip>
                  )
                }) : <Chip icon={<CircularProgress size={16} />} label="Hledám cesty…" variant="outlined" />}
              </Stack>
            </Box>
          ))}
        </Box>
        <Box sx={{ p: 2, borderTop: 1, borderColor: 'divider' }}>
          {ready && <Typography sx={{ fontWeight: 700, mb: 1 }}>Celkem {km(total)} · {nm(total)}</Typography>}
          <Stack direction="row" spacing={1}>
            <Button fullWidth variant="contained" startIcon={<AutoAwesomeIcon />} disabled={!ready}
              onClick={() => { const next = suggest(legs as LegOption[][]); setStops((before) => before.map((stop, i) => ({ ...stop, along: next[i] ?? stop.along }))) }}>
              Navrhnout scénickou
            </Button>
            <Button variant="outlined" startIcon={<DownloadIcon />} disabled={!ready} onClick={save}>KML</Button>
          </Stack>
          <Stack direction="row" spacing={1} sx={{ mt: 1, minHeight: 20, alignItems: 'center', color: 'text.secondary' }}>
            {busy && points.length > 1 ? <><CircularProgress size={14} /><Typography variant="caption">Načítám mapová data…</Typography></>
              : bytes > 0 && <Typography variant="caption">Staženo {(bytes / 1e6).toLocaleString('cs', { maximumFractionDigits: 2 })} MB, výpočet {Math.round(ms)} ms, mapa z {data && new Date(data).toLocaleDateString('cs')}</Typography>}
          </Stack>
        </Box>
      </Paper>
    </Box>
  )
}

/** The name of a leg with its length and the button that removes the point it ends in. */
function PointRow({ name, length, active, deletes, onSelect, onDelete }: { name: string; length?: string; active?: boolean; deletes?: string; onSelect?: () => void; onDelete: () => void }) {
  return (
    <Stack direction="row" sx={{ alignItems: 'center' }}>
      <Button size="small" startIcon={<RouteIcon />} onClick={onSelect} sx={{ fontWeight: 700, color: active ? 'primary.main' : 'text.primary' }}>{name}</Button>
      <Typography variant="body2" sx={{ flex: 1, textAlign: 'right', color: 'text.secondary' }}>{length}</Typography>
      <Tooltip title={`Odebrat ${deletes ?? name}`}><IconButton size="small" aria-label={`Odebrat ${deletes ?? name}`} onClick={onDelete}><DeleteIcon fontSize="small" /></IconButton></Tooltip>
    </Stack>
  )
}
