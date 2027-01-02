import { useState } from 'react'
import { Box, Button, CircularProgress, Typography } from '@mui/material'
import { DeleteOutlined, EditOutlined, ZoomIn } from '@mui/icons-material'
import type { StorageInterface, DirectoryHandle } from '@airq/shared-storage'
import type { PhotoFlag } from '@airq/shared-route-core'
import type { PhotoLabel } from '@airq/shared-discipline'
import { useI18n } from '../contexts/I18nContext'
import { photoTime } from '../utils/wording'
import { LOW_SCREEN, SMALL_SCREEN, TOUCH, TOUCH_PX, useSmallScreen } from './deviceShape'
import { PlaceFactsLine } from '../map/windows/PlaceFactsLine'
import { LetterPicker } from './LetterPicker'
import { PHOTO_KINDS } from './photoKinds'
import { RenamePhotoDialog } from './RenamePhotoDialog'
import { usePhotoThumbUrl } from './usePhotoThumbUrl'

export interface PhotoMarkerPopupProps {
  photoId: string
  /** Of the pin on the map, for the facts about its place; a photo not placed yet has none. */
  markerId?: string
  /** The custom name if set, else the name of the file. */
  filename: string
  /** The name from the camera, only when `filename` is another one. */
  originalFilename?: string
  /** When the photo was taken, ISO 8601. */
  timestamp?: string
  storage: StorageInterface
  photosDir: DirectoryHandle
  /** The letter in the answer sheet. A photo without `onLabelChange` cannot have one yet. */
  label?: PhotoLabel
  availableLabels?: readonly PhotoLabel[]
  usedLabels?: readonly string[]
  onLabelChange?: (label: PhotoLabel) => void
  onLabelClear?: () => void
  flag?: PhotoFlag
  /** Not on the map yet: the kind is still to be chosen, so it is not neutral either. */
  isNew?: boolean
  /** Blue, for the track sheet of the editor. */
  onIncludeTrack: () => void
  /** Purple, for the sheet with the turning points. */
  onIncludeTurning: () => void
  onSkip: () => void
  onReject: () => void
  /** Show the photo large; the thumbnail is too small to judge a sign on the ground. */
  onPreview?: () => void
  /** On a small screen, where the photo list has no room for these two. */
  onRename?: (name: string) => void
  onDelete?: () => void
}

/**
 * What a photo is and which letter it has: in a window beside its pin, on a phone in a sheet
 * (map/windows/MapItemWindow.tsx, which also shows the name).
 */
