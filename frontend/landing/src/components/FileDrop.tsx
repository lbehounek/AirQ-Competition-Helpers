import { useEffect, useRef, useState } from 'react'
import { Box } from '@mui/material'
import UnarchiveIcon from '@mui/icons-material/UnarchiveOutlined'
import type { PickedFile } from '@airq/shared-project-file'
import { useI18n } from '../contexts/I18nContext'

interface Props {
  /** A dialog is open or the list is not there: files are then ignored. */
  disabled: boolean
  onDropped: (file: PickedFile) => void
  /** More than one file at once. */
  onTooMany: () => void
}

const hasFiles = (e: DragEvent) => e.dataTransfer?.types.includes('Files') ?? false

/**
 * Takes a saved competition dropped anywhere on the page. A file that is not taken must
 * not reach the browser either: it would leave the page and show or download the file.
 */
export function FileDrop({ disabled, onDropped, onTooMany }: Props) {
  const { t } = useI18n()
  const [isOver, setIsOver] = useState(false)
  // The listeners stay for the life of the page and read what is current.
  const latest = useRef({ disabled, onDropped, onTooMany })
  useEffect(() => { latest.current = { disabled, onDropped, onTooMany } })

  useEffect(() => {
    const over = (e: DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      e.dataTransfer!.dropEffect = latest.current.disabled ? 'none' : 'copy'
      setIsOver(!latest.current.disabled)
    }
    // Fires for every element the pointer leaves; only leaving the window has no next one.
    const leave = (e: DragEvent) => { if (!e.relatedTarget) setIsOver(false) }
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      setIsOver(false)
      if (latest.current.disabled) return
      const files = [...e.dataTransfer!.files]
      if (files.length > 1) latest.current.onTooMany()
      else if (files[0]) latest.current.onDropped({ name: files[0].name, content: files[0] })
    }
    window.addEventListener('dragover', over)
    window.addEventListener('dragleave', leave)
    window.addEventListener('drop', drop)
    return () => {
      window.removeEventListener('dragover', over)
      window.removeEventListener('dragleave', leave)
      window.removeEventListener('drop', drop)
    }
  }, [])

  if (!isOver) return null
  return (
    <Box
      data-drop-target
      sx={{
        position: 'fixed', inset: 0, zIndex: 'modal', display: 'grid', placeContent: 'center', justifyItems: 'center', gap: 1, p: 2,
        textAlign: 'center', fontSize: 20, fontWeight: 600, color: 'primary.dark', bgcolor: 'rgba(255,255,255,0.92)',
        outline: '3px dashed', outlineColor: 'primary.main', outlineOffset: -16,
        // The drop belongs to the window, not to this layer.
        pointerEvents: 'none',
      }}
    >
      <UnarchiveIcon sx={{ fontSize: 48 }} />
      {t('competition.dropFile')}
    </Box>
  )
}
