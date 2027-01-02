import { Fragment, useId, type ReactElement, type ReactNode } from 'react'
import { Alert, Box, Button, ButtonBase, Chip, CircularProgress, FormControlLabel, Stack, Switch, Typography } from '@mui/material'
import AddLocationAltIcon from '@mui/icons-material/AddLocationAlt'
import CloudOffIcon from '@mui/icons-material/CloudOff'
import DeleteIcon from '@mui/icons-material/Delete'
import GavelIcon from '@mui/icons-material/Gavel'
import ExploreIcon from '@mui/icons-material/Explore'
import FilterCenterFocusIcon from '@mui/icons-material/FilterCenterFocus'
import HorizontalRuleIcon from '@mui/icons-material/HorizontalRule'
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined'
import LayersIcon from '@mui/icons-material/Layers'
import LayersClearIcon from '@mui/icons-material/LayersClear'
import PlaceIcon from '@mui/icons-material/Place'
import PublicOffIcon from '@mui/icons-material/PublicOff'
import RefreshIcon from '@mui/icons-material/Refresh'
import StraightenIcon from '@mui/icons-material/Straighten'
import TaskAltIcon from '@mui/icons-material/TaskAlt'
import TimerIcon from '@mui/icons-material/Timer'
import TouchAppIcon from '@mui/icons-material/TouchApp'
import UndoIcon from '@mui/icons-material/Undo'
import WarningAmberIcon from '@mui/icons-material/WarningAmber'
import WrongLocationIcon from '@mui/icons-material/WrongLocation'
import { applyProblems, pointNames, type Airspace, type ApplyProblem, type Along, type CourseDrawing, type FlownTwice, type LngLat, type OpenLeg } from '@airq/shared-route-network'
import { useCompetitionKind } from '../contexts/competitionKind'
import { LegAreas } from './airspace/LegAreas'
import { placeOf, type CourseBreach } from './courseCheck'
import { hinting } from './hinting'
import type { LegNear } from './legSearcher'
import { Line } from './Line'
import { JumpNotice, LineMoves, type LinesView } from './LineMoves'
import { BESIDE, FINGER_PX, TOUCH } from './layout'
import { clock, headingOf, secondsFor } from './legNumbers'
import { LOOK } from './look'
import type { LineMove } from './ontoLine'
import { SpeedField } from './SpeedField'
import { useTexts } from './texts'
import { shownKeys } from '../utils/saveKey'
import { articleOf, className, OPEN_BOX, reasonOf, rowId, rulesName, tell } from './wording'

/** A way to choose for a leg: one that was searched, or the track of the file. */
export interface Offer { readonly along: Along; readonly points: readonly LngLat[]; readonly lengthM: number; readonly source?: string; readonly scenic?: boolean }

/** What the panel shows about one leg besides the leg itself. */
export interface LegView {
  lengthM: number
  areas: readonly Airspace[]
  /** A part of it is where there are no data about airspace, so `areas` do not say everything. */
  isOutside: boolean
  breaches: readonly CourseBreach[]
  /** What lies near its ends, for a leg without a way; undefined while nobody knows. */
  near?: LegNear
}

/** The ways of the selected leg. */
export interface OffersView {
  offers: readonly Offer[]
  state: 'searching' | 'failed' | 'abroad' | 'known'
  /** The lines near its ends and the steps onto them; null until the ways are known, and abroad. */
  lines: LinesView | null
}

/** Something to read under the selected leg. `canTakeBack` while it speaks of the last step. */
export interface LegNote { readonly text: string; readonly canTakeBack?: boolean }

