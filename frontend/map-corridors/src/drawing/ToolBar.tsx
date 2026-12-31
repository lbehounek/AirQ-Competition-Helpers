import type { ComponentProps, ReactElement, ReactNode } from 'react'
import { Box, ButtonBase } from '@mui/material'
import { useTexts } from './texts'
import { FINGER_PX, NARROW, TOUCH, WIDE } from './layout'

interface ToolProps extends Omit<ComponentProps<typeof ButtonBase>, 'children'> {
  icon: ReactElement
  label: string
  /** The rest of the name, for which only a wide bar has room; everybody else gets it by `aria-label`. */
  detail?: string
  /** The tool is on now. */
  isOn?: boolean
  /** The one thing the screen leads to. */
  isMain?: boolean
  /** Where the tour points at it. */
  'data-tour'?: string
}

/**
 * One tool with its icon and name; on a phone the name is under the icon. A tool that cannot
 * be used now is marked by `aria-disabled` when it still has something to say, and by
 * `disabled` when it has not.
 */
export function Tool({ icon, label, detail, isOn, isMain, ...button }: ToolProps) {
  const isOff = button['aria-disabled'] === true
  return (
    <ButtonBase
      aria-label={detail && label + detail} {...button}
      sx={{
        // As wide as its longest word at least: with equal parts "Navrhnout" would not fit 320 px at a size that can be read.
        flex: '1 1 auto', width: 'min-content', minWidth: 0, minHeight: 46, px: 0.25, py: 0.5, borderRadius: 1, flexDirection: 'column', gap: '2px', textAlign: 'center',
        fontSize: 12, fontWeight: 600, lineHeight: 1.1, color: 'text.primary', border: 1, borderColor: 'transparent',
        '& svg': { fontSize: 21 }, '&:hover': { bgcolor: 'rgba(25,118,210,0.08)' },
        '&.Mui-focusVisible': { outline: '3px solid', outlineColor: 'primary.dark', outlineOffset: '-1px' },
        // It still says what it is for when the mouse stops over it.
        '&.Mui-disabled': { color: 'grey.400', pointerEvents: 'auto', cursor: 'default', '&:hover': { bgcolor: 'transparent' } },
        ...(isOn && { bgcolor: '#EBF5FF', color: 'primary.dark', borderColor: 'primary.main' }),
        ...(isMain && { bgcolor: 'primary.main', color: '#fff', '&:hover': { bgcolor: 'primary.dark' } }),
        ...(isMain && isOff && { bgcolor: 'grey.200', color: 'grey.700', '&:hover': { bgcolor: 'grey.300' } }),
        [WIDE]: { flex: '0 0 auto', width: 'auto', flexDirection: 'row', gap: 0.75, minHeight: 38, px: 1.25, fontSize: 13.5, [TOUCH]: { minHeight: FINGER_PX } },
        // The first row of a phone has two buttons only, so they can be ordinary ones. In the
        // second six have to fit 320 px, the shortest of them still wide enough for a finger.
        [NARROW]: {
          px: 0, ...((isMain || button.name === 'close') && { width: 'auto', flexDirection: 'row', gap: 0.75, minHeight: 36, px: 1.5, fontSize: 14, flex: isMain ? 1 : '0 0 auto' }),
          [TOUCH]: { minHeight: FINGER_PX, minWidth: FINGER_PX },
        },
      }}
    >
      {icon}<span>{label}{detail && <Box component="span" sx={{ display: 'none', [WIDE]: { display: 'inline' } }}>{detail}</Box>}</span>
    </ButtonBase>
  )
}

/** The row of tools over the map. `ends` are the ways out: using the course, and closing. */
export function ToolBar({ ends, children }: { ends: ReactNode; children: ReactNode }) {
  const { t } = useTexts()
  return (
    <Box
      role="toolbar" aria-label={t('bar.label')}
      sx={{ flexShrink: 0, display: 'flex', alignItems: 'stretch', gap: 0.5, px: 1, py: 0.5, bgcolor: '#fff', borderBottom: 1, borderColor: 'grey.300', zIndex: 3, [NARROW]: { flexWrap: 'wrap', px: 0.5 } }}
    >
      <Box sx={{ display: 'flex', gap: 0.5, flex: '6 1 0', minWidth: 0, [WIDE]: { flex: 1 }, [NARROW]: { flex: '1 0 100%', gap: 0 } }}>{children}</Box>
      <Box sx={{ display: 'flex', gap: 0.5, flex: '2.4 1 0', minWidth: 0, [WIDE]: { flex: '0 0 auto' }, [NARROW]: { order: -1, flex: '1 0 100%' } }}>{ends}</Box>
    </Box>
  )
}
