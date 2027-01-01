import React from 'react';
import { Box, IconButton, Tooltip, Typography } from '@mui/material';
import { Close, Edit } from '@mui/icons-material';
import { useI18n } from '../../contexts/I18nContext';
import { useSelection } from '../../contexts/SelectionContext';
import { usePhotoKeys } from '../../hooks/usePhotoKeys';
import type { ApiPhoto } from '../../types/api';
import { PhotoEditorApi } from '../PhotoEditorApi';
import { SelectMark } from './SelectMark';

interface PhotoTileProps {
  photo: ApiPhoto;
  label: string;
  setKey: 'set1' | 'set2';
  labelMode: 'track' | 'turningpoint';
  onUpdate: (canvasState: ApiPhoto['canvasState']) => void;
  onOpen: () => void;
  onRemove: () => void;
}

/** A cell the user left without a photo on purpose. It has no picture to load or to edit. */
function NoPhotoCell({ label }: { label: string }) {
  const { t } = useI18n();
  return (
    <Box sx={{ width: '100%', height: '100%', position: 'relative', bgcolor: 'grey.100', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <Typography variant="body2" sx={{ color: 'text.secondary', fontWeight: 600, textTransform: 'uppercase', letterSpacing: 0.5, userSelect: 'none' }}>
        {t('photo.noPhotoCell')}
      </Typography>
      {label && (
        <Box sx={{ position: 'absolute', bottom: 4, left: 4, bgcolor: 'rgba(0, 0, 0, 0.7)', color: 'white', fontSize: '0.75rem', fontWeight: 600, px: 1, py: 0.25, borderRadius: 1, pointerEvents: 'none' }}>
          {label}
        </Box>
      )}
    </Box>
  );
}

/**
 * A photo on a sheet: opens on a click or Enter, goes back to Candidates by its X or by
 * Delete. While photos are being selected a click selects it (`usePhotoKeys`). The arrows
 * are handled by the grid, which knows where the next photo is.
 *
 * The X is a sibling of the photo, not inside it: a button within a button could not be
 * reached by a screen reader. Until 2026-12-31 the X was all that could be reached by the
 * keyboard, and the photo itself was not.
 */
export const PhotoTile = React.memo(function PhotoTile({ photo, label, setKey, labelMode, onUpdate, onOpen, onRemove }: PhotoTileProps) {
  const { t } = useI18n();
  const isPlaceholder = Boolean(photo.isPlaceholder);
  const removeText = t(isPlaceholder ? 'photo.removeNoPhoto' : 'photo.toCandidates');

  const { ids, isPicking } = useSelection();
  const name = isPlaceholder ? t('photo.noPhotoTile', { label }) : t('photo.tile', { label: label || t('photo.withoutLabel'), name: photo.filename });
  const actions = usePhotoKeys({ id: photo.id, onOpen: isPlaceholder ? undefined : onOpen, onRemove });

  return (
    <Box
      sx={{
        width: '100%', height: '100%', position: 'relative',
        ...(!isPicking && { '&:hover .edit-hint, & [data-photo-tile]:focus-visible .edit-hint': { opacity: 1 } }),
        '&:hover .remove-button, &:focus-within .remove-button': { opacity: 1 },
        '&:hover .select-mark': { opacity: 1 },
      }}
    >
      <Box
        data-photo-tile={photo.id}
        // A cell without a photo can only be selected, not opened.
        role={isPlaceholder && !isPicking ? 'group' : 'button'}
        aria-pressed={isPicking ? ids.has(photo.id) : undefined}
        tabIndex={0}
        aria-label={name}
        aria-keyshortcuts={isPlaceholder ? 'Control+Space Delete' : 'Enter Control+Space Delete'}
        {...actions}
        sx={{
          width: '100%', height: '100%', position: 'relative', cursor: isPlaceholder && !isPicking ? 'default' : 'pointer',
          // Inside: the cell clips what sticks out. Two colours, to be seen on any photo.
          '&:focus-visible': { outline: 'none' },
          '&:focus-visible::after': {
            content: '""', position: 'absolute', inset: 0, zIndex: 2, pointerEvents: 'none',
            border: '4px solid', borderColor: 'secondary.main', boxShadow: 'inset 0 0 0 2px #FFFFFF',
          },
        }}
      >
        {isPlaceholder ? <NoPhotoCell label={label} /> : (
          <>
            <PhotoEditorApi
              key={photo.id} // Not remounted when another photo changes
              photo={photo}
              label={label}
              onUpdate={onUpdate}
              size="grid"
              setKey={setKey} // For PDF generation
              mode={labelMode}
            />
            <Box
              className="edit-hint"
              sx={{
                position: 'absolute', left: '50%', bottom: 8, transform: 'translateX(-50%)', px: 1, py: 0.25, borderRadius: 1,
                display: { xs: 'none', sm: 'flex' }, alignItems: 'center', gap: 0.5, whiteSpace: 'nowrap',
                bgcolor: 'rgba(0, 0, 0, 0.72)', color: 'common.white', fontSize: '0.8rem', fontWeight: 600,
                opacity: 0, transition: 'opacity 0.15s ease', pointerEvents: 'none',
              }}
            >
              <Edit aria-hidden sx={{ fontSize: 16 }} />
              {t('photo.clickToEdit')}
            </Box>
          </>
        )}
      </Box>
      <SelectMark id={photo.id} name={name} />
      {/* Not while selecting: a tap next to the photo would take it off the sheet.
          Visible at rest too: users did not find it when it came only with the mouse
          (feedback M., 2026-05-15). No red any more, because it deletes nothing. */}
      {!isPicking && <Tooltip title={removeText} placement="left" enterDelay={400}>
        <IconButton
          className="remove-button"
          onClick={onRemove}
          aria-label={removeText}
          size="small"
          sx={{
            position: 'absolute', zIndex: 2, top: { xs: 2, sm: 8 }, right: { xs: 2, sm: 8 },
            width: { xs: 28, sm: 36 }, height: { xs: 28, sm: 36 }, borderRadius: '6px',
            bgcolor: 'rgba(26, 32, 44, 0.78)', color: 'common.white', opacity: 0.75, transition: 'opacity 0.15s ease',
            '&:hover, &.Mui-focusVisible': { bgcolor: 'rgba(26, 32, 44, 1)', opacity: 1 },
            '&.Mui-focusVisible': { outline: '3px solid', outlineColor: 'secondary.main' },
          }}
        >
          <Close sx={{ fontSize: { xs: 18, sm: 22 } }} />
        </IconButton>
      </Tooltip>}
    </Box>
  );
});
