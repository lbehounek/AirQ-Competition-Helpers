import { Box, FormLabel, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material'
import GroupsIcon from '@mui/icons-material/GroupsOutlined'
import { UL_CLASS_NAME, UL_CLASSES, type UlClass } from '@airq/competitions'
import { useI18n } from '../contexts/I18nContext'

interface Props {
  value: UlClass
  onChange: (next: UlClass) => void
  disabled?: boolean
  /** Without the sentence about what the class changes, where there is no room for it. */
  isBrief?: boolean
}

/**
 * The class of a competition of ultralights: A, or B and C, which have the same rules. One
 * competition has one class (the owner, 2027-01-02), so this stands right under the discipline
 * and is one more thing of the competition, not a setting of the map.
 */
export function UlClassToggle({ value, onChange, disabled, isBrief = false }: Props) {
  const { t } = useI18n()
  return (
    <Box data-testid="ul-class">
      <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1.5 }}>
        <FormLabel id="ul-class-label" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5 }}><GroupsIcon fontSize="small" />{t('competition.ulClass')}</FormLabel>
        <ToggleButtonGroup
          value={value} exclusive size="small" color="primary" disabled={disabled} aria-labelledby="ul-class-label"
          // Clicking the pressed button reports null; one class is always set.
          onChange={(_e, next: UlClass | null) => { if (next) onChange(next) }}
          sx={{ bgcolor: 'background.paper', '& .MuiToggleButton-root': { textTransform: 'none', fontWeight: 600, px: 2, minWidth: 64 } }}
        >
          {UL_CLASSES.map((ulClass) => <ToggleButton key={ulClass} value={ulClass}>{UL_CLASS_NAME[ulClass]}</ToggleButton>)}
        </ToggleButtonGroup>
      </Box>
      {!isBrief && <Typography variant="caption" component="p" sx={{ mt: 0.75 }}>{t('competition.ulClassHint')}</Typography>}
    </Box>
  )
}
