import { Box } from '@mui/material'
import { Straighten } from '@mui/icons-material'
import { useDiscipline } from '../../contexts/DisciplineContext'
import { useI18n } from '../../contexts/I18nContext'
import { usePlaceFacts } from '../../contexts/PlaceFactsContext'
import { decimal } from '../../utils/wording'

/**
 * Where a photo or a sign lies on its leg: "Vzdálenost od OB 3: 7,42 km · 180 m od osy". These
 * are the two numbers the rules of the ultralights limit, so the author sees them while he
 * moves the thing. Nothing in a discipline that does not measure them, and nothing for a
 * photo of a turning point, which has no distance to print.
 */
export function PlaceFactsLine({ id, isPadded = false }: { id: string; isPadded?: boolean }) {
  const { t, locale } = useI18n()
  const { pointName, units } = useDiscipline()
  const facts = usePlaceFacts(id)
  if (!facts || (facts.distance === null && facts.from === null && facts.besideM === null)) return null
  const { distance, from, besideM } = facts
  return (
    <Box data-testid="place-facts" sx={{ display: 'flex', alignItems: 'center', gap: 0.75, fontSize: 13, color: 'text.secondary', '& svg': { fontSize: 18, flexShrink: 0 }, ...(isPadded && { px: 1.5, pt: 1 }) }}>
      <Straighten />
      <span>
        {distance !== null && from !== null
          ? t('popup.distanceFrom', { point: pointName(from), distance: `${decimal(distance, locale, 2)}\u00A0${units.length}` })
          : t('popup.notOnCourse')}
        {besideM !== null && ` · ${t('popup.fromAxis', { metres: besideM })}`}
      </span>
    </Box>
  )
}