export function PhotoMarkerPopup(props: PhotoMarkerPopupProps) {
  const { t, locale } = useI18n()
  const { photoId, filename, originalFilename, timestamp, storage, photosDir, flag, isNew, onPreview, onRename, onDelete } = props
  const { url, state } = usePhotoThumbUrl(storage, photosDir, photoId)
  const isSmall = useSmallScreen()
  const [isRenaming, setRenaming] = useState(false)
  const choose = { 'pick-track': props.onIncludeTrack, 'pick-turning': props.onIncludeTurning, reject: props.onReject }

  return (
    <Box sx={{
      width: 256, display: 'flex', flexDirection: 'column', gap: 1.25,
      [SMALL_SCREEN]: { width: 'auto' },
      // Held sideways there is no height for one column: the letters go beside the rest.
      [LOW_SCREEN]: { flexDirection: 'row', alignItems: 'flex-start', gap: 2, '& > *': { flex: 1, minWidth: 0 } },
    }}>
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}>
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, [SMALL_SCREEN]: { flexDirection: 'row', alignItems: 'center', gap: 1.5 } }}>
          <Box
            {...(onPreview && { component: 'button', type: 'button', onClick: onPreview, 'aria-label': t('photo.popup.enlarge'), title: t('photo.popup.enlarge') })}
            sx={{
              position: 'relative', flexShrink: 0, height: 150, p: 0, border: 0, borderRadius: 1, overflow: 'hidden', bgcolor: 'grey.100',
              display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: onPreview ? 'zoom-in' : undefined,
              [SMALL_SCREEN]: { width: 128, height: 96 },
            }}
          >
            {state === 'loading' && <CircularProgress size={24} />}
            {state === 'ready' && url && <img src={url} alt={filename} style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} />}
            {state === 'missing' && <Typography variant="caption" sx={{ color: 'text.secondary', px: 1 }}>{t('photo.popup.thumbMissing')}</Typography>}
            {onPreview && state === 'ready' && (
              <Box aria-hidden sx={{ position: 'absolute', right: 4, bottom: 4, display: 'flex', p: 0.5, borderRadius: '50%', bgcolor: 'rgba(255,255,255,0.9)', color: 'text.primary' }}>
                <ZoomIn sx={{ fontSize: 18 }} />
              </Box>
            )}
          </Box>
          {(originalFilename || timestamp || (isSmall && (onRename || onDelete))) && (
            <Box sx={{ minWidth: 0, flex: 1 }}>
              {originalFilename && <Typography variant="caption" sx={{ display: 'block', color: 'text.secondary', overflowWrap: 'anywhere' }}>{originalFilename}</Typography>}
              {timestamp && <Typography variant="caption" sx={{ display: 'block', color: 'text.secondary' }}>{photoTime(timestamp, locale)}</Typography>}
              {isSmall && (
                <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', ml: -1, '& .MuiButton-root': { px: 1, py: 0.5, minHeight: TOUCH_PX } }}>
                  {onRename && <Button startIcon={<EditOutlined />} onClick={() => setRenaming(true)}>{t('photo.rename')}</Button>}
                  {onDelete && <Button color="error" startIcon={<DeleteOutlined />} onClick={onDelete}>{t('popup.delete')}</Button>}
                </Box>
              )}
            </Box>
          )}
        </Box>
        {props.markerId && <PlaceFactsLine id={props.markerId} />}
        <Box role="group" aria-label={t('photo.popup.kind')} sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1 }}>
          {PHOTO_KINDS.map(({ flag: kind, text, color, icon }) => {
            const isChosen = !isNew && (flag ?? null) === kind
            return (
              <Button
                key={text} size="small" variant={isChosen ? 'contained' : 'outlined'} aria-pressed={isChosen} startIcon={icon}
                onClick={kind === null ? props.onSkip : choose[kind]}
                sx={{
                  justifyContent: 'flex-start', textAlign: 'left', minWidth: 0, minHeight: 40, px: 0.75, py: 0.25, fontSize: 13, lineHeight: 1.2, boxShadow: 'none',
                  // In the window beside a pin the words have little room.
                  '& .MuiButton-startIcon': { ml: 0, mr: 0.5, ...(!isChosen && { color }) },
                  ...(isChosen
                    // Twice the class: with it once, the gradient of the theme wins over the colour of the kind.
                    ? { '&&': { background: color, color: '#fff', borderColor: color }, '&&:hover': { background: color, filter: 'brightness(0.92)' } }
                    : { color: 'text.primary', borderColor: 'grey.400', '&:hover': { borderColor: color, bgcolor: 'grey.50' } }),
                  [TOUCH]: { minHeight: 48 },
                }}
              >
                {t(text)}
              </Button>
            )
          })}
        </Box>
      </Box>
      {props.onLabelChange && (
        <Box>
          <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block', mb: 0.5 }}>{t('photo.popup.label')}</Typography>
          {/* A rejected photo holds no letter (photoLabels.ts). Say so instead of
              offering buttons that would do nothing. */}
          {flag === 'reject' ? (
            <Typography variant="caption" sx={{ display: 'block' }}>{t('photo.popup.labelRejected')}</Typography>
          ) : (
            <LetterPicker
              label={props.label} available={props.availableLabels} used={props.usedLabels}
              onChange={props.onLabelChange} onClear={() => props.onLabelClear?.()}
            />
          )}
        </Box>
      )}
      {isRenaming && onRename && <RenamePhotoDialog name={filename} onRename={onRename} onClose={() => setRenaming(false)} />}
    </Box>
  )
}
