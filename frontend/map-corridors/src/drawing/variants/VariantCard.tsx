import { useState, type ReactElement, type ReactNode } from 'react'
import { Box, Button, IconButton, ListItemIcon, Menu, MenuItem, Typography } from '@mui/material'
import CheckIcon from '@mui/icons-material/Check'
import CompareArrowsIcon from '@mui/icons-material/CompareArrows'
import ContentCopyIcon from '@mui/icons-material/ContentCopy'
import DeleteIcon from '@mui/icons-material/Delete'
import EditOutlinedIcon from '@mui/icons-material/EditOutlined'
import EditedIcon from '@mui/icons-material/FiberManualRecord'
import FolderOpenIcon from '@mui/icons-material/FolderOpen'
import MoreVertIcon from '@mui/icons-material/MoreVert'
import RestoreIcon from '@mui/icons-material/Restore'
import SaveIcon from '@mui/icons-material/Save'
import VisibilityIcon from '@mui/icons-material/Visibility'
import type { CourseVariant } from '@airq/shared-project-file/variants'
import { FINGER_PX, TOUCH } from '../layout'
import { useTexts } from '../texts'
import { FactLine } from './FactLine'
import type { Facts } from './facts'

/** What can be done with one variant. */
export interface CardActions {
  onOpen: (id: string) => void
  onCompare: (id: string) => void
  /** Save the screen into it, and the opposite: the saved state back on the screen. */
  onSave: () => void
  onRevert: () => void
  onRename: (id: string) => void
  onCopy: (id: string) => void
  onDelete: (id: string) => void
}

interface Props extends CardActions {
  variant: CourseVariant
  facts: Facts
  isOnScreen: boolean
  isEdited: boolean
  /** It is the course in use. */
  isUsed: boolean
}

/** A word about a variant, with its icon and colour. */
const Badge = ({ icon, color, bgcolor, children }: { icon: ReactElement; color: string; bgcolor: string; children: ReactNode }) => (
  <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: '3px', px: 0.75, py: '1px', borderRadius: 2, fontSize: 11.5, fontWeight: 600, color, bgcolor, whiteSpace: 'nowrap', '& svg': { fontSize: 14 } }}>{icon}{children}</Box>
)

/** One variant in the list: its name, what it is now, its numbers, and what can be done with it. */
export function VariantCard({ variant: { id, name }, facts, isOnScreen, isEdited, isUsed, onOpen, onCompare, onSave, onRevert, onRename, onCopy, onDelete }: Props) {
  const { t } = useTexts()
  const [menu, setMenu] = useState<HTMLElement | null>(null)
  /** Close the menu before the action: a window it opens gives the focus back to where it was. */
  const choose = (action: (id: string) => void) => () => { setMenu(null); action(id) }
  return (
    <Box component="li" id={cardId(id)} tabIndex={-1} aria-label={name} sx={{ p: 1, borderRadius: 1.5, border: 1, borderColor: isOnScreen ? 'primary.main' : 'grey.300', bgcolor: isOnScreen ? '#EBF5FF' : '#fff', '&:focus-visible': { outline: '3px solid', outlineColor: 'primary.main' } }}>
      <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 0.5, mb: 0.5 }}>
        <Box sx={{ flex: 1, minWidth: 0, display: 'flex', flexWrap: 'wrap', alignItems: 'center', columnGap: 0.75, rowGap: 0.25, pt: 0.5 }}>
          <Typography component="h3" sx={{ fontSize: 14, fontWeight: 700, color: 'text.primary', minWidth: 0, overflowWrap: 'anywhere' }}>{name}</Typography>
          {isUsed && <Badge icon={<CheckIcon />} color="#1B5E20" bgcolor="#E3F4E5">{t('variant.used')}</Badge>}
          {isOnScreen && <Badge icon={<VisibilityIcon />} color="#fff" bgcolor="primary.main">{t('variant.onScreen')}</Badge>}
          {isOnScreen && isEdited && <Badge icon={<EditedIcon sx={{ fontSize: '10px !important' }} />} color="#8A3F06" bgcolor="#FFF3D6">{t('variant.edited')}</Badge>}
        </Box>
        <IconButton
          size="small" aria-label={t('variant.more', { name })} title={t('variant.more', { name })} aria-haspopup="menu" aria-expanded={menu !== null} onClick={(event) => setMenu(event.currentTarget)}
          sx={{ width: 34, height: 34, borderRadius: 1, flexShrink: 0, [TOUCH]: { width: FINGER_PX, height: FINGER_PX } }}
        ><MoreVertIcon fontSize="small" /></IconButton>
      </Box>
      <FactLine facts={facts} />
      {(!isOnScreen || isEdited) && (
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, mt: 1 }}>
          {!isOnScreen && <Button size="small" variant="contained" startIcon={<FolderOpenIcon />} aria-label={t('variant.openNamed', { name })} onClick={() => onOpen(id)}>{t('variant.open')}</Button>}
          {!isOnScreen && <Button size="small" variant="outlined" startIcon={<CompareArrowsIcon />} aria-label={t('variant.compareNamed', { name })} onClick={() => onCompare(id)}>{t('variant.compare')}</Button>}
          {isOnScreen && isEdited && <Button size="small" variant="contained" startIcon={<SaveIcon />} aria-label={t('variant.saveChangesNamed', { name })} onClick={onSave}>{t('variant.saveChanges')}</Button>}
          {isOnScreen && isEdited && <Button size="small" variant="outlined" startIcon={<RestoreIcon />} aria-label={t('variant.revertNamed', { name })} onClick={onRevert}>{t('variant.revert')}</Button>}
        </Box>
      )}
      <Menu anchorEl={menu} open={menu !== null} onClose={() => setMenu(null)} sx={{ [TOUCH]: { '& .MuiMenuItem-root': { minHeight: FINGER_PX } } }}>
        <MenuItem onClick={choose(onRename)}><ListItemIcon><EditOutlinedIcon fontSize="small" /></ListItemIcon>{t('variant.rename')}</MenuItem>
        <MenuItem onClick={choose(onCopy)}><ListItemIcon><ContentCopyIcon fontSize="small" /></ListItemIcon>{t('variant.copy')}</MenuItem>
        <MenuItem onClick={choose(onDelete)}><ListItemIcon><DeleteIcon fontSize="small" /></ListItemIcon>{t('variant.delete')}</MenuItem>
      </Menu>
    </Box>
  )
}

/** The element of a variant in the list, for the focus. */
// eslint-disable-next-line react-refresh/only-export-components -- one line that belongs to this element
export const cardId = (id: string) => `course-variant-${id}`
