import { useId, useState, type ReactElement } from 'react'
import { Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack, Switch, TextField, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material'
import AltRouteIcon from '@mui/icons-material/AltRoute'
import CheckIcon from '@mui/icons-material/Check'
import FormatListNumberedIcon from '@mui/icons-material/FormatListNumbered'
import GavelIcon from '@mui/icons-material/Gavel'
import HorizontalRuleIcon from '@mui/icons-material/HorizontalRule'
import NotInterestedIcon from '@mui/icons-material/NotInterested'
import FlagIcon from '@mui/icons-material/OutlinedFlag'
import StraightenIcon from '@mui/icons-material/Straighten'
import TargetIcon from '@mui/icons-material/TrackChanges'
import TuneIcon from '@mui/icons-material/Tune'
import TurnSharpRightIcon from '@mui/icons-material/TurnSharpRight'
import RuleFolderIcon from '@mui/icons-material/RuleFolderOutlined'
import { METRES_PER, roundedIn, toMetres, unitsOf, type Discipline, type LengthUnit } from '@airq/shared-discipline'
import { LAA, LAA_B, limitsOf, METRES_PER_NM, ownRulesFrom, type ChosenRules, type CourseRules } from '@airq/shared-route-network'
import { useCompetitionKind } from '../contexts/competitionKind'
import { FINGER_BUTTONS } from './layout'
import { useTexts, type TextKey } from './texts'
import { setOf, setsFor, type RuleSet } from './wording'

/** The disciplines have the icons they have on the start page. */
const ICONS: Record<RuleSet, ReactElement> = {
  off: <NotInterestedIcon fontSize="small" />,
  rally: <FlagIcon fontSize="small" />,
  precision: <TargetIcon fontSize="small" />,
  laa: <RuleFolderIcon fontSize="small" />,
  own: <TuneIcon fontSize="small" />,
}

type Limit = Exclude<keyof CourseRules, 'straightOnly'>
const FIELDS: ReadonlyArray<{ name: TextKey; icon: ReactElement; min: Limit | null; max: Limit }> = [
  { name: 'rules.leg', icon: <StraightenIcon fontSize="small" />, min: 'legMinNm', max: 'legMaxNm' },
  { name: 'rules.legs', icon: <FormatListNumberedIcon fontSize="small" />, min: 'legsMin', max: 'legsMax' },
  { name: 'rules.total', icon: <AltRouteIcon fontSize="small" />, min: 'totalMinNm', max: 'totalMaxNm' },
  { name: 'rules.turn', icon: <TurnSharpRightIcon fontSize="small" />, min: null, max: 'turnMax' },
]

/** Limits that are lengths. They are stored in nautical miles in every discipline (`legMinNm`), as older files have them. */
const isLength = (key: Limit): boolean => key.endsWith('Nm')

/** A stored limit as the field shows it: a length in the unit of the discipline, and 5 km stored in miles are 5 again. */
const limitShown = (key: Limit, stored: number | null, unit: LengthUnit): number | '' =>
  stored === null ? '' : isLength(key) && unit !== 'NM' ? roundedIn(stored * METRES_PER_NM, unit) : stored

/** A typed limit as it is stored. Nothing finer than the field shows is kept, or it would differ from what is checked. */
const limitStored = (key: Limit, typed: number, unit: LengthUnit): number =>
  isLength(key) && unit !== 'NM' ? toMetres(roundedIn(typed * METRES_PER[unit], unit), unit) / METRES_PER_NM : typed

interface Props {
  rules: ChosenRules | null
  /** Own numbers start from the rules of this discipline. */
  discipline: Discipline
  /** Called once, when the window closes, so that it is one step for Undo. */
  onClose: (rules: ChosenRules | null) => void
}

/** The window in which the user chooses what the course is checked against. Rendered only while it is open. */
export function RulesDialog({ rules, discipline, onClose }: Props) {
  const { t, limitKm } = useTexts(), { ulClass } = useCompetitionKind(), unit = unitsOf(discipline).length
  const title = useId(), straightOnly = useId()
  const [chosen, setChosen] = useState(rules)
  const limits = limitsOf(chosen), set = setOf(chosen)

  const choose = (next: RuleSet) => setChosen(
    next === 'off' ? null
      : next === 'own' ? { kind: 'own', limits: limits ?? ownRulesFrom(discipline) }
        : next === 'laa' ? { kind: 'laa' } : { kind: 'fai', discipline: next },
  )
  /** A changed number makes the rules the user's own, starting from those in view. */
  const edit = (change: Partial<CourseRules>) => { if (limits) setChosen({ kind: 'own', limits: { ...limits, ...change } }) }
  const editLimit = (key: Limit, text: string) => {
    const value = Number(text)
    edit({ [key]: text === '' || !(value >= 0) ? null : limitStored(key, value, unit) })
  }

  return (
    <Dialog open onClose={() => onClose(chosen)} fullWidth maxWidth="xs" aria-labelledby={title} slotProps={{ paper: { sx: { m: 2, width: 'calc(100% - 32px)', maxHeight: 'calc(100% - 32px)', ...FINGER_BUTTONS } } }}>
      <DialogTitle id={title} sx={{ display: 'flex', alignItems: 'center', gap: 1 }}><GavelIcon color="primary" />{t('rules.title')}</DialogTitle>
      <DialogContent sx={{ px: { xs: 2, sm: 3 } }}>
        <ToggleButtonGroup
          exclusive fullWidth size="small" value={set} aria-label={t('rules.set')} onChange={(_event, next: RuleSet | null) => { if (next) choose(next) }}
          sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1, mb: 2, '& .MuiToggleButton-root': { gap: 0.75, minHeight: 40, borderRadius: 1, border: 1, borderColor: 'divider', m: 0, textTransform: 'none', lineHeight: 1.2, color: 'text.primary' }, '& .Mui-selected.MuiToggleButton-root': { borderColor: 'primary.main', color: 'primary.dark' } }}
        >
          {setsFor(discipline, set).map((one) => <ToggleButton key={one} value={one}>{ICONS[one]}{t(`rules.${one}` satisfies TextKey)}</ToggleButton>)}
        </ToggleButtonGroup>
        {/* What exactly is checked: the window has no fields for these rules, and the class is chosen elsewhere. */}
        {set === 'laa' && (
          <Typography variant="body2" sx={{ color: 'text.secondary' }}>
            {ulClass === 'A' ? t('rules.laaA', { apart: LAA.twiceWithinM })
              : t('rules.laaB', { legMin: limitKm(LAA_B.legMinM), legMax: limitKm(LAA_B.legMaxM), total: limitKm(LAA_B.totalMaxM), points: LAA_B.otherPointsMax, apart: LAA.twiceWithinM })}
          </Typography>
        )}
        {limits && (
          <Stack spacing={1.5}>
            {FIELDS.map(({ name, icon, min, max }) => (
              <Stack key={name} direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                {icon}<Typography variant="body2" sx={{ flex: 1, minWidth: 0 }}>{t(name, { unit })}</Typography>
                {([min, max] as const).map((key, i) => key && (
                  <TextField
                    key={key} size="small" type="number" label={t(i ? 'rules.max' : 'rules.min')} value={limitShown(key, limits[key], unit)} onChange={(event) => editLimit(key, event.target.value)}
                    sx={{ width: { xs: 62, sm: 84 }, flexShrink: 0, '& input': { px: 1 } }}
                    slotProps={{ htmlInput: { min: 0, step: 'any', 'aria-label': t(i ? 'rules.atMost' : 'rules.atLeast', { name: t(name, { unit }) }) }, inputLabel: { shrink: true } }}
                  />
                ))}
              </Stack>
            ))}
            <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
              <HorizontalRuleIcon fontSize="small" /><Typography variant="body2" sx={{ flex: 1 }} id={straightOnly}>{t('rules.straightOnly')}</Typography>
              <Switch checked={limits.straightOnly} slotProps={{ input: { 'aria-labelledby': straightOnly } }} onChange={(_event, checked) => edit({ straightOnly: checked })} />
            </Stack>
            <Typography variant="caption" sx={{ color: 'text.secondary' }}>{t(discipline === 'ul' ? 'rules.noteUl' : 'rules.note')}</Typography>
          </Stack>
        )}
      </DialogContent>
      <DialogActions sx={{ px: 2, pb: 2 }}><Button variant="contained" startIcon={<CheckIcon />} onClick={() => onClose(chosen)}>{t('rules.done')}</Button></DialogActions>
    </Dialog>
  )
}
