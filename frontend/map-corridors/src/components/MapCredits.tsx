import { Link } from '@mui/material'
import { normalizeStyleId } from '../config/mapProviders'
import { coverAt } from '../map/mapRoom'

/**
 * The logo of Mapy.com with its link, for as long as its map is on screen. The credits in
 * words are written by the map library.
 *
 * Renders nothing for the other maps. The parent has to be positioned, and has to show
 * the map that is really drawn (`useMapStyle` returns it), not the one that is chosen.
 */
export function MapCredits({ mapStyleId }: { mapStyleId: string }) {
  const id = normalizeStyleId(mapStyleId)
  if (id !== 'mapy-basic' && id !== 'mapy-aerial') return null
  return (
    <Link {...coverAt('logo')} href="https://mapy.com/" target="_blank" rel="noopener noreferrer" sx={{ position: 'absolute', left: 8, bottom: 6, zIndex: 1, lineHeight: 0 }}>
      {/* From our own address: the page works in the Windows app and asks nobody for it. */}
      <img src={`${import.meta.env.BASE_URL}mapy-logo.svg`} alt="Mapy.com" width={100} height={30} />
    </Link>
  )
}
