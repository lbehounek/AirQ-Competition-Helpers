import { useId, useState } from 'react'
import { Box, Button, Stack } from '@mui/material'
import ExpandLessIcon from '@mui/icons-material/ExpandLess'
import ExpandMoreIcon from '@mui/icons-material/ExpandMore'
import HorizontalRuleIcon from '@mui/icons-material/HorizontalRule'
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined'
import WarningAmberIcon from '@mui/icons-material/WarningAmber'
import WrongLocationIcon from '@mui/icons-material/WrongLocation'
import type { DrawnLeg, Followed } from '@airq/shared-route-network'
import { hinting } from './hinting'
import { FINGER_PX, TOUCH } from './layout'
import { Line } from './Line'
import { LOOK } from './look'
import type { LegJumps, LegLines, LineMove } from './ontoLine'
import { useTexts } from './texts'
import { jumpText, lossText, moveText, noWayText, offText, type LegNames } from './wording'

/**
 * So many steps are seen at once under a leg that can only go straight. With their reasons they
 * are as high as the leg itself. One more is shown as well: the button hiding it is as high.
 */
const SEEN = 2

/** What the panel knows about the lines near the selected leg. */
export interface LinesView extends LegLines {
  /** The leg comes to its line straight over this far, as older versions let it; null when it does not. */
  readonly jumps: LegJumps | null
  /** The step onto the line the leg already goes along, or was to go along. Null when there is none. */
  readonly own: LineMove | null
}

interface Handlers {
  onMove: (move: LineMove) => void
  /** A step is pointed at, so that the map shows where the points would go; null when no more. */
  onHintMove: (move: LineMove | null) => void
}

/** A button that puts points onto a line. What a neighbouring leg loses by it stands under it, not in a tooltip: a finger sees none. */
function MoveButton({ move, onMove, onHintMove }: Handlers & { move: LineMove }) {
  const texts = useTexts(), id = useId(), { icon, color } = LOOK[move.points.length > 1 ? move.along : move.points[0].onto]
  return (
    <Box>
      <Button
        size="small" variant="outlined" startIcon={icon} aria-describedby={move.loses.length ? id : undefined} onClick={() => onMove(move)}
        {...hinting(() => onHintMove(move), () => onHintMove(null))}
        sx={{ justifyContent: 'flex-start', textAlign: 'left', minHeight: 34, py: 0.5, px: 1.25, fontSize: 13, lineHeight: 1.25, color, borderColor: color, '&:hover': { borderColor: color, bgcolor: `${color}14` }, [TOUCH]: { minHeight: FINGER_PX } }}
      >
        {moveText(move, texts)}
      </Button>
      {move.loses.length > 0 && (
        <Box id={id}>{move.loses.map((loss) => <Line key={loss.from} icon={<WarningAmberIcon />} color="warning.dark">{lossText(loss, texts)}</Line>)}</Box>
      )}
    </Box>
  )
}

/** Steps that move the same points, the nearest first. */
const groupsOf = (moves: readonly LineMove[]): LineMove[][] => {
  const groups = new Map<string, LineMove[]>()
  for (const move of moves) {
    const key = move.points.map(({ id }) => id).join()
    groups.set(key, [...(groups.get(key) ?? []), move])
  }
  return [...groups.values()]
}

interface Props extends Handlers {
  leg: DrawnLeg
  names: LegNames
  lines: LinesView
  /** The leg can already go some other way than straight. Then the steps are only behind a button. */
  hasWay: boolean
}

/** Why the leg cannot go along more, and the steps that would let it. Give it the leg as its key, or what was unfolded for one would be for all. */
export function LineMoves({ leg, names, lines: { moves, noWay, nothingAt, own }, hasWay, onMove, onHintMove }: Props) {
  const texts = useTexts(), { t } = texts
  const [isOpen, setOpen] = useState(false)
  // What the leg was to go along comes first, and why it does not is written above already.
  const lostAlong = leg.state === 'lost' ? leg.along : null
  const first = lostAlong && own ? [own] : [], all = [...first, ...moves.filter(({ along }) => along !== lostAlong)]
  const seen = isOpen ? all : all.slice(0, hasWay ? first.length : all.length === SEEN + 1 ? all.length : SEEN), hidden = all.length - seen.length
  const without = noWay.filter((along) => along !== lostAlong && (along !== 'lane' || (!hasWay && noWay.length === 1)))
  return (
    <>
      {without.length > 0 && <Line icon={<InfoOutlinedIcon />} color="text.secondary">{noWayText(without, texts)}</Line>}
      {groupsOf(seen).map((group) => {
        const kinds = group.map(({ along }) => along).filter((along) => along !== lostAlong)
        const [{ leg: start, points }] = group
        return (
          <Box key={points.map(({ id }) => id).join()} sx={{ my: 0.5 }}>
            {kinds.length > 0 && <Line icon={<WrongLocationIcon />} color="text.secondary">{offText(points.map(({ id }) => (id === start ? 'from' : 'to')), kinds, names, texts)}</Line>}
            <Stack spacing={0.75} sx={{ alignItems: 'flex-start' }}>{group.map((move) => <MoveButton key={move.along} move={move} onMove={onMove} onHintMove={onHintMove} />)}</Stack>
          </Box>
        )
      })}
      {(hidden > 0 || isOpen) && (
        <Button size="small" startIcon={isOpen ? <ExpandLessIcon /> : <ExpandMoreIcon />} aria-expanded={isOpen} onClick={() => setOpen(!isOpen)} sx={{ px: 1.25, minWidth: 0 }}>
          {isOpen ? t('move.less') : t(hasWay || !seen.length ? 'move.elsewhere' : 'move.more', { count: hidden })}
        </Button>
      )}
      {!all.length && !noWay.length && !hasWay && (
        <Line icon={<InfoOutlinedIcon />} color="text.secondary">{nothingAt.length ? t('move.nothingAt', { name: names[nothingAt[0]] }) : t('move.nothingShared')}</Line>
      )}
    </>
  )
}

/** That a leg found by an older version comes to its line over a straight piece, and what can be done about it. */
export function JumpNotice({ along, lines: { jumps, own }, onMove, onHintMove, onStraight }: Handlers & { along: Followed; lines: LinesView; onStraight: () => void }) {
  const texts = useTexts()
  return jumps && (
    <Box sx={{ my: 0.5 }}>
      <Line icon={<WrongLocationIcon />} color="warning.dark">{jumpText(jumps, along, texts)}</Line>
      <Stack spacing={0.75} sx={{ alignItems: 'flex-start' }}>
        {own && <MoveButton move={own} onMove={onMove} onHintMove={onHintMove} />}
        <Button size="small" startIcon={<HorizontalRuleIcon />} onClick={onStraight} sx={{ px: 1.25 }}>{texts.t('leg.allStraight')}</Button>
      </Stack>
    </Box>
  )
}
