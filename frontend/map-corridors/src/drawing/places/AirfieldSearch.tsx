import { useRef, useState, type ReactElement } from 'react'
import { Autocomplete, Box, Button, CircularProgress, IconButton, InputAdornment, Paper, Stack, TextField, Typography } from '@mui/material'
import CloseIcon from '@mui/icons-material/Close'
import FlightTakeoffIcon from '@mui/icons-material/FlightTakeoff'
import GrassIcon from '@mui/icons-material/Grass'
import LocalAirportIcon from '@mui/icons-material/LocalAirport'
import MilitaryTechIcon from '@mui/icons-material/MilitaryTech'
import ParaglidingIcon from '@mui/icons-material/Paragliding'
import RefreshIcon from '@mui/icons-material/Refresh'
import SearchIcon from '@mui/icons-material/Search'
import { findAirfields, type Airfield, type AirfieldKind, type ReadCourseData } from '@airq/shared-route-network'
import { OVER_MAP } from '../../map/points/overMap'
import { FINGER_PX, SMALL_MAP, TOUCH } from '../layout'
import { useTexts } from '../texts'
import { useAirfields } from '../useAirfields'
import { airfieldLabel } from './airfieldLabel'

const KIND_ICON: Record<AirfieldKind, ReactElement> = {
  airport: <LocalAirportIcon />, airfield: <FlightTakeoffIcon />, military: <MilitaryTechIcon />, ultralight: <ParaglidingIcon />, strip: <GrassIcon />,
}

interface Props {
  readData: ReadCourseData
  /** Show an airfield on the map; null when it is to go away again. */
  onFound: (airfield: Airfield | null) => void
}

/**
 * "Najít letiště" on the map. A button until it is used, so that the list of airfields is
 * read only by those who look for one, and a phone keeps its map.
 */
export function AirfieldSearch({ readData, onFound }: Props) {
  const { t } = useTexts()
  const [isOpen, setOpen] = useState(false)
  const opener = useRef<HTMLButtonElement>(null), wasOpen = useRef(false)
  if (isOpen) return <AirfieldField readData={readData} onFound={onFound} onClose={() => { onFound(null); wasOpen.current = true; setOpen(false) }} />
  return (
    <Button
      ref={(made) => {
        opener.current = made
        // Back from the field: its button has the focus again, not the top of the page.
        if (made && wasOpen.current) { wasOpen.current = false; made.focus() }
      }}
      {...{ [OVER_MAP]: '' }} variant="contained" color="inherit" size="small" startIcon={<SearchIcon />} aria-label={t('find.button')} title={t('find.button')} onClick={() => setOpen(true)}
      sx={{
        position: 'absolute', top: 8, left: 50, zIndex: 1, bgcolor: '#fff', color: 'text.primary', boxShadow: 2, minHeight: 34, whiteSpace: 'nowrap', '&:hover': { bgcolor: 'grey.100' },
        [TOUCH]: { left: FINGER_PX + 16, minHeight: FINGER_PX },
        // Only its icon, under the choice of the map.
        [SMALL_MAP]: { top: 60, left: 'auto', right: 8, minWidth: 36, width: 36, px: 0, fontSize: 0, '& .MuiButton-startIcon': { m: 0, '& svg': { fontSize: 20 } }, [TOUCH]: { left: 'auto', width: FINGER_PX, minWidth: FINGER_PX } },
      }}
    >
      {t('find.button')}
    </Button>
  )
}

