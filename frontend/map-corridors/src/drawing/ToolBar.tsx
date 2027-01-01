import type { ComponentProps, ReactElement, ReactNode } from 'react'
import { Box, ButtonBase } from '@mui/material'
import { useTexts } from './texts'
import { CRAMPED, FINGER_PX, NARROW, TOUCH, WIDE } from './layout'

interface ToolProps extends Omit<ComponentProps<typeof ButtonBase>, 'children'> {
  icon: ReactElement
  label: string
  /** The rest of the name, for which only a wide bar has room; everybody else gets it by `aria-label`. */
  detail?: string
  /** A second line under the name, for which only a wide bar has room. `aria-label` has to say it to everybody else. */
  note?: string
  /** The tool is on now. */
  isOn?: boolean
  /** The one thing the screen leads to. */
  isMain?: boolean
  /** Where the tour points at it. */
  'data-tour'?: string
}

/** A tool that cannot be used now. Grey, but still read without an effort: 4.8 to 1 on white (2027-01-01: it was 2.3 and nobody saw there was a way back). */
const IDLE = '#6B7280'

/**
 * One tool with its icon and name; on a phone the name is under the icon. A tool that cannot
 * be used now is marked by `aria-disabled` when it still has something to say, and by
 * `disabled` when it has not.
 */
export function Tool({ icon, label, detail, note, isOn, isMain, ...button }: ToolProps) {
  const isOff = button['aria-disabled'] === true
  return (
    <ButtonBase
      aria-label={detail && label + detail} {...button}
      sx={{
        // As wide as its longest word at least: with equal parts "Přidávat" would not fit 320 px at a size that can be read.
        flex: '1 1 auto', width: 'min-content', minWidth: 0, minHeight: 46, px: 0.25, py: 0.5, borderRadius: 1, flexDirection: 'column', gap: '2px', textAlign: 'center',
        fontSize: 12, fontWeight: 600, lineHeight: 1.1, color: 'text.primary', border: 1, borderColor: 'transparent',
        '& svg': { fontSize: 21 }, '&:hover': { bgcolor: 'rgba(25,118,210,0.08)' },
        '&.Mui-focusVisible': { outline: '3px solid', outlineColor: 'primary.dark', outlineOffset: '-1px' },
        // It still says what it is for when the mouse stops over it.
        '&.Mui-disabled': { color: IDLE, pointerEvents: 'auto', cursor: 'default', '&:hover': { bgcolor: 'transparent' } },
        ...(isOn && { bgcolor: '#EBF5FF', color: 'primary.dark', borderColor: 'primary.main' }),
        ...(isMain && { bgcolor: 'primary.main', color: '#fff', '&:hover': { bgcolor: 'primary.dark' } }),
        ...(isMain && isOff && { bgcolor: 'grey.200', color: 'grey.700', '&:hover': { bgcolor: 'grey.300' } }),
        // "Zpět" alone would be 29 px wide on a phone held sideways.
        [TOUCH]: { minWidth: 38 },
        // The ones with a note share what the others leave, so they do not move when the note changes.
        [WIDE]: { flex: '0 0 auto', width: 'auto', flexDirection: 'row', gap: 0.75, minHeight: 38, px: 1.25, fontSize: 13.5, ...(note && { flex: '0 1 164px', minWidth: 88, justifyContent: 'flex-start' }), [TOUCH]: { minHeight: FINGER_PX } },
        // The first row of a phone has two buttons only, so they can be ordinary ones. In the
        // second six have to fit 320 px, the shortest of them still wide enough for a finger.
        [NARROW]: {
          px: 0, ...((isMain || button.name === 'close') && { width: 'auto', flexDirection: 'row', gap: 0.75, minHeight: 36, px: 1.5, fontSize: 14, flex: isMain ? 1 : '0 0 auto' }),
          [TOUCH]: { minHeight: FINGER_PX, minWidth: FINGER_PX },
        },
      }}
    >
      {icon}
      <Box component="span" sx={{ minWidth: 0, ...(note && { [WIDE]: { textAlign: 'left' } }) }}>
        {label}{detail && <Box component="span" sx={{ display: 'none', [WIDE]: { display: 'inline' } }}>{detail}</Box>}
        {note && <Box component="span" sx={{ display: 'none', [WIDE]: { display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', textAlign: 'left', fontSize: 11, fontWeight: 400, lineHeight: 1.25, color: IDLE } }}>{note}</Box>}
      </Box>
    </ButtonBase>
  )
}

/**
 * The row of tools over the map. `first` is saving, where every program has it; `ends` are the
 * ways out: using the course, and closing. On a phone the two share the first row and the tools
 * have one of their own.
 */
export function ToolBar({ first, ends, children }: { first?: ReactNode; ends: ReactNode; children: ReactNode }) {
  const { t } = useTexts()
  return (
    <Box
      role="toolbar" aria-label={t('bar.label')}
      sx={{ flexShrink: 0, display: 'flex', alignItems: 'stretch', gap: 0.5, px: 1, py: 0.5, bgcolor: '#fff', borderBottom: 1, borderColor: 'grey.300', zIndex: 3, [CRAMPED]: { px: 0.5 }, [NARROW]: { flexWrap: 'wrap' } }}
    >
      {first}
      <Box sx={{ display: 'flex', gap: 0.5, flex: '6 1 0', minWidth: 0, [WIDE]: { flex: 1 }, [NARROW]: { order: 1, flex: '1 0 100%', gap: 0 } }}>{children}</Box>
      <Box sx={{ display: 'flex', gap: 0.5, flex: '2.4 1 0', minWidth: 0, [WIDE]: { flex: '0 0 auto' }, [NARROW]: { flex: '1 1 0' } }}>{ends}</Box>
    </Box>
  )
}
