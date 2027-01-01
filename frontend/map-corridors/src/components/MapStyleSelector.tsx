import React, { useRef, useState } from 'react'
import {
  ButtonGroup,
  Button,
  Popper,
  Paper,
  MenuList,
  MenuItem,
  ListItemIcon,
  ClickAwayListener,
  Grow,
  Box,
} from '@mui/material'
import { ArrowDropDown, SatelliteAlt, Signpost } from '@mui/icons-material'
import { useI18n } from '../contexts/I18nContext'
import { TOOL_BUTTON } from './toolButton'
import type { MapStyleDef, MapStyleId } from '../config/mapProviders'

/**
 * Two-button map style selector: "Map: <provider>" | "Satellite: <provider>".
 * Clicking the label toggles between the two categories (remembering the
 * provider you used last in each). A small dropdown arrow appears next to
 * each label when more than one provider is available for that category.
 *
 * Ported from `AirQ-Sports/frontend/shared/src/components/mapgl/MapStyleSelector.jsx`.
 */
type Props = {
  mapStyle: MapStyleId
  setMapStyle: (id: MapStyleId) => void
  availableStyles: MapStyleDef[]
}

type Category = 'Streets' | 'Aerial'

export const MapStyleSelector: React.FC<Props> = ({
  mapStyle,
  setMapStyle,
  availableStyles,
}) => {
  const { t } = useI18n()
  const [openCat, setOpenCat] = useState<Category | null>(null)
  const streetsRef = useRef<HTMLButtonElement | null>(null)
  const aerialRef = useRef<HTMLButtonElement | null>(null)

  if (!availableStyles || availableStyles.length === 0) return null

  const streets = availableStyles.filter(s => s.category === 'Streets')
  const aerial = availableStyles.filter(s => s.category === 'Aerial')
  const currentDef = availableStyles.find(s => s.id === mapStyle)
  const isAerial = currentDef?.category === 'Aerial'

  // Remember the last pick per category so toggling doesn't lose the provider choice.
  const activeStreets = isAerial ? streets[0] : currentDef
  const activeAerial = isAerial ? currentDef : aerial[0]
  const streetsProvider = (activeStreets || streets[0])?.label || ''
  const aerialProvider = (activeAerial || aerial[0])?.label || ''

  const streetsLabel = t('app.toggleBase.streets')
  const aerialLabel = t('app.toggleBase.satellite')

  const handleMainClick = (category: Category) => {
    const group = category === 'Streets' ? streets : aerial
    if (group.length === 0) return
    if ((category === 'Streets' && !isAerial) || (category === 'Aerial' && isAerial)) return
    const target = category === 'Streets' ? activeStreets : activeAerial
    setMapStyle((target?.id as MapStyleId) || group[0].id)
  }

  const handleArrowClick = (e: React.MouseEvent, category: Category) => {
    e.stopPropagation()
    setOpenCat(prev => (prev === category ? null : category))
  }

  const handleMenuSelect = (styleId: MapStyleId) => {
    setMapStyle(styleId)
    setOpenCat(null)
  }

  const handleClose = () => setOpenCat(null)

  // The chosen category is tinted, not filled: the filled button of the tools row
  // is the import.
  const buttonSx = (selected: boolean) => ({
    ...TOOL_BUTTON.sx,
    ...(selected ? { bgcolor: '#EBF5FF', color: 'primary.main', borderColor: 'primary.main', zIndex: 1 } : {}),
  })
  const arrowSx = (selected: boolean) => ({ ...buttonSx(selected), px: 0, minWidth: 28 })

  // A phone gets the category alone; with both providers the group would be wider
  // than a 320 px screen. The full text stays in the title.
  const renderLabel = (category: string, provider: string) => (
    <span>
      {category}
      {/* The class is for a parent that is narrow in a wide window (drawing/CourseMap.tsx). */}
      <Box component="span" className="map-provider" sx={{ display: { xs: 'none', sm: 'inline' }, fontWeight: 400 }}>: {provider}</Box>
    </span>
  )

  // In a portal: the tools row scrolls sideways on a phone and would clip the menu.
  const renderDropdown = (category: Category, anchorRef: React.RefObject<HTMLButtonElement | null>, items: MapStyleDef[]) => (
    <Popper open={openCat === category} anchorEl={anchorRef.current} transition placement="bottom-start" sx={{ zIndex: 1300 }}>
      {({ TransitionProps }) => (
        <Grow {...TransitionProps}>
          <Paper elevation={4} sx={{ mt: 0.5 }}>
            <ClickAwayListener onClickAway={handleClose}>
              <MenuList dense autoFocusItem={openCat === category}>
                {items.map(s => (
                  <MenuItem
                    key={s.id}
                    selected={s.id === mapStyle}
                    onClick={() => handleMenuSelect(s.id)}
                    sx={{ fontSize: '0.8125rem', minWidth: 140 }}
                  >
                    <ListItemIcon>{category === 'Streets' ? <Signpost fontSize="small" /> : <SatelliteAlt fontSize="small" />}</ListItemIcon>
                    {s.label}
                  </MenuItem>
                ))}
              </MenuList>
            </ClickAwayListener>
          </Paper>
        </Grow>
      )}
    </Popper>
  )

  return (
    <>
      <ButtonGroup size="small" variant="outlined">
        <Button
          onClick={() => handleMainClick('Streets')}
          aria-pressed={!isAerial}
          title={`${streetsLabel}: ${streetsProvider}`}
          startIcon={<Signpost />}
          sx={buttonSx(!isAerial)}
        >
          {renderLabel(streetsLabel, streetsProvider)}
        </Button>
        {streets.length > 1 && (
          <Button
            ref={streetsRef}
            onClick={(e) => handleArrowClick(e, 'Streets')}
            sx={arrowSx(!isAerial)}
            aria-label={t('app.toggleBase.chooseStreets')}
          >
            <ArrowDropDown fontSize="small" />
          </Button>
        )}

        <Button
          onClick={() => handleMainClick('Aerial')}
          aria-pressed={isAerial}
          title={`${aerialLabel}: ${aerialProvider}`}
          startIcon={<SatelliteAlt />}
          sx={buttonSx(isAerial)}
        >
          {renderLabel(aerialLabel, aerialProvider)}
        </Button>
        {aerial.length > 1 && (
          <Button
            ref={aerialRef}
            onClick={(e) => handleArrowClick(e, 'Aerial')}
            sx={arrowSx(isAerial)}
            aria-label={t('app.toggleBase.chooseSatellite')}
          >
            <ArrowDropDown fontSize="small" />
          </Button>
        )}
      </ButtonGroup>

      {streets.length > 1 && renderDropdown('Streets', streetsRef, streets)}
      {aerial.length > 1 && renderDropdown('Aerial', aerialRef, aerial)}
    </>
  )
}
