import { useEffect, useId, useRef, useState, type ReactElement } from 'react'
import { Box, Button, ButtonBase, IconButton, Paper, Typography } from '@mui/material'
import Category from '@mui/icons-material/Category'
import Check from '@mui/icons-material/Check'
import Close from '@mui/icons-material/Close'
import FactCheckOutlined from '@mui/icons-material/FactCheckOutlined'
import Place from '@mui/icons-material/Place'
import RouteOutlined from '@mui/icons-material/RouteOutlined'
import Straighten from '@mui/icons-material/Straighten'
import SyncAlt from '@mui/icons-material/SyncAlt'
import { UL_CLASS_NAME, type UlClass } from '@airq/shared-discipline'
import { LOW_SCREEN, SMALL_SCREEN, TOUCH, TOUCH_PX } from '../components/deviceShape'
import { useI18n } from '../contexts/I18nContext'
import { OVER_MAP } from '../map/points/overMap'
import { countedText } from '../utils/wording'
import type { CheckKind, CheckLine } from './lines'

/** The icon that means the checks against the rules, wherever they are named. */
export const ChecksIcon = FactCheckOutlined

/** What a line is about: the same pictures as the tools that place a photo and a sign. */
const KIND_ICON: Record<CheckKind, ReactElement> = {
  leg: <Straighten />, course: <RouteOutlined />, twice: <SyncAlt />, photo: <Place />, sign: <Category />,
}

/** What stands in the upper right corner of the map already: the list of photos, its button when it is folded, or nothing. */
export type BesideChecks = 'list' | 'button' | null

/**
 * How far from the right edge the check stands, so that it is never under the list of photos
 * (found by the first walk through the app, 2027-01-02: the button could not be pressed).
 * The list is 280 px wide, on a wide window at most 24 % of it; its folded button is narrower
 * than 130 px. A phone held sideways has the open list beside the map, not over it.
 */
const fromRight = (beside: BesideChecks) => (beside === 'list'
  ? { right: 304, '@media (min-width: 900px)': { right: 'calc(min(280px, 24vw) + 24px)' }, [LOW_SCREEN]: { right: 12 } }
  : { right: beside === 'button' ? 142 : 12 })

/** Over the map, in its upper right corner: the left one has the buttons of the map itself. */
const CORNER = { position: 'absolute', top: 12, zIndex: 3 } as const

interface Props {
  lines: readonly CheckLine[]
  ulClass: UlClass
  /** Show on the map what the line is about. */
  onShow: (line: CheckLine) => void
  /** The map is so small that an open list covers it: it closes once a line was chosen. */
  isSmall: boolean
  /** What is in the corner already, to stand beside it. */
  beside: BesideChecks
}

/**
 * The list of what the course, photos and signs break in the rules of LAA ČR.
 *
 * Quiet on purpose (the owner, 2027-01-02): the author of a course sees most of it on the map
 * himself, so this is a list one opens. Closed it is a small button with a number, in the
 * colours of the other map buttons. It never opens by itself, never blinks, is no dialog and
 * paints nothing over the map.
 */