interface Props {
  drawing: CourseDrawing
  adding: boolean
  selected: { kind: 'point' | 'leg'; id: string } | null
  /** One for each leg. */
  legs: readonly LegView[]
  offers: OffersView
  /** What the last change did to the selected leg without being asked. */
  note: LegNote | null
  totalM: number
  /** The ground speed for the times, null for none. */
  speed: number | null
  onSpeed: (speed: number | null) => void
  /** On a phone the list is a sheet whose handle says the length; folded it only has the messages. */
  sheet: 'open' | 'folded' | null
  /** The corridors the course will have are on the map. */
  showsCorridors: boolean
  onShowCorridors: (isShown: boolean) => void
  /** Breaches of the course as a whole; null while it cannot be checked. */
  courseBreaches: readonly CourseBreach[] | null
  /** Until the airspace is known, a leg without any must not look like a leg that crosses none. Without a border nobody knows which legs leave the country. */
  airspaceIs: 'known' | 'noBorder' | 'loading' | 'missing'
  /** Messages about the whole drawing, above the list. */
  messages: ReactNode
  onSelect: (kind: 'point' | 'leg', id: string) => void
  /** Show the place where two legs come near each other. */
  onShowTwice: (twice: FlownTwice) => void
  onMoveToCentre: (id: string) => void
  onDelete: (id: string) => void
  onChoose: (offer: Offer) => void
  /** A way is pointed at, so that the map can show which one it is; null when no more. */
  onHint: (along: Offer['along'] | null) => void
  /** Put the points of the selected leg onto a line, and the leg along it. */
  onMoveOnto: (move: LineMove) => void
  onHintMove: (move: LineMove | null) => void
  onUndo: () => void
  onInsert: () => void
  onScenic: (scenic: boolean) => void
  onKeepStraight: (leg: number) => void
  onKeepAllStraight: () => void
  /** Look for the ways again; missing when only loading the page anew can help. */
  onRetry?: () => void
  onAiming: (aiming: boolean) => void
}

const REASON_ICON: Record<OpenLeg['state'], ReactElement> = {
  searching: <CircularProgress size={18} />, noData: <CloudOffIcon fontSize="small" />, lost: <WrongLocationIcon fontSize="small" />,
}

/**
 * The course as an ordered list of points and legs. It can do everything the map can, by the
 * keyboard and for screen readers, too.
 */
