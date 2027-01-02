import { Fragment, useMemo, type ReactElement, type ReactNode } from 'react'
import { Box, Button, Stack } from '@mui/material'
import BookmarksIcon from '@mui/icons-material/BookmarksOutlined'
import CompareArrowsIcon from '@mui/icons-material/CompareArrows'
import FlightIcon from '@mui/icons-material/Flight'
import FolderOpenIcon from '@mui/icons-material/FolderOpen'
import FormatListNumberedIcon from '@mui/icons-material/FormatListNumbered'
import GavelIcon from '@mui/icons-material/Gavel'
import PhotoLibraryIcon from '@mui/icons-material/PhotoLibrary'
import RestoreIcon from '@mui/icons-material/Restore'
import StraightenIcon from '@mui/icons-material/Straighten'
import type { DisciplineConfig } from '@airq/shared-route-core'
import { pointNames, type Airspace, type CourseDrawing } from '@airq/shared-route-network'
import { useCompetitionKind } from '../../contexts/competitionKind'
import { readableName } from '../airspace/inactive'
import type { PlacedPhoto } from '../courseFeatures'
import { useTexts, type DrawingTexts } from '../texts'
import { articleOf, tell } from '../wording'
import { differingLegs, factsOf, onlyIn, shortName, type Facts, type Span } from './facts'
import { PanelFrame } from './PanelFrame'
import { useOutsidePhotos } from './useOutsidePhotos'

interface Props {
  /** The drawing on screen and the name of its variant, null for none. */
  drawing: CourseDrawing
  name: string | null
  /** The one it is compared with. */
  other: { readonly name: string; readonly drawing: CourseDrawing; readonly isUsed: boolean }
  /** It is the variant on screen itself, as it was saved. */
  isSaved: boolean
  /** Null while the airspaces are not known. */
  areas: readonly Airspace[] | null
  photos: readonly PlacedPhoto[]
  config: DisciplineConfig
  onOpen: () => void
  onAnother: () => void
  onClose: () => void
}

/** The line of one side as it is on the map: full and dashed. */
const Swatch = ({ isDashed }: { isDashed?: boolean }) => (
  <Box component="span" aria-hidden sx={{ display: 'block', width: 30, height: 0, borderTop: '4px solid', borderColor: '#37474F', my: 0.75, ...(isDashed && { borderTop: '4px dashed', borderColor: '#757575' }) }} />
)
const Small = ({ children }: { children: ReactNode }) => <Box component="span" sx={{ display: 'block', fontSize: 12, color: 'text.secondary', overflowWrap: 'anywhere' }}>{children}</Box>

const Row = ({ icon, title, sides }: { icon: ReactElement; title: string; sides: readonly [ReactNode, ReactNode] }) => (
  <tr>
    <th scope="row"><Box component="span" sx={{ display: 'flex', alignItems: 'center', gap: 0.5, '& svg': { fontSize: 18 } }}>{icon}{title}</Box></th>
    <td>{sides[0]}</td><td>{sides[1]}</td>
  </tr>
)

const spansText = (spans: readonly Span[], { t, pointName }: DrawingTexts) => spans.map(({ from, to }) => t('leg.name', { from: pointName(from), to: pointName(to) })).join(', ')

/** What breaks the rules of one side, each kind of breach in words once. */
function Rules({ facts, drawing, texts }: { facts: Facts; drawing: CourseDrawing; texts: DrawingTexts }) {
  const { t, count } = texts
  if (!facts.hasRules) return t('compare.off')
  if (!facts.breaches) return t('compare.unfinished')
  if (!facts.breaches.length) return <Box component="span" sx={{ color: 'success.dark' }}>{t('compare.kept')}</Box>
  const names = pointNames(drawing).map(texts.pointName)
  /** The sentences, each once, with its place in the rules. */
  const said = [...new Map(facts.breaches.map((breach) => [tell(breach, names, texts), articleOf(breach, texts)]))]
  return (
    <Box component="span" sx={{ color: 'error.dark' }}>
      <b>{count('breaches', facts.breaches.length)}</b>
      <Box component="span" sx={{ display: 'block', fontSize: 12 }}>{said.slice(0, SAID).map(([text, article], i) => (
          <Fragment key={text}>{i > 0 && ' · '}{text}{article && <Box component="span" sx={{ fontSize: 10.5, color: 'text.secondary', whiteSpace: 'nowrap' }}> {article}</Box>}</Fragment>
        ))}{facts.breaches.length > SAID && ' …'}</Box>
    </Box>
  )
}
/** So many breaches are said, the rest is in the list of the course. */
const SAID = 3

