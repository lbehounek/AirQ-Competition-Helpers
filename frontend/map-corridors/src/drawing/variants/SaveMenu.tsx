import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react'
import { Box, Button, TextField, Typography } from '@mui/material'
import ArchiveOutlinedIcon from '@mui/icons-material/ArchiveOutlined'
import BookmarkAddIcon from '@mui/icons-material/BookmarkAddOutlined'
import BookmarksIcon from '@mui/icons-material/BookmarksOutlined'
import CheckIcon from '@mui/icons-material/Check'
import SaveIcon from '@mui/icons-material/Save'
import { useIsTouch } from '../../components/useIsTouch'
import { saveKey, shownKeys } from '../../utils/saveKey'
import { FINGER_BUTTONS } from '../layout'
import { useTexts } from '../texts'
import { nameInput } from './NameDialog'

export interface SaveMenuProps {
  /** The variant on screen; `savedAt` in words, null when nobody knows. Null for no variant. */
  into: { readonly name: string; readonly isEdited: boolean; readonly savedAt: string | null } | null
  /** The name offered for a new one. */
  suggested: string
  /** Why no new variant can be made now, in words: the limit, or variants that cannot be read. */
  refusal: string | null
  /** Nothing is kept here at all, so there is only the file. */
  hasVariants: boolean
  onSaveInto: () => void
  onSaveNew: (name: string) => void
  onShowVariants: () => void
  /** Missing where the competition cannot be saved into a file. */
  onSaveToFile?: () => void
  onClose: () => void
}

/** The keys of a row, for those who have any. */
function Keys({ children }: { children: string }) {
  return useIsTouch() ? null : <Box component="kbd" aria-hidden sx={{ ml: 'auto', pl: 1, fontSize: 11, fontFamily: 'inherit', fontWeight: 400, whiteSpace: 'nowrap', opacity: 0.8 }}>{children}</Box>
}

const rowSx = { justifyContent: 'flex-start', textAlign: 'left', lineHeight: 1.25, px: 1.5, py: 1, minHeight: 42 } as const
const Words = ({ children }: { children: ReactNode }) => <Box component="span" sx={{ minWidth: 0, overflowWrap: 'anywhere' }}>{children}</Box>

/** What can be saved: into the open variant, as a new one, and the whole competition into a file. */
export function SaveMenu({ isNaming, into, suggested, refusal, hasVariants, onSaveInto, onSaveNew, onShowVariants, onSaveToFile, onClose }: SaveMenuProps & { /** Begin in the field for the name. */ isNaming: boolean }) {
  const { t } = useTexts()
  const [name, setName] = useState(suggested)
  const field = useRef<HTMLInputElement>(null), first = useRef<HTMLButtonElement>(null)
  const canName = hasVariants && refusal === null
  useEffect(() => {
    // A name that is only suggested is replaced by typing, and taken by Enter.
    if (canName && (isNaming || !into)) { field.current?.focus(); field.current?.select() } else first.current?.focus()
    // Only when it opens, or when Ctrl+Shift+S is pressed in an open one.
  }, [isNaming, canName]) // eslint-disable-line react-hooks/exhaustive-deps -- `into` changes by saving, and then this closes
  const done = (action: () => void) => () => { onClose(); action() }
  const saveNew = (event?: FormEvent) => { event?.preventDefault(); if (canName) done(() => onSaveNew(name))() }
  /** The keys that have opened it mean here what they say: yes. */
  const onKeyDown = (event: KeyboardEvent) => {
    const key = saveKey(event)
    if (!key) return
    event.preventDefault()
    event.stopPropagation()
    if (event.repeat) return
    if (key === 'save' && into?.isEdited && document.activeElement !== field.current) done(onSaveInto)()
    else if (document.activeElement === field.current) saveNew()
    else field.current?.focus()
  }
  const canSaveInto = into?.isEdited === true
  return (
    <Box onKeyDown={onKeyDown} sx={{ p: 1, display: 'flex', flexDirection: 'column', gap: 0.5, ...FINGER_BUTTONS }}>
      {into && (canSaveInto
        ? <Button ref={first} variant="contained" startIcon={<SaveIcon />} onClick={done(onSaveInto)} sx={rowSx}><Words>{t('save.into', { name: into.name })}</Words><Keys>{shownKeys('Ctrl+S')}</Keys></Button>
        : <Box sx={{ display: 'flex', gap: 1, px: 1.5, py: 1, fontSize: 14, color: 'success.dark', '& svg': { fontSize: 20 } }}><CheckIcon /><Words>{into.savedAt ? t('save.isSaved', { name: into.name, time: into.savedAt }) : t('save.isSavedNoTime', { name: into.name })}</Words></Box>)}
      {canName && (
        <Box component="form" onSubmit={saveNew} sx={{ px: 1.5, py: 1 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1, fontSize: 14, fontWeight: 600, color: 'text.primary', '& svg': { fontSize: 20 } }}><BookmarkAddIcon />{t('save.new')}<Keys>{shownKeys('Ctrl+Shift+S')}</Keys></Box>
          <Box sx={{ display: 'flex', gap: 1 }}>
            <TextField inputRef={field} size="small" fullWidth value={name} onChange={(event) => setName(event.target.value)} slotProps={{ htmlInput: nameInput(t('save.name')) }} />
            <Button type="submit" ref={canSaveInto ? undefined : first} variant={canSaveInto ? 'outlined' : 'contained'} startIcon={<CheckIcon />} aria-label={`${t('save.button')}: ${t('save.new')}`} sx={{ flexShrink: 0, minHeight: 40, py: 0 }}>{t('save.button')}</Button>
          </Box>
        </Box>
      )}
      {hasVariants && refusal !== null && (
        <Box sx={{ px: 1.5, py: 1 }}>
          <Typography variant="body2" sx={{ color: 'warning.dark', mb: 0.5 }}>{refusal}</Typography>
          <Button ref={canSaveInto ? undefined : first} size="small" variant="outlined" startIcon={<BookmarksIcon />} onClick={done(onShowVariants)}>{t('variant.show')}</Button>
        </Box>
      )}
      {onSaveToFile && <Button ref={hasVariants ? undefined : first} color="inherit" startIcon={<ArchiveOutlinedIcon />} onClick={done(onSaveToFile)} sx={{ ...rowSx, color: 'text.primary' }}><Words>{t('save.toFile')}</Words></Button>}
      <Typography variant="caption" sx={{ display: 'flex', gap: 1, px: 1.5, py: 0.5, color: 'text.secondary', '& svg': { fontSize: 18 } }}><CheckIcon color="success" />{t('save.note')}</Typography>
    </Box>
  )
}