export function CoursePanel(props: Props) {
  const texts = useTexts(), { t } = texts, { ulClass } = useCompetitionKind()
  const { drawing, adding, selected, legs, totalM, courseBreaches, messages, airspaceIs, speed, sheet } = props
  const names = pointNames(drawing).map(texts.pointName), problems = applyProblems(drawing)
  const { rules } = drawing
  const isEmpty = drawing.points.length === 0
  if (sheet === 'folded') return <Box sx={{ px: 1.5, '&:not(:empty)': { pb: 0.5 } }}>{messages}</Box>
  return (
    <Box sx={{ px: 1.5, py: 1 }}>
      {/* Stays in view: the list is often scrolled down to the leg that was just edited. Several of them scroll, or they would leave nothing of the list on a phone. */}
      <Box data-messages sx={{ position: 'sticky', top: 0, zIndex: 1, mx: -1.5, px: 1.5, bgcolor: '#fff', maxHeight: 'max(96px, 22cqh)', overflowY: 'auto', [BESIDE]: { maxHeight: '50cqh' } }}>{messages}</Box>
      {drawing.legs.length > 0 && !sheet && <CourseTotal drawing={drawing} totalM={totalM} speed={speed} />}
      {drawing.legs.length > 0 && (
        <Stack direction="row" useFlexGap sx={{ flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: 1.5, rowGap: 0.75, mt: 1, mb: 0.75 }}>
          <FormControlLabel
            sx={switchSx} control={<Switch size="small" checked={props.showsCorridors} onChange={(_event, checked) => props.onShowCorridors(checked)} />}
            label={<><LayersIcon fontSize="small" />{t('list.corridors')}</>}
          />
          <SpeedField speed={speed} onChange={props.onSpeed} />
        </Stack>
      )}
      {rules && drawing.legs.length > 0 && (courseBreaches
        ? <Breaches breaches={courseBreaches} names={names} onShowTwice={props.onShowTwice} />
        : <Line icon={<InfoOutlinedIcon />} color="text.secondary">{t('rules.unfinished')}</Line>)}
      {rules && courseBreaches?.length === 0 && drawing.legs.length > 0 && legs.every(({ breaches }) => !breaches.length) && (
        <Line icon={<TaskAltIcon />} color="success.dark">{rules.kind === 'laa' ? t('rules.keptLaa', { class: className(ulClass) }) : t('rules.kept', { name: rulesName(rules, t) })}</Line>
      )}
      {drawing.legs.length > 0 && airspaceIs === 'loading' && <Line icon={<CircularProgress size={18} />} color="text.secondary">{t('list.airspaceLoading')}</Line>}
      {drawing.legs.length > 0 && airspaceIs === 'missing' && <Line icon={<WarningAmberIcon />} color="warning.dark">{t('list.airspaceMissing')}</Line>}
      {drawing.legs.length > 0 && airspaceIs === 'noBorder' && <Line icon={<PublicOffIcon />} color="text.secondary">{t('list.airspaceNoBorder')}</Line>}
      <OutsideLine legs={legs} />
      {!isEmpty && problems.length > 0 && <OpenBox {...props} problems={problems} />}

      {isEmpty && (
        <Stack sx={{ alignItems: 'center', py: 2, px: 1, textAlign: 'center' }} spacing={0.75}>
          <TouchAppIcon color="primary" sx={{ fontSize: 40 }} />
          <Typography sx={{ fontWeight: 600, color: 'text.primary' }}>{t(adding ? 'list.emptyTitle' : 'list.addingOff')}</Typography>
          <Typography variant="body2" sx={{ color: 'text.secondary' }}>{t('list.emptyText')}</Typography>
        </Stack>
      )}
      <Box component="ol" aria-label={t('list.label')} sx={{ listStyle: 'none', m: 0, p: 0 }}>
        {drawing.points.map(({ id }, i) => (
          <Box component="li" key={id}>
            <PointRow {...props} id={id} name={names[i]} isSelected={selected?.kind === 'point' && selected.id === id} />
            {drawing.legs[i] && (
              <LegRow {...props} index={i} id={id} names={names} isSelected={selected?.kind === 'leg' && selected.id === id} />
            )}
          </Box>
        ))}
      </Box>
      {!isEmpty && adding && <Line icon={<TouchAppIcon />} color="text.secondary">{t('list.nextPoint')}</Line>}
    </Box>
  )
}

/** That some legs are where nobody knows about airspace, nothing when none is. */
function OutsideLine({ legs }: Pick<Props, 'legs'>) {
  const { t, count } = useTexts(), outside = legs.filter(({ isOutside }) => isOutside).length
  return outside > 0 && <Line icon={<PublicOffIcon />} color="warning.dark">{t('list.airspaceAbroad', { legs: count('legs', outside) })}</Line>
}

/** How long the course is and, with a speed, how long it takes. */
function CourseTotal({ drawing, totalM, speed }: Pick<Props, 'drawing' | 'totalM' | 'speed'>) {
  const { t, length } = useTexts(), { discipline } = useCompetitionKind()
  // The length of a leg still being searched is that of a straight line; its time would look like a real one.
  const isWhole = drawing.legs.every(({ state }) => state === 'done')
  return (
    <Stack component="span" direction="row" useFlexGap sx={{ flexWrap: 'wrap', alignItems: 'center', columnGap: 0.75, color: 'text.primary' }}>
      <StraightenIcon fontSize="small" /><Typography component="span" sx={{ fontWeight: 700, color: 'inherit' }}>{t('list.total', { length: length(totalM) })}</Typography>
      {speed !== null && isWhole && <Time value={clock(secondsFor(totalM, speed, discipline))} />}
    </Stack>
  )
}