/** The course on screen beside another variant: what is longer, other, against the rules, and where the photos stay outside. */
export function ComparePanel({ drawing, name, other, isSaved, areas, photos, config, onOpen, onAnother, onClose }: Props) {
  const texts = useTexts(), { t, lengths, addedKm } = texts, kind = useCompetitionKind()
  const both = useMemo(() => [drawing, other.drawing] as const, [drawing, other.drawing])
  const [mine, theirs] = useMemo(() => both.map((one) => factsOf(one, areas, kind)), [both, areas, kind])
  const [myLegs, theirLegs] = useMemo(() => [differingLegs(both[0], both[1]), differingLegs(both[1], both[0])], [both])
  const measured = useMemo(() => photos.filter(({ isMeasured }) => isMeasured), [photos])
  const outside = useOutsidePhotos(both, measured, config)
  const differenceM = mine.lengthM - theirs.lengthM, [myLength, ...inMiles] = lengths(mine.lengthM)
  const legs = (facts: Facts, spans: readonly Span[]) => <>{facts.legs}<Small>{spans.length ? t('compare.differs', { legs: spansText(spans, texts) }) : t('compare.sameLegs')}</Small></>
  const areasOf = (facts: Facts, than: Facts) => {
    if (!facts.areas || !than.areas) return t('compare.unknown')
    const only = onlyIn(facts.areas, than.areas)
    return <>{facts.areas.length}{only.length > 0 && <Small>{t('compare.only', { names: only.map((name) => readableName(name, texts)).join(', ') })}</Small>}</>
  }
  const photosOf = (side: 0 | 1) => {
    if (!measured.length) return t('compare.noPhotos')
    if (!outside) return <Box component="span" sx={{ color: 'text.secondary' }}>{t('compare.counting')}</Box>
    const number = outside[side]
    return number === null ? t('compare.unknown') : number
      ? <Box component="span" sx={{ color: 'warning.dark', fontWeight: 600 }}>{t('compare.outside', { count: number, all: measured.length })}</Box>
      : t('compare.inside', { all: measured.length })
  }
  return (
    <PanelFrame
      icon={<CompareArrowsIcon />} title={t('compare.title')} closeLabel={t('compare.close')} onClose={onClose}
      foot={(
        <Stack direction="row" useFlexGap sx={{ flexWrap: 'wrap', gap: 1 }}>
          <Button size="small" variant="contained" startIcon={isSaved ? <RestoreIcon /> : <FolderOpenIcon />} aria-label={isSaved ? undefined : t('variant.openNamed', { name: other.name })} onClick={onOpen}>{isSaved ? t('variant.revert') : t('variant.openNamed', { name: shortName(other.name) })}</Button>
          <Button size="small" variant="outlined" color="inherit" startIcon={<BookmarksIcon />} onClick={onAnother} sx={{ borderColor: 'grey.400' }}>{t('compare.another')}</Button>
        </Stack>
      )}
    >
      <Box
        component="table" aria-label={t('compare.table', { name: other.name })}
        sx={{
          width: '100%', tableLayout: 'fixed', borderCollapse: 'collapse', fontSize: 13.5, color: 'text.primary',
          '& th, & td': { textAlign: 'left', verticalAlign: 'top', px: 0.5, py: 0.75, borderBottom: 1, borderColor: 'grey.200' },
          '& th': { fontWeight: 600, color: 'text.secondary', fontSize: 12.5 }, '& td': { overflowWrap: 'anywhere' },
        }}
      >
        <colgroup><Box component="col" sx={{ width: 92 }} /><col /><col /></colgroup>
        <thead>
          <tr>
            <Box component="th" scope="col" sx={{ '& span': { position: 'absolute', clipPath: 'inset(50%)', width: 1, height: 1, overflow: 'hidden' } }}><span>{t('compare.what')}</span></Box>
            <Box component="th" scope="col" sx={{ overflowWrap: 'anywhere' }}><Swatch />{name ?? t('compare.unnamed')}<Small>{t('compare.onScreen')}</Small></Box>
            <Box component="th" scope="col" sx={{ overflowWrap: 'anywhere' }}><Swatch isDashed />{other.name}{(isSaved || other.isUsed) && <Small>{t(isSaved ? 'compare.saved' : 'compare.used')}</Small>}</Box>
          </tr>
        </thead>
        <tbody>
          <Row icon={<StraightenIcon />} title={t('compare.length')} sides={[
            <><b>{myLength}</b>{inMiles.map((length) => ` · ${length}`)}{Math.abs(differenceM) >= texts.leastM && <Small>{addedKm(differenceM)}</Small>}</>,
            texts.length(theirs.lengthM),
          ]} />
          <Row icon={<FormatListNumberedIcon />} title={t('compare.legs')} sides={[legs(mine, myLegs), legs(theirs, theirLegs)]} />
          <Row icon={<GavelIcon />} title={t('compare.rules')} sides={[<Rules facts={mine} drawing={drawing} texts={texts} />, <Rules facts={theirs} drawing={other.drawing} texts={texts} />]} />
          <Row icon={<FlightIcon />} title={t('compare.areas')} sides={[areasOf(mine, theirs), areasOf(theirs, mine)]} />
          <Row icon={<PhotoLibraryIcon />} title={t('compare.photos')} sides={[photosOf(0), photosOf(1)]} />
        </tbody>
      </Box>
    </PanelFrame>
  )
}
