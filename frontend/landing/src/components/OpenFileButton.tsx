import { useRef, useState } from 'react'
import { Button, CircularProgress } from '@mui/material'
import UnarchiveIcon from '@mui/icons-material/UnarchiveOutlined'
import type { PickedFile } from '@airq/shared-project-file'
import { useI18n } from '../contexts/I18nContext'
import { platform } from '../services/platform'

interface Props {
  /** The open competition; its folder is where the window of the Windows app starts. */
  competitionId: string | null
  disabled: boolean
  onPicked: (file: PickedFile) => void
  /** The window for choosing could not be opened. */
  onFailed: () => void
}

/** Lets the user choose a saved competition; what happens with it is not decided here. */
export function OpenFileButton({ competitionId, disabled, onPicked, onFailed }: Props) {
  const { t } = useI18n()
  const input = useRef<HTMLInputElement>(null)
  const [choosing, setChoosing] = useState(false)

  const choose = async () => {
    if (!platform.pickProjectFile) return input.current?.click()
    setChoosing(true)
    try {
      const file = await platform.pickProjectFile(competitionId)
      if (file) onPicked(file)
    } catch (e) {
      console.error('Failed to pick a file:', e)
      onFailed()
    }
    setChoosing(false)
  }

  return (
    <>
      <Button
        data-action="open-file"
        variant="outlined"
        disabled={disabled || choosing}
        startIcon={choosing ? <CircularProgress size={18} color="inherit" /> : <UnarchiveIcon />}
        onClick={choose}
      >
        {t(choosing ? 'competition.openFileChoosing' : 'competition.openFile')}
      </Button>
      {!platform.pickProjectFile && (
        <input
          ref={input}
          type="file"
          hidden
          // Phones know some files only by their type, computers by the extension.
          accept=".zip,application/zip,application/x-zip-compressed"
          onChange={(e) => {
            const file = e.target.files?.[0]
            // Emptied, or choosing the same file again would do nothing.
            e.target.value = ''
            if (file) onPicked({ name: file.name, content: file })
          }}
        />
      )}
    </>
  )
}
