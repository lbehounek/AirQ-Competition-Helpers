import type { ReactNode } from 'react'
import { Box, ButtonBase, CircularProgress } from '@mui/material'
import ArrowForwardIcon from '@mui/icons-material/ArrowForward'
import CheckCircleIcon from '@mui/icons-material/CheckCircle'
import InfoIcon from '@mui/icons-material/InfoOutlined'
import WarningIcon from '@mui/icons-material/WarningAmber'
import { StepIcon } from '@airq/shared-shell'
import { useI18n } from '../contexts/I18nContext'

/** One line about the state: done, something left to do, or a plain remark. */
export interface Fact {
  kind: 'done' | 'todo' | 'info'
  text: string
}
const FACT_ICONS = { done: CheckCircleIcon, todo: WarningIcon, info: InfoIcon }
const FACT_COLORS = { done: 'success.dark', todo: '#9A4B00', info: 'text.secondary' }

interface Props {
  step: 'map' | 'editor'
  position: number
  title: string
  facts: Fact[]
  picture: ReactNode
  /** The step to go on with; stands out from the other one. */
  isNext: boolean
  action: string
  /** This step is being opened. */
  opening: boolean
  disabled: boolean
  onOpen: () => void
}

/** A step of the work: what it looks like, how far it is, and the way in. */
export function StepCard({ step, position, title, facts, picture, isNext, action, opening, disabled, onOpen }: Props) {
  const { t } = useI18n()
  return (
    <ButtonBase
      data-card={step}
      onClick={onOpen}
      disabled={disabled}
      sx={{
        // Side by side only: stacked on a phone, a zero basis is a zero HEIGHT and
        // `overflow: hidden` then left a thin line of each card (2026-12-28).
        flex: { sm: '1 1 0' }, minWidth: 0, width: '100%', display: 'flex', flexDirection: 'column', alignItems: 'stretch', textAlign: 'left',
        bgcolor: 'background.paper', borderRadius: 3, overflow: 'hidden',
        // The same outer size with either border, so the cards stay level.
        border: isNext ? '2px solid' : '1px solid', p: isNext ? 0 : '1px',
        borderColor: isNext ? 'primary.main' : 'grey.200',
        '&:hover': { borderColor: 'primary.main', boxShadow: '0 10px 22px rgba(25,118,210,0.13)' },
        '&.Mui-focusVisible': { outline: '3px solid', outlineColor: 'primary.light', outlineOffset: 2 },
      }}
    >
      <Box aria-hidden component="span" sx={{ display: 'block', position: 'relative', height: { xs: 110, sm: 150 }, bgcolor: '#EBF5FF', overflow: 'hidden' }}>
        {picture}
      </Box>
      <Box component="span" sx={{ display: 'flex', flexDirection: 'column', flexGrow: 1, gap: 1.5, p: 2.5 }}>
        <Box component="span" sx={{ display: 'flex', alignItems: 'center', gap: 1, fontSize: '1.125rem', fontWeight: 700, color: 'text.primary' }}>
          <Box component="span" sx={{ width: 26, height: 26, borderRadius: '50%', bgcolor: 'primary.main', color: '#FFFFFF', fontSize: 14, display: 'grid', placeItems: 'center', flexShrink: 0 }}>
            {position}
          </Box>
          <StepIcon step={step} color="primary" />
          {title}
        </Box>
        <Box component="span" sx={{ display: 'grid', gap: 0.75, flexGrow: 1, alignContent: 'start' }}>
          {facts.map(({ kind, text }) => {
            const Icon = FACT_ICONS[kind]
            return (
              <Box key={text} component="span" data-fact={kind} sx={{ display: 'flex', alignItems: 'center', gap: 1, fontSize: 14, color: FACT_COLORS[kind], fontWeight: kind === 'todo' ? 600 : 400 }}>
                <Icon sx={{ fontSize: 18 }} />
                {text}
              </Box>
            )
          })}
        </Box>
        <Box
          component="span"
          sx={{
            alignSelf: 'flex-start', display: 'inline-flex', alignItems: 'center', gap: 1, fontWeight: 600, fontSize: 15, borderRadius: 2,
            ...(isNext ? { bgcolor: 'primary.main', color: '#FFFFFF', px: 2, py: 1.25 } : { color: 'primary.main', py: 1.25 }),
          }}
        >
          {opening ? <CircularProgress size={18} color="inherit" /> : <ArrowForwardIcon fontSize="small" />}
          {opening ? t('progress.opening') : action}
        </Box>
      </Box>
    </ButtonBase>
  )
}
