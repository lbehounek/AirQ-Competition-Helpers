import { useId, useRef, useState, type ReactElement } from 'react'
import { Box, Button, ButtonBase, CircularProgress, Drawer, IconButton, Popover, Typography } from '@mui/material'
import { Check, CheckBox, CheckBoxOutlineBlank, Close, MoreHoriz } from '@mui/icons-material'
import { useI18n } from '../../contexts/I18nContext'
import { TOUCH_PX, useSmallScreen } from '../deviceShape'
import { TOOL_BUTTON } from '../toolButton'

/** One tool in the sheet, in whole words. */
export interface MoreTool {
  id: string
  icon: ReactElement
  label: string
  onClick: () => void
  disabled?: boolean
  /** It is working: the sheet waits with it, and closes when it is done. */
  isBusy?: boolean
  /** One of several, and this one holds now. */
  isChosen?: boolean
  /** Something that is on or off. */
  isOn?: boolean
  /** The sheet does not close with the press: the change is to be seen here, or it takes many seconds. */
  staysOpen?: boolean
}
export interface ToolGroup { id: string; title: string; tools: readonly MoreTool[] }

/**
 * "More": the tools that the row has no room for. On a phone it is a sheet from the bottom, on
 * a computer a window under the button. They used to be at the far end of a row that scrolled
 * sideways, two or three swipes away (2026-12-31).
 */
export function MoreTools({ groups, measured = groups, hasResults, isWordless }: {
  /** What is in it; nothing when all of the tools are in the row. */
  groups: readonly ToolGroup[]
  /** What would be in it while the row is being measured. Only the button follows it, which is a part of the row. */
  measured?: readonly ToolGroup[]
  /** The finished outputs are in here, which the tour speaks about. */
  hasResults: boolean
  /** Not even the word on the button has room. */
  isWordless: boolean
}) {
  const { t } = useI18n()
  const isSmall = useSmallScreen()
  const title = useId()
  const button = useRef<HTMLButtonElement>(null)
  const [isOpen, setOpen] = useState(false)
  const close = () => setOpen(false)
  const busy = busyIn(measured), name = busy ? busy.label : t('app.more.title')
  const isBusy = busyIn(groups) !== undefined, [wasBusy, setWasBusy] = useState(isBusy)
  if (isBusy !== wasBusy) {
    setWasBusy(isBusy)
    // What it has to say is in a message under the sheet, or in a window of the system.
    if (!isBusy) setOpen(false)
  }
  // A wider window has taken everything back into the row.
  if (isOpen && groups.length === 0) setOpen(false)

  const content = (
    <Box sx={{ pb: 'max(8px, env(safe-area-inset-bottom))' }}>
      <Box sx={{ position: 'sticky', top: 0, zIndex: 1, bgcolor: '#fff', display: 'flex', alignItems: 'center', gap: 1, pl: 2, pr: 0.5, minHeight: TOUCH_PX + 4 }}>
        <Typography id={title} component="h2" sx={{ flex: 1, fontSize: 16, fontWeight: 600, color: 'text.primary' }}>{t('app.more.title')}</Typography>
        <IconButton autoFocus aria-label={t('photo.preview.close')} title={t('photo.preview.close')} onClick={close} sx={{ width: TOUCH_PX, height: TOUCH_PX }}><Close /></IconButton>
      </Box>
      {groups.map((group) => (
        <Box key={group.id} role="group" aria-labelledby={`${title}-${group.id}`} sx={{ '& + &': { borderTop: '1px solid', borderColor: 'divider', mt: 0.5, pt: 0.5 } }}>
          <Typography id={`${title}-${group.id}`} component="h3" sx={{ px: 2, pt: 0.75, pb: 0.25, fontSize: 12.5, fontWeight: 600, color: 'text.secondary' }}>{group.title}</Typography>
          {group.tools.map((tool) => <ToolRow key={tool.id} tool={tool} onPress={() => { if (!tool.staysOpen) close(); tool.onClick() }} />)}
        </Box>
      ))}
    </Box>
  )
  const paper = { role: 'dialog', 'aria-labelledby': title, 'data-testid': 'more-tools' }
  return (
    <>
      {/* Hidden and not gone for a step of the measuring, or it would lose the focus, and the sheet could not give it back. */}
      {(groups.length > 0 || measured.length > 0) && <Button
        {...TOOL_BUTTON} ref={button} aria-label={name} title={isWordless ? name : undefined} aria-haspopup="dialog" aria-expanded={isOpen} onClick={() => setOpen(true)} data-testid="more-button"
        // The outputs are behind it, so the step of the tour about them points here.
        {...(hasResults && { 'data-tour': 'results' })}
        startIcon={busy ? <CircularProgress size={18} color="inherit" /> : <MoreHoriz />}
        sx={{ ...TOOL_BUTTON.sx, ...(hasResults && { ml: 'auto' }), ...(measured.length === 0 && { display: 'none' }), ...(isWordless && { minWidth: TOUCH_PX, '& .MuiButton-startIcon.MuiButton-startIcon': { m: 0 } }) }}
      >
        {!isWordless && name}
      </Button>}
      {isSmall ? (
        <Drawer anchor="bottom" open={isOpen} onClose={close} slotProps={{ paper: { ...paper, sx: { maxHeight: '88dvh', borderRadius: '16px 16px 0 0' } } as object }}>{content}</Drawer>
      ) : (
        <Popover
          open={isOpen} anchorEl={() => button.current!} onClose={close}
          anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }} transformOrigin={{ vertical: 'top', horizontal: 'right' }}
          slotProps={{ paper: { ...paper, sx: { width: 320, mt: 0.5 } } as object }}
        >
          {content}
        </Popover>
      )}
    </>
  )
}

/** The tool that is working now. */
const busyIn = (groups: readonly ToolGroup[]): MoreTool | undefined => groups.flatMap(({ tools }) => tools).find(({ isBusy }) => isBusy)

/** A row as high as a finger needs, with its icon, its whole name and what holds now. */
function ToolRow({ tool: { icon, label, disabled, isBusy, isChosen, isOn }, onPress }: { tool: MoreTool; onPress: () => void }) {
  const state = isOn === undefined ? { 'aria-pressed': isChosen } : { role: 'checkbox', 'aria-checked': isOn }
  return (
    <ButtonBase
      // Not `disabled` while it works: the focus would be lost.
      {...state} disabled={disabled} aria-disabled={isBusy} aria-busy={isBusy} onClick={isBusy ? undefined : onPress}
      sx={{
        display: 'flex', width: '100%', minHeight: TOUCH_PX, px: 2, py: 0.75, gap: 1.5, justifyContent: 'flex-start', textAlign: 'left', fontFamily: 'inherit', fontSize: 15, lineHeight: 1.3,
        color: isChosen ? 'primary.main' : 'text.primary', bgcolor: isChosen ? '#EBF5FF' : undefined,
        '&:hover': { bgcolor: isChosen ? '#EBF5FF' : 'action.hover' }, '&.Mui-focusVisible': { outline: '3px solid', outlineColor: 'primary.main', outlineOffset: '-3px' },
        '&.Mui-disabled': { opacity: 0.5 }, '& svg': { flexShrink: 0, fontSize: 22 },
      }}
    >
      {isBusy ? <CircularProgress size={22} color="inherit" /> : icon}
      <Box component="span" sx={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>{label}</Box>
      {isChosen && <Check />}
      {isOn !== undefined && (isOn ? <CheckBox color="primary" /> : <CheckBoxOutlineBlank />)}
    </ButtonBase>
  )
}
