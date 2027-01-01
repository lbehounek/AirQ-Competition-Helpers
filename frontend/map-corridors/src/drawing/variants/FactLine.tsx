import type { ReactElement, ReactNode } from 'react'
import { Box } from '@mui/material'
import FlightIcon from '@mui/icons-material/Flight'
import GavelIcon from '@mui/icons-material/Gavel'
import FormatListNumberedIcon from '@mui/icons-material/FormatListNumbered'
import StraightenIcon from '@mui/icons-material/Straighten'
import WrongLocationIcon from '@mui/icons-material/WrongLocation'
import { useTexts } from '../texts'
import type { Facts } from './facts'

const Fact = ({ icon, color, children }: { icon: ReactElement; color?: string; children: ReactNode }) => (
  <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5, color, fontWeight: color ? 600 : undefined }}>{icon}{children}</Box>
)

/** The numbers of a variant in one or two lines: length, legs, rules, airspaces. */
export function FactLine({ facts: { lengthM, legs, isWhole, hasRules, breaches, areas } }: { facts: Facts }) {
  const { t, km, count } = useTexts()
  return (
    <Box sx={{ display: 'flex', flexWrap: 'wrap', columnGap: 1.5, rowGap: 0.25, fontSize: 12.5, color: 'text.secondary', '& svg': { fontSize: 16 } }}>
      <Fact icon={<StraightenIcon />}>{km(lengthM)}</Fact>
      <Fact icon={<FormatListNumberedIcon />}>{count('legs', legs)}</Fact>
      {!isWhole && <Fact icon={<WrongLocationIcon />} color="warning.dark">{t('variant.unfinished')}</Fact>}
      {breaches && (breaches.length
        ? <Fact icon={<GavelIcon />} color="error.dark">{count('breaches', breaches.length)}</Fact>
        : <Fact icon={<GavelIcon />}>{t('variant.rulesKept')}</Fact>)}
      {!hasRules && <Fact icon={<GavelIcon />}>{t('variant.rulesOff')}</Fact>}
      {areas && <Fact icon={<FlightIcon />}>{count('areas', areas.length)}</Fact>}
    </Box>
  )
}