/** The line of the sheet on a phone: what to do first, then how long the course is, and whether something is left to decide. */
export function CourseSummary({ drawing, adding, totalM, speed, legs, isShort }: Pick<Props, 'drawing' | 'adding' | 'totalM' | 'speed' | 'legs'> & { /** Only the lengths: the variant stands beside them. */ isShort?: boolean }) {
  const { t, length } = useTexts()
  if (!drawing.legs.length) {
    const next = !adding ? 'list.addingOff' : drawing.points.length ? 'list.nextPoint' : 'list.emptyTitle'
    return <Line icon={<TouchAppIcon color="primary" />} color="text.primary">{t(next)}</Line>
  }
  const open = drawing.legs.find(({ state }) => state !== 'done') as OpenLeg | undefined
  return (
    <Stack component="span" direction="row" spacing={1} sx={{ alignItems: 'center' }}>
      {isShort ? <Typography component="span" sx={{ fontSize: 14, fontWeight: 700, color: 'text.primary' }}>{length(totalM)}</Typography> : <CourseTotal drawing={drawing} totalM={totalM} speed={speed} />}
      {open && <Box component="span" title={t('open.title')} sx={{ display: 'flex', color: open.state === 'searching' ? 'text.secondary' : 'warning.dark' }}>{REASON_ICON[open.state]}</Box>}
      {legs.some(({ isOutside }) => isOutside) && <Box component="span" sx={{ display: 'flex', color: 'warning.dark' }}><PublicOffIcon fontSize="small" titleAccess={t('leg.airspaceAbroad')} /></Box>}
    </Stack>
  )
}

/**
 * What breaks the rules somebody chose. In a box with the icon of the rules, or it would look
 * like one more airspace. The place in the rules stands small behind the sentence, and a
 * breach that has a place on the map a button to it. `names` are those of the points.
 */
function Breaches({ breaches, names, onShowTwice }: { breaches: readonly CourseBreach[]; names: readonly string[]; onShowTwice: Props['onShowTwice'] }) {
  const texts = useTexts(), { t } = texts
  if (!breaches.length) return null
  return (
    <Box data-testid="breaches" sx={{ my: 0.5, px: 0.75, py: 0.25, borderRadius: 1, border: 1, borderColor: 'warning.main', bgcolor: '#FFF7E8' }}>
      {breaches.map((breach, i) => {
        const text = tell(breach, names, texts), article = articleOf(breach, texts), twice = placeOf(breach)
        return (
          <Fragment key={`${breach.rule} ${i}`}>
            <Line icon={<GavelIcon />} color="warning.dark">{text}{article && <Box component="span" sx={{ fontSize: 11.5, color: 'text.secondary', whiteSpace: 'nowrap' }}> {article}</Box>}</Line>
            {twice && <Button size="small" color="inherit" startIcon={<PlaceIcon />} aria-label={`${t('breach.show')}: ${text}`} onClick={() => onShowTwice(twice)} sx={{ px: 1.25, minWidth: 0 }}>{t('breach.show')}</Button>}
          </Fragment>
        )
      })}
    </Box>
  )
}

/** One small fact in a row, which wraps as a whole. */
const Fact = ({ icon, children }: { icon: ReactElement; children: ReactNode }) => <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: '2px', whiteSpace: 'nowrap' }}>{icon}{children}</Box>

/** A time with its icon, which says to a screen reader what the number is. */
function Time({ value }: { value: string }) {
  const { t } = useTexts()
  return <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: '2px', whiteSpace: 'nowrap', '& svg': { fontSize: 15 } }}><TimerIcon titleAccess={t('list.time')} />{value}</Box>
}

