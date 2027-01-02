import { Box, Button } from '@mui/material'
import { Check, DeleteOutlined } from '@mui/icons-material'
import { signsOf, type GroundMarkerType } from '@airq/shared-route-core'
import type { Discipline } from '@airq/shared-discipline'
import { TOUCH, TOUCH_PX } from '../../components/deviceShape'
import { GROUND_MARKER_ICON } from '../../components/GroundMarkerIcons'
import { useI18n } from '../../contexts/I18nContext'
import { WINDOW_BODY, WINDOW_BUTTONS } from './windowStyle'

/** The signs to choose from. One placed before the discipline changed stays in the list, to be seen as chosen. */
const choices = (discipline: Discipline, type: GroundMarkerType): readonly GroundMarkerType[] => {
  const signs = signsOf(discipline)
  return signs.includes(type) ? signs : [type, ...signs]
}

/** A sign on the ground: which one it is. */
export function SignDetails({ type, discipline, onTypeChange, onDelete, onClose }: {
  type: GroundMarkerType; discipline: Discipline; onTypeChange: (type: GroundMarkerType) => void; onDelete: () => void; onClose: () => void
}) {
  const { t } = useI18n()
  return (
    <Box sx={WINDOW_BODY}>
      <Box role="group" aria-label={t('groundPopup.type')} sx={{ display: 'grid', gridTemplateColumns: 'repeat(6, 1fr)', gap: 0.5, [TOUCH]: { gridTemplateColumns: `repeat(auto-fill, minmax(${TOUCH_PX}px, 1fr))` } }}>
        {choices(discipline, type).map((one) => {
          const Icon = GROUND_MARKER_ICON[one], isCurrent = one === type
          return (
            <Box
              key={one} component="button" type="button" aria-pressed={isCurrent} aria-label={t(`groundTypes.${one}`)} title={t(`groundTypes.${one}`)} onClick={() => onTypeChange(one)}
              sx={{
                display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: 34, p: 0, borderRadius: 1, cursor: 'pointer',
                border: 2, borderColor: isCurrent ? '#1d4ed8' : '#cbd5e1', bgcolor: isCurrent ? '#eff6ff' : '#fff', [TOUCH]: { minHeight: TOUCH_PX },
              }}
            >
              <Icon size={22} />
            </Box>
          )
        })}
      </Box>
      <Box sx={WINDOW_BUTTONS}>
        <Button size="small" color="error" startIcon={<DeleteOutlined />} onClick={onDelete}>{t('popup.delete')}</Button>
        <Button size="small" variant="contained" startIcon={<Check />} onClick={onClose}>{t('popup.ok')}</Button>
      </Box>
    </Box>
  )
}