/** The field with what it finds. Every state of the list of airfields is said in its place. */
function AirfieldField({ readData, onFound, onClose }: Props & { onClose: () => void }) {
  const { t } = useTexts()
  const { file, failure, retry } = useAirfields(readData)
  const [typed, setTyped] = useState('')
  // The text of a chosen one has its code in brackets, and searching for that would find nothing.
  const [chosen, setChosen] = useState<Airfield | null>(null)
  const found = !file ? [] : chosen && typed === airfieldLabel(chosen) ? [chosen] : findAirfields(file.airfields, typed)
  // The map data of an older release have no airfields, and trying again would not bring them.
  const nothing = failure === 'missing' ? t('find.missing') : failure ? t('find.failed') : t(typed.trim() ? 'find.none' : 'find.type')
  return (
    <Paper
      {...{ [OVER_MAP]: '' }} elevation={3} role="search"
      sx={{
        position: 'absolute', top: 8, left: 50, width: 300, maxWidth: 'calc(100% - 58px)', zIndex: 4, display: 'flex', alignItems: 'center', p: 0.5, [TOUCH]: { left: FINGER_PX + 16 },
        // Under the choice of the map, and for a finger beside the column of the zoom.
        [SMALL_MAP]: { top: 60, left: 8, right: 8, width: 'auto', maxWidth: 'none', [TOUCH]: { left: FINGER_PX + 16 } },
      }}
    >
      <Autocomplete<Airfield>
        fullWidth openOnFocus autoHighlight size="small" options={found} filterOptions={(options) => options} getOptionLabel={airfieldLabel} loading={!file && !failure}
        loadingText={t('find.loading')} noOptionsText={(
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
            <Typography variant="body2" sx={{ color: 'text.secondary' }}>{nothing}</Typography>
            {failure && failure !== 'missing' && <Button size="small" startIcon={<RefreshIcon />} onMouseDown={(event) => event.preventDefault()} onClick={retry}>{t('data.retry')}</Button>}
          </Stack>
        )}
        // Two strips can have the same name and no code; no two are in one place.
        getOptionKey={({ at }) => at.join()} isOptionEqualToValue={(one, other) => one.at === other.at}
        inputValue={typed} onInputChange={(_event, value) => setTyped(value)} clearOnBlur={false} value={chosen} onChange={(_event, airfield) => { setChosen(airfield); onFound(airfield) }}
        onKeyDown={(event) => { if (event.key === 'Escape') { event.preventDefault(); onClose() } }}
        popupIcon={null}
        // One cross is enough, the one that closes; the text is selected with every focus, so typing replaces it.
        sx={{ '& .MuiAutocomplete-clearIndicator': { display: 'none' }, '& .MuiInputBase-root.MuiInputBase-root': { pr: 0 } }}
        renderOption={({ key, ...option }, { name, also, code, kind }) => (
          <Stack component="li" key={key} {...option} direction="row" spacing={1} sx={{ alignItems: 'center', '&&': { minHeight: FINGER_PX }, '& svg': { color: 'text.secondary', fontSize: 20 } }}>
            {KIND_ICON[kind]}
            <Box sx={{ minWidth: 0, flex: 1 }}>
              <Typography variant="body2" sx={{ color: 'text.primary', fontWeight: 600, lineHeight: 1.25, overflowWrap: 'anywhere' }}>{name}</Typography>
              <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block', lineHeight: 1.25 }}>{[code, also, t(`find.${kind}`)].filter(Boolean).join(' · ')}</Typography>
            </Box>
          </Stack>
        )}
        renderInput={(params) => (
          <TextField
            {...params} autoFocus placeholder={t('find.placeholder')} variant="standard"
            slotProps={{
              ...params.slotProps,
              htmlInput: { ...params.slotProps.htmlInput, 'aria-label': t('find.button'), enterKeyHint: 'search' },
              input: {
                ...params.slotProps.input, disableUnderline: true,
                startAdornment: <InputAdornment position="start" sx={{ ml: 0.5 }}>{!file && !failure ? <CircularProgress size={18} /> : <SearchIcon fontSize="small" />}</InputAdornment>,
              },
            }}
            // At less than 16 px an iPhone zooms the whole page in when the field is tapped.
            sx={{ '& .MuiInputBase-input': { fontSize: 14, [TOUCH]: { fontSize: 16 } } }}
          />
        )}
      />
      <IconButton size="small" aria-label={t('find.close')} title={t('find.close')} onClick={onClose}><CloseIcon fontSize="small" /></IconButton>
    </Paper>
  )
}