/** Everything that is left before the course can be used, with the way out beside it. */
function OpenBox({ drawing, legs, problems, onKeepStraight, onKeepAllStraight }: Props & { problems: readonly ApplyProblem[] }) {
  const texts = useTexts(), { t } = texts
  const title = useId()
  const open = problems.filter((problem) => problem.kind === 'openLeg')
  // Those that are only being searched will settle by themselves; no warning colour for them.
  const isWarning = open.some(({ state }) => state !== 'searching')
  return (
    <Box
      id={OPEN_BOX} tabIndex={-1} role="group" aria-labelledby={title}
      sx={{ my: 1, p: 1, borderRadius: 1, border: 1, borderColor: isWarning ? 'warning.main' : 'grey.300', bgcolor: isWarning ? '#FFF7E8' : 'grey.50', '&:focus': { outline: '3px solid', outlineColor: 'primary.main' } }}
    >
      <Typography id={title} variant="body2" sx={{ fontWeight: 700, color: 'text.primary' }}>{t('open.title')}</Typography>
      {problems.map((problem) => {
        if (problem.kind === 'tooFewPoints') return <Line key="points" icon={<AddLocationAltIcon />} color="text.primary">{t('open.missing', { count: problem.missing })}</Line>
        const { leg, state } = problem, from = texts.pointName(problem.from), to = texts.pointName(problem.to)
        return (
          <Stack key={leg} direction="row" useFlexGap sx={{ flexWrap: 'wrap', alignItems: 'center', columnGap: 1, justifyContent: 'space-between' }}>
            <Line icon={REASON_ICON[state]} color="text.primary"><b>{t('leg.name', { from, to })}</b> {reasonOf(drawing.legs[leg] as OpenLeg, { from, to }, legs[leg].near, texts)}</Line>
            <Button size="small" startIcon={<HorizontalRuleIcon />} aria-label={t('open.keepOne', { from, to })} onClick={() => onKeepStraight(leg)}>{t('leg.keepStraight')}</Button>
          </Stack>
        )
      })}
      {open.length > 1 && <Button size="small" variant="outlined" startIcon={<HorizontalRuleIcon />} onClick={onKeepAllStraight} sx={{ mt: 0.5 }}>{t('open.keepAll')}</Button>}
    </Box>
  )
}

/** Buttons under a row; the size of the theme is for dialogs. */
const smallSx = { minHeight: 34, py: 0.25, px: 1.25, fontSize: 13 }

/** A switch with an icon and a word beside it. */
const switchSx = { mr: 0, ml: 0, [TOUCH]: { minHeight: FINGER_PX }, '& .MuiFormControlLabel-label': { display: 'flex', alignItems: 'center', gap: 0.5, fontSize: 13, color: 'text.primary' } }

const rowSx = (isSelected: boolean) => ({
  width: '100%', justifyContent: 'flex-start', textAlign: 'left', borderRadius: 1, px: 0.75, gap: 1, '&:hover': { bgcolor: 'rgba(25,118,210,0.06)' },
  '&.Mui-focusVisible': { outline: '3px solid', outlineColor: 'primary.main', outlineOffset: '-2px' }, ...(isSelected && { bgcolor: '#EBF5FF' }),
})

/** A point: its badge as on the map; selected also what can be done with it. */
function PointRow({ id, name, isSelected, onSelect, onMoveToCentre, onDelete, onAiming }: Props & { id: string; name: string; isSelected: boolean }) {
  const { t } = useTexts()
  const aims = { onFocus: () => onAiming(true), onBlur: () => onAiming(false), onMouseEnter: () => onAiming(true), onMouseLeave: () => onAiming(false) }
  return (
    <>
      <ButtonBase id={rowId('point', id)} aria-expanded={isSelected} onClick={() => onSelect('point', id)} sx={{ ...rowSx(isSelected), minHeight: 32, [TOUCH]: { minHeight: FINGER_PX } }}>
        <Box component="span" sx={{ px: 1, py: '1px', borderRadius: '14px', border: '2px solid #1565c0', bgcolor: isSelected ? '#1565c0' : '#fff', color: isSelected ? '#fff' : '#0d47a1', font: '700 12px Inter, Roboto, Arial, sans-serif', maxWidth: '100%', overflowWrap: 'anywhere', display: 'inline-flex', alignItems: 'center', gap: '3px', '& svg': { fontSize: 14, ml: '-3px' } }}><PlaceIcon />{name}</Box>
      </ButtonBase>
      {isSelected && (
        <Stack direction="row" useFlexGap sx={{ flexWrap: 'wrap', gap: 1, pl: 1, py: 0.5 }}>
          <Button size="small" variant="outlined" sx={smallSx} startIcon={<FilterCenterFocusIcon />} onClick={() => onMoveToCentre(id)} {...aims}>{t('point.move')}</Button>
          <Button size="small" variant="outlined" color="error" sx={smallSx} startIcon={<DeleteIcon />} title="Delete" onClick={() => onDelete(id)}>{t('point.delete')}</Button>
        </Stack>
      )}
    </>
  )
}

