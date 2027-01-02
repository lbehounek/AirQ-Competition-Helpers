import { Box, Button, Typography } from '@mui/material'
import { Check, DeleteOutlined } from '@mui/icons-material'
import { LAA_LETTERS, LAA_SYMBOLS, signsOf, type GroundMarkerType } from '@airq/shared-route-core'
import type { Discipline } from '@airq/shared-discipline'
import { TOUCH, TOUCH_PX } from '../../components/deviceShape'
import { GROUND_MARKER_ICON } from '../../components/GroundMarkerIcons'
import { useI18n } from '../../contexts/I18nContext'
import { PlaceFactsLine } from './PlaceFactsLine'
import { WINDOW_BODY, WINDOW_BUTTONS } from './windowStyle'

/** The signs to choose from. One placed before the discipline changed stays in the list, to be seen as chosen. */
const choices = (discipline: Discipline, type: GroundMarkerType): readonly GroundMarkerType[] => {
  const signs = signsOf(discipline)
  return signs.includes(type) ? signs : [type, ...signs]
}

/** A part of the menu with its heading; no heading where all the signs are of one kind. */
interface SignGroup { readonly title: string | null; readonly signs: readonly GroundMarkerType[] }

/**
 * The menu in the groups of the rules. The ultralights have two kinds of signs that are placed
 * differently (art. 2.8.7(e)): a letter marks a turning point, a symbol is looked for along the
 * track. Said in the menu, the author does not have to know it. Other disciplines keep one list.
 */
export function signGroups(discipline: Discipline, type: GroundMarkerType): SignGroup[] {
  if (discipline !== 'ul') return [{ title: null, signs: choices(discipline, type) }]
  const isOfRules = ([...LAA_LETTERS, ...LAA_SYMBOLS] as readonly GroundMarkerType[]).includes(type)
  return [
    { title: 'groundPopup.turningPoints', signs: LAA_LETTERS },
    { title: 'groundPopup.toFind', signs: LAA_SYMBOLS },
    // Placed while the competition was a rally: still to be seen as chosen.
    ...(isOfRules ? [] : [{ title: 'groundPopup.other', signs: [type] }]),
  ]
}

const GRID = { display: 'grid', gridTemplateColumns: 'repeat(6, 1fr)', gap: 0.5, [TOUCH]: { gridTemplateColumns: `repeat(auto-fill, minmax(${TOUCH_PX}px, 1fr))` } } as const

/** A sign on the ground: which one it is, and for the ultralights where on its leg it lies. */
export function SignDetails({ id, type, discipline, onTypeChange, onDelete, onClose }: {
  /** Of the sign, for the facts about its place. */
  id?: string
  type: GroundMarkerType; discipline: Discipline; onTypeChange: (type: GroundMarkerType) => void; onDelete: () => void; onClose: () => void
}) {
  const { t } = useI18n()
  return (
    <Box sx={WINDOW_BODY}>
      <Box role="group" aria-label={t('groundPopup.type')} sx={{ display: 'flex', flexDirection: 'column', gap: 0.75 }}>
        {signGroups(discipline, type).map(({ title, signs }) => (
          <Box key={title ?? 'all'} role={title ? 'group' : undefined} aria-label={title ? t(title) : undefined}>
            {title && <Typography variant="caption" sx={{ display: 'block', color: 'text.secondary', mb: 0.25 }}>{t(title)}</Typography>}
            <Box sx={GRID}>
              {signs.map((one) => {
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
          </Box>
        ))}
      </Box>
      {id && <PlaceFactsLine id={id} />}
      <Box sx={WINDOW_BUTTONS}>
        <Button size="small" color="error" startIcon={<DeleteOutlined />} onClick={onDelete}>{t('popup.delete')}</Button>
        <Button size="small" variant="contained" startIcon={<Check />} onClick={onClose}>{t('popup.ok')}</Button>
      </Box>
    </Box>
  )
}
