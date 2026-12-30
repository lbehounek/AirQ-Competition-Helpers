import { useState } from 'react'
import { Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack, Switch, TextField, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material'
import AltRouteIcon from '@mui/icons-material/AltRoute'
import CheckIcon from '@mui/icons-material/Check'
import FormatListNumberedIcon from '@mui/icons-material/FormatListNumbered'
import GavelIcon from '@mui/icons-material/Gavel'
import HorizontalRuleIcon from '@mui/icons-material/HorizontalRule'
import NotInterestedIcon from '@mui/icons-material/NotInterested'
import SportsScoreIcon from '@mui/icons-material/SportsScore'
import StraightenIcon from '@mui/icons-material/Straighten'
import TimerIcon from '@mui/icons-material/Timer'
import TuneIcon from '@mui/icons-material/Tune'
import TurnSharpRightIcon from '@mui/icons-material/TurnSharpRight'
import { FAI_RULES, type Breach, type CourseRules } from '@airq/shared-route-network'

/** What the course is checked against; `off` is how it starts. */
export type RuleSet = 'off' | 'rally' | 'precision' | 'own'
export interface RuleChoice { set: RuleSet; own: CourseRules }

const NONE: CourseRules = { legMinNm: null, legMaxNm: null, legsMin: null, legsMax: null, totalMinNm: null, totalMaxNm: null, turnMax: null, straightOnly: false }
export const NO_RULES: RuleChoice = { set: 'off', own: NONE }
export const rulesOf = ({ set, own }: RuleChoice): CourseRules => (set === 'off' ? NONE : set === 'own' ? own : FAI_RULES[set])
export const RULE_SETS: Record<RuleSet, string> = { off: 'Nehlídat', rally: 'Rally', precision: 'Přesné létání', own: 'Vlastní' }

const number = (value: number) => value.toLocaleString('cs', { maximumFractionDigits: 1 })
/** What is wrong, in words. */
export function tell(breach: Breach): string {
  if (breach.rule === 'straightOnly') return 'Úsek není rovný'
  const limit = number(breach.limit), value = number(breach.value)
  switch (breach.rule) {
    case 'legMinNm': return `Krátký úsek: ${value} NM, nejméně ${limit}`
    case 'legMaxNm': return `Dlouhý úsek: ${value} NM, nejvýš ${limit}`
    case 'turnMax': return `Ostrá zatáčka na začátku: ${Math.round(breach.value)}°, nejvýš ${limit}°`
    case 'legsMin': return `Málo úseků: ${value}, nejméně ${limit}`
    case 'legsMax': return `Moc úseků: ${value}, nejvýš ${limit}`
    case 'totalMinNm': return `Krátká trať: ${value} NM, nejméně ${limit}`
    case 'totalMaxNm': return `Dlouhá trať: ${value} NM, nejvýš ${limit}`
  }
}

const FIELDS = [
  { icon: <StraightenIcon fontSize="small" />, name: 'Délka úseku (NM)', keys: ['legMinNm', 'legMaxNm'] },
  { icon: <FormatListNumberedIcon fontSize="small" />, name: 'Počet úseků', keys: ['legsMin', 'legsMax'] },
  { icon: <AltRouteIcon fontSize="small" />, name: 'Celá trať (NM)', keys: ['totalMinNm', 'totalMaxNm'] },
  { icon: <TurnSharpRightIcon fontSize="small" />, name: 'Zatáčka (°)', keys: [null, 'turnMax'] },
] as const

/** The button and the dialog in which the user chooses what the course is checked against. */
export function RulesButton({ choice, onChange }: { choice: RuleChoice; onChange: (choice: RuleChoice) => void }) {
  const [open, setOpen] = useState(false)
  const rules = rulesOf(choice)
  /** A changed number makes the rules the user's own, starting from the set in view. */
  const edit = (key: Exclude<keyof CourseRules, 'straightOnly'>, text: string) => {
    const value = Number(text)
    onChange({ set: 'own', own: { ...rules, [key]: text === '' || !(value >= 0) ? null : value } })
  }
  return (
    <>
      <Button size="small" variant="outlined" startIcon={<GavelIcon />} onClick={() => setOpen(true)}>
        {choice.set === 'off' ? 'Pravidla' : `Pravidla: ${RULE_SETS[choice.set]}`}
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} fullWidth maxWidth="xs">
        <DialogTitle>Hlídání pravidel</DialogTitle>
        <DialogContent>
          <ToggleButtonGroup exclusive fullWidth size="small" value={choice.set} aria-label="Soutěž" sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1, mb: 2, '& .MuiToggleButton-root': { gap: 0.75, borderRadius: 1, border: 1, borderColor: 'divider', m: 0, textTransform: 'none' } }}
            onChange={(_event, set: RuleSet | null) => { if (set) onChange({ set, own: set === 'own' && choice.set !== 'off' ? rules : choice.own }) }}>
            <ToggleButton value="off"><NotInterestedIcon fontSize="small" />{RULE_SETS.off}</ToggleButton>
            <ToggleButton value="rally"><SportsScoreIcon fontSize="small" />{RULE_SETS.rally}</ToggleButton>
            <ToggleButton value="precision"><TimerIcon fontSize="small" />{RULE_SETS.precision}</ToggleButton>
            <ToggleButton value="own"><TuneIcon fontSize="small" />{RULE_SETS.own}</ToggleButton>
          </ToggleButtonGroup>
          {choice.set !== 'off' && (
            <Stack spacing={1.5}>
              {FIELDS.map(({ icon, name, keys }) => (
                <Stack key={name} direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                  {icon}<Typography variant="body2" sx={{ flex: 1 }}>{name}</Typography>
                  {keys.map((key, i) => (key ? (
                    <TextField key={key} size="small" type="number" label={i ? 'max' : 'min'} value={rules[key] ?? ''} onChange={(event) => edit(key, event.target.value)}
                      sx={{ width: { xs: 62, sm: 84 }, flexShrink: 0, '& input': { px: 1 } }} slotProps={{ htmlInput: { min: 0, step: 'any', 'aria-label': `${name} ${i ? 'nejvýš' : 'nejméně'}` }, inputLabel: { shrink: true } }} />
                  ) : null))}
                </Stack>
              ))}
              <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                <HorizontalRuleIcon fontSize="small" /><Typography variant="body2" sx={{ flex: 1 }} id="straight-only">Jen rovné úseky</Typography>
                <Switch checked={rules.straightOnly} slotProps={{ input: { 'aria-labelledby': 'straight-only' } }} onChange={(_event, straightOnly) => onChange({ set: 'own', own: { ...rules, straightOnly } })} />
              </Stack>
              <Typography variant="caption" sx={{ color: 'text.secondary' }}>Prázdné pole se nehlídá. Rally a přesné létání podle pravidel FAI 2025.</Typography>
            </Stack>
          )}
        </DialogContent>
        <DialogActions><Button variant="contained" startIcon={<CheckIcon />} onClick={() => setOpen(false)}>Hotovo</Button></DialogActions>
      </Dialog>
    </>
  )
}