/** A leg: what it goes along, its length, what is wrong with it; selected also its ways. */
function LegRow(props: Props & { index: number; id: string; /** Of all points of the course, as they are shown. */ names: readonly string[]; isSelected: boolean }) {
  const { speed, index, id, names, isSelected, drawing, legs, note, offers, onSelect, onInsert, onScenic, onKeepStraight } = props
  const texts = useTexts(), { t, lengths } = texts, { discipline } = useCompetitionKind()
  const from = names[index], to = names[index + 1]
  const leg = drawing.legs[index], { lengthM, areas, isOutside, breaches, near } = legs[index], look = LOOK[leg.along]
  const isOpen = leg.state !== 'done', heading = headingOf(leg)
  return (
    <Box sx={{ ml: 2, pl: 0.5, borderLeft: '4px solid', borderColor: isOpen ? 'grey.400' : look.color, bgcolor: isSelected ? '#F5FAFF' : undefined }}>
      <ButtonBase id={rowId('leg', id)} aria-expanded={isSelected} onClick={() => onSelect('leg', id)} sx={{ ...rowSx(isSelected), py: 0.5, minHeight: 44 }}>
        <Box component="span" sx={{ display: 'flex', color: isOpen ? 'grey.600' : look.color }}>{look.icon}</Box>
        <Box component="span" sx={{ flex: 1, minWidth: 0 }}>
          <Typography component="span" variant="body2" sx={{ display: 'block', fontWeight: 700, color: 'text.primary', lineHeight: 1.3, overflowWrap: 'anywhere' }}>{t('leg.name', { from, to })}</Typography>
          <Typography component="span" variant="caption" sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', columnGap: 0.75, color: 'text.secondary', '& svg': { fontSize: 15 } }}>
            {t(`along.${leg.along}`)}
            {heading !== null && <Fact icon={<ExploreIcon />}>{t('leg.heading', { degrees: String(heading).padStart(3, '0') })}</Fact>}
            {speed !== null && !isOpen && <Time value={clock(secondsFor(lengthM, speed, discipline))} />}
            {leg.scenic && <Fact icon={<LayersClearIcon />}>{t('leg.scenic')}</Fact>}
          </Typography>
        </Box>
        <Typography component="span" variant="caption" sx={{ flexShrink: 0, textAlign: 'right', color: 'text.primary', whiteSpace: 'nowrap' }}>{lengths(lengthM).map((length, i) => <Fragment key={length}>{i > 0 && <br />}{length}</Fragment>)}</Typography>
      </ButtonBase>
      <Box sx={{ px: 0.75 }}>
        {isOpen && <Line icon={REASON_ICON[leg.state]} color={leg.state === 'searching' ? 'text.secondary' : 'warning.dark'}>{reasonOf(leg, { from, to }, near, texts)}</Line>}
        {isSelected && (
          <>
            <Offers {...offers} leg={leg} from={from} to={to} onChoose={props.onChoose} onHint={props.onHint} onRetry={props.onRetry} />
            {note && (
              <Stack direction="row" useFlexGap sx={{ flexWrap: 'wrap', alignItems: 'center', columnGap: 1 }}>
                <Line icon={<InfoOutlinedIcon />} color="info.dark">{note.text}</Line>
                {note.canTakeBack && <Button size="small" startIcon={<UndoIcon />} title={shownKeys('Ctrl+Z')} onClick={props.onUndo} sx={{ px: 1.25, minWidth: 0 }}>{t('bar.undo')}</Button>}
              </Stack>
            )}
            {offers.lines && leg.along !== 'straight' && leg.along !== 'own' && (
              <JumpNotice along={leg.along} lines={offers.lines} onMove={props.onMoveOnto} onHintMove={props.onHintMove} onStraight={() => onKeepStraight(index)} />
            )}
            {offers.lines && (
              <LineMoves key={id} leg={leg} names={{ from, to }} lines={offers.lines} hasWay={offers.offers.some(({ along }) => along !== 'straight')} onMove={props.onMoveOnto} onHintMove={props.onHintMove} />
            )}
            <Stack direction="row" useFlexGap sx={{ flexWrap: 'wrap', alignItems: 'center', columnGap: 1.5, py: 0.5 }}>
              <Button size="small" variant="outlined" sx={smallSx} startIcon={<AddLocationAltIcon />} onClick={onInsert}>{t('leg.insert')}</Button>
              {leg.state === 'lost'
                ? <Button size="small" startIcon={<HorizontalRuleIcon />} onClick={() => onKeepStraight(index)}>{t('leg.keepStraight')}</Button>
                : (
                  <FormControlLabel
                    sx={switchSx}
                    control={<Switch size="small" checked={leg.scenic} onChange={(_event, checked) => onScenic(checked)} />}
                    label={<><LayersClearIcon fontSize="small" />{t('leg.scenic')}</>}
                  />
                )}
            </Stack>
          </>
        )}
        <Breaches breaches={breaches} names={names} onShowTwice={props.onShowTwice} />
        <LegAreas areas={areas} isWhole={isSelected} />
        {isOutside && <Line icon={<PublicOffIcon />} color="warning.dark">{t('leg.airspaceAbroad')}</Line>}
      </Box>
    </Box>
  )
}

