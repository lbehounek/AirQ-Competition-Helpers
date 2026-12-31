import { useState } from 'react'
import { IconButton, ListItemIcon, Menu, MenuItem } from '@mui/material'
import { DeleteOutlined, EditOutlined, MoreVert, ZoomIn } from '@mui/icons-material'
import { useI18n } from '../contexts/I18nContext'
import { TOUCH_PX } from './deviceShape'
import { RenamePhotoDialog } from './RenamePhotoDialog'

interface PhotoRowMenuProps {
  name: string
  onRename: (name: string) => void
  /** Asks first. */
  onDelete: () => void
  onPreview?: () => void
}

/**
 * What can be done with a photo of the list on a touch screen. Renaming and deleting were
 * 24 px large and 4 px apart, and a double tap for the large photo is not for a finger (2026-12-31).
 */
export function PhotoRowMenu({ name, onRename, onDelete, onPreview }: PhotoRowMenuProps) {
  const { t } = useI18n()
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  const [isRenaming, setRenaming] = useState(false)
  const choose = (action: () => void) => () => { setAnchor(null); action() }
  return (
    <>
      <IconButton
        aria-label={t('photo.list.more', { name })} aria-haspopup="menu" aria-expanded={anchor !== null}
        onClick={(event) => setAnchor(event.currentTarget)}
        sx={{ position: 'absolute', top: '50%', right: 4, transform: 'translateY(-50%)', width: TOUCH_PX, height: TOUCH_PX }}
      >
        <MoreVert />
      </IconButton>
      <Menu open={anchor !== null} anchorEl={anchor} onClose={() => setAnchor(null)} slotProps={{ list: { sx: { '& .MuiMenuItem-root': { minHeight: TOUCH_PX } } } }}>
        {onPreview && <MenuItem onClick={choose(onPreview)}><ListItemIcon><ZoomIn /></ListItemIcon>{t('photo.popup.enlarge')}</MenuItem>}
        <MenuItem onClick={choose(() => setRenaming(true))}><ListItemIcon><EditOutlined /></ListItemIcon>{t('photo.rename')}</MenuItem>
        <MenuItem onClick={choose(onDelete)} sx={{ color: 'error.main' }}><ListItemIcon><DeleteOutlined color="error" /></ListItemIcon>{t('popup.delete')}</MenuItem>
      </Menu>
      {isRenaming && <RenamePhotoDialog name={name} onRename={onRename} onClose={() => setRenaming(false)} />}
    </>
  )
}
