import { useState } from 'react'
import { Box, Button, InputAdornment, TextField, Typography } from '@mui/material'
import { Check, Close, DeleteOutlined, EditOutlined, LabelOff, Straighten } from '@mui/icons-material'
import type { PhotoMarker } from '@airq/shared-route-core'
import type { LengthUnit, PhotoLabel } from '@airq/shared-discipline'
import { TOUCH } from '../../components/deviceShape'
import { LetterPicker } from '../../components/LetterPicker'
import { useI18n } from '../../contexts/I18nContext'
import { usePlaceFacts } from '../../contexts/PlaceFactsContext'
import { decimal } from '../../utils/wording'
import { PlaceFactsLine } from './PlaceFactsLine'
import { WINDOW_BODY, WINDOW_BUTTONS } from './windowStyle'

interface PointDetailsProps {
  marker: PhotoMarker
  /** From the previous turning point, in `unit`; null outside the corridor. */
  distance: number | null
  unit: LengthUnit
  availableLabels?: readonly PhotoLabel[]
  usedLabels?: readonly string[]
  onNameChange: (name: string) => void
  onLabelChange: (label: PhotoLabel) => void
  onLabelClear: () => void
  onDelete: () => void
  onClose: () => void
}

const NAME_LENGTH = 30

/** A place of a photo put on the map by hand: its name, distance and letter. */
export function PointDetails({ marker, distance, unit, availableLabels, usedLabels, onNameChange, onLabelChange, onLabelClear, onDelete, onClose }: PointDetailsProps) {
  const { t, locale } = useI18n()
  const [isAsking, setAsking] = useState(false)
  // A competition of ultralights says more: from which point, and how far from the axis.
  const hasFacts = usePlaceFacts(marker.id) !== null
  return (
    <Box sx={WINDOW_BODY}>
      {/* Stored with every letter, so there is nothing to lose by closing the window. */}
      <TextField
        size="small" fullWidth label={t('popup.name')} value={marker.name} placeholder={t('photo.renamePlaceholder')}
        onChange={(event) => onNameChange(event.target.value.slice(0, NAME_LENGTH))}
        slotProps={{ inputLabel: { shrink: true }, input: { startAdornment: <InputAdornment position="start"><EditOutlined fontSize="small" /></InputAdornment> } }}
        // An iPhone zooms the page for a field with smaller text.
        sx={{ mt: 1, [TOUCH]: { '& input': { fontSize: 16 } } }}
      />
      {hasFacts ? <PlaceFactsLine id={marker.id} /> : (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, fontSize: 13, color: 'text.secondary', '& svg': { fontSize: 18 } }}>
          <Straighten />
          <span>{distance === null ? t('popup.outside') : t('popup.distance', { distance: decimal(distance, locale, 2), unit })}</span>
        </Box>
      )}
      <Box>
        <Typography variant="caption" sx={{ display: 'block', color: 'text.secondary', mb: 0.5 }}>{t('popup.label')}</Typography>
        <LetterPicker label={marker.label} available={availableLabels} used={usedLabels} onChange={onLabelChange} onClear={onLabelClear} />
      </Box>
      {isAsking ? (
        <Box sx={WINDOW_BUTTONS}>
          <Typography variant="body2" sx={{ flex: '1 0 100%' }}>{t('popup.confirmDelete')}</Typography>
          <Button size="small" startIcon={<Close />} onClick={() => setAsking(false)}>{t('popup.cancel')}</Button>
          <Button size="small" variant="contained" color="error" startIcon={<DeleteOutlined />} onClick={onDelete}>{t('popup.delete')}</Button>
        </Box>
      ) : (
        <Box sx={WINDOW_BUTTONS}>
          <Button size="small" color="error" startIcon={<DeleteOutlined />} onClick={() => setAsking(true)}>{t('popup.delete')}</Button>
          <Button size="small" startIcon={<LabelOff />} disabled={!marker.label} title={t('popup.clearLabel')} onClick={onLabelClear}>{t('popup.clear')}</Button>
          <Button size="small" variant="contained" startIcon={<Check />} onClick={onClose}>{t('popup.ok')}</Button>
        </Box>
      )}
    </Box>
  )
}