/** The ways a leg can go, each with its length; the chosen one is filled with its colour. */
function Offers({ offers, state, leg, from, to, onChoose, onHint, onRetry }: Omit<OffersView, 'lines'> & { onHint: Props['onHint']; leg: CourseDrawing['legs'][number]; from: string; to: string; onChoose: (offer: Offer) => void; onRetry?: () => void }) {
  const { t, km } = useTexts()
  const chosen = leg.state === 'done' ? offers.find(({ along }) => along === leg.along) : undefined
  return (
    <>
      <Stack direction="row" useFlexGap role="group" aria-label={t('leg.offersLabel', { from, to })} sx={{ flexWrap: 'wrap', gap: 0.75, py: 0.5 }}>
        {offers.map((offer) => {
          const { icon, color } = LOOK[offer.along], isOn = offer === chosen
          return (
            <Chip
              key={offer.along} icon={icon} label={`${t(`along.${offer.along}`)} ${km(offer.lengthM)}`} aria-pressed={isOn} onClick={() => onChoose(offer)}
              {...hinting(() => onHint(offer.along), () => onHint(null))}
              variant={isOn ? 'filled' : 'outlined'}
              sx={{
                fontWeight: 600, borderColor: color, color: isOn ? '#fff' : color, bgcolor: isOn ? color : '#fff', '& .MuiChip-icon': { color: 'inherit' },
                '&&:hover, &&:focus-visible': { bgcolor: isOn ? color : `${color}22` }, '&&:focus-visible': { outline: '3px solid', outlineColor: 'primary.main', outlineOffset: '1px' }, [TOUCH]: { height: FINGER_PX, borderRadius: '22px', fontSize: 12.5, '& .MuiChip-icon': { fontSize: 19, ml: '6px', mr: '-6px' }, '& .MuiChip-label': { px: 1 } },
              }}
            />
          )
        })}
        {state === 'searching' && <Chip icon={<CircularProgress size={16} />} label={t('leg.offering')} variant="outlined" />}
      </Stack>
      {state === 'abroad' && <Line icon={<PublicOffIcon />} color="text.secondary">{t('leg.abroad')}</Line>}
      {state === 'failed' && (
        <Alert severity="warning" icon={<CloudOffIcon fontSize="small" />} sx={{ py: 0, my: 0.5 }} action={onRetry && <Button size="small" color="inherit" startIcon={<RefreshIcon />} onClick={onRetry}>{t('data.retry')}</Button>}>{t('leg.noData')}</Alert>
      )}
    </>
  )
}