export function LaaChecksPanel({ lines, ulClass, onShow, isSmall, beside }: Props) {
  const corner = { ...CORNER, ...fromRight(beside) }
  const { t, locale } = useI18n()
  const [isOpen, setOpen] = useState(false)
  const panelId = useId(), opener = useRef<HTMLButtonElement>(null), panel = useRef<HTMLDivElement>(null)
  const count = lines.length
  const summary = count ? countedText(t, locale, 'laa.count', count) : t('laa.none')

  /** Close and give the focus back to the button, which a keyboard user would otherwise lose. */
  const close = () => {
    setOpen(false)
    // After React has put the button back.
    requestAnimationFrame(() => opener.current?.focus())
  }
  // The focus goes into the list that was asked for, so that Esc and Tab work there at once.
  useEffect(() => { if (isOpen) panel.current?.focus() }, [isOpen])

  if (!isOpen) {
    return (
      <Button
        ref={opener} {...{ [OVER_MAP]: '' }} data-testid="laa-checks-button" data-tour="checks" size="small" color="inherit" startIcon={<ChecksIcon />}
        aria-expanded={false} aria-controls={panelId} aria-label={`${t('laa.title')}: ${summary}`} title={`${t('laa.title')}: ${summary}`}
        onClick={() => setOpen(true)}
        sx={{
          ...corner, minHeight: 34, px: 1.25, gap: 0.25, whiteSpace: 'nowrap', boxShadow: 2, textTransform: 'none', fontWeight: 600,
          bgcolor: '#fff', color: 'text.primary', '&:hover': { bgcolor: 'grey.100' }, [TOUCH]: { minHeight: TOUCH_PX },
        }}
      >
        {/* A phone has no room for the whole name beside the buttons of the map. */}
        <Box component="span" sx={{ [SMALL_SCREEN]: { display: 'none' } }}>{t('laa.button')}</Box>
        <Box component="span" sx={{ display: 'none', [SMALL_SCREEN]: { display: 'inline' } }}>{t('laa.buttonShort')}</Box>
        {/* Grey, not red or orange: it is a number of things to look at, not an alarm. */}
        <Box component="span" data-testid="laa-checks-count" sx={{ ml: 0.75, minWidth: 22, px: 0.75, borderRadius: 5, fontSize: 12, lineHeight: '20px', bgcolor: 'grey.200', color: 'grey.800', display: 'inline-flex', justifyContent: 'center' }}>
          {count || <Check sx={{ fontSize: 16, my: '2px' }} />}
        </Box>
      </Button>
    )
  }

  return (
    <Paper
      ref={panel} id={panelId} {...{ [OVER_MAP]: '' }} data-testid="laa-checks" role="region" aria-label={t('laa.title')} tabIndex={-1} elevation={4}
      // Here only, and only while the list is open: the map has Esc for its windows.
      onKeyDown={(event) => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close() } }}
      sx={{ ...corner, width: 380, maxWidth: 'calc(100% - 24px)', maxHeight: 'calc(100% - 24px)', display: 'flex', flexDirection: 'column', overflow: 'hidden', outline: 'none', borderRadius: 2 }}
    >
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, pl: 1.5, pr: 0.5, py: 0.5, borderBottom: 1, borderColor: 'grey.200' }}>
        <ChecksIcon fontSize="small" />
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography component="h2" sx={{ fontSize: 14, fontWeight: 700, color: 'text.primary', lineHeight: 1.3 }}>{t('laa.title')}</Typography>
          <Typography variant="caption" sx={{ display: 'block', lineHeight: 1.3 }}>{t('laa.class', { name: UL_CLASS_NAME[ulClass] })} · {summary}</Typography>
        </Box>
        <IconButton size="small" aria-label={t('laa.close')} title={t('laa.close')} onClick={close} sx={{ [TOUCH]: { width: TOUCH_PX, height: TOUCH_PX } }}><Close fontSize="small" /></IconButton>
      </Box>
      <Box component="ul" sx={{ m: 0, p: 0, listStyle: 'none', overflowY: 'auto', flex: 1, minHeight: 0 }}>
        {lines.map((line) => {
          const hasPlace = line.places.length > 0
          return (
            <Box component="li" key={line.key} sx={{ borderBottom: 1, borderColor: 'grey.100' }}>
              <ButtonBase
                data-testid="laa-check" data-check={line.key} disabled={!hasPlace} title={hasPlace ? t('laa.show') : undefined}
                onClick={() => { onShow(line); if (isSmall) close() }}
                sx={{
                  width: '100%', display: 'flex', alignItems: 'flex-start', gap: 1, px: 1.5, py: 1, textAlign: 'left', color: 'text.primary',
                  '& svg': { fontSize: 18, mt: '1px', color: 'text.secondary', flexShrink: 0 }, '&:hover': { bgcolor: 'grey.50' },
                  '&.Mui-focusVisible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: -2 }, [TOUCH]: { minHeight: TOUCH_PX },
                }}
              >
                {KIND_ICON[line.kind]}
                <Box component="span" sx={{ flex: 1, minWidth: 0, fontSize: 13.5, lineHeight: 1.4, overflowWrap: 'anywhere' }}>
                  {line.text}
                  {/* Small and after the sentence: the author reads what to move, a judge finds the article. */}
                  <Box component="span" sx={{ ml: 0.75, fontSize: 11.5, color: 'text.secondary', whiteSpace: 'nowrap' }}>{t('laa.article', { article: line.article })}</Box>
                </Box>
              </ButtonBase>
            </Box>
          )
        })}
        {count === 0 && (
          <Box component="li" sx={{ display: 'flex', gap: 1, px: 1.5, py: 1.25, fontSize: 13.5, color: 'text.primary', '& svg': { fontSize: 18, color: 'success.dark' } }}>
            <Check />{t('laa.noneBody')}
          </Box>
        )}
      </Box>
      <Typography variant="caption" sx={{ px: 1.5, py: 1, borderTop: 1, borderColor: 'grey.200', lineHeight: 1.4 }}>
        {t('laa.cannotCheck')} {t('laa.classHint')}
      </Typography>
    </Paper>
  )
}
