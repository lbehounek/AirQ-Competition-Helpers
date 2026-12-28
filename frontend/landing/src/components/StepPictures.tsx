import { useEffect, useState } from 'react'
import { Box } from '@mui/material'
import { StepIcon } from '@airq/shared-shell'
import { PICTURE_PHOTOS, type RouteSketch } from '../services/progress'

/** The picture of a step in which nothing was done yet. */
const Empty = ({ step }: { step: 'map' | 'editor' }) => (
  <Box component="span" sx={{ display: 'grid', placeItems: 'center', height: '100%', color: 'primary.light' }}>
    <StepIcon step={step} sx={{ fontSize: 64, opacity: 0.6 }} />
  </Box>
)

/** The route with the photos on it, drawn from the saved positions without a map. */
export function RoutePicture({ sketch }: { sketch: RouteSketch | null }) {
  if (!sketch) return <Empty step="map" />
  // One unit is one pixel of a 100 px square; `meet` centres it in the card.
  const at = (share: number) => (share * 100).toFixed(1)
  return (
    <Box component="svg" viewBox="-6 -6 112 112" preserveAspectRatio="xMidYMid meet" sx={{ display: 'block', width: '100%', height: '100%' }}>
      {sketch.lines.map((line, i) => (
        <polyline key={i} points={line.map(([x, y]) => `${at(x)},${at(y)}`).join(' ')} fill="none" stroke="#D32F2F" strokeWidth="2" vectorEffect="non-scaling-stroke" />
      ))}
      {sketch.photos.map(([x, y], i) => (
        <circle key={i} cx={at(x)} cy={at(y)} r="2.6" fill="#1976D2" stroke="#FFFFFF" strokeWidth="0.8" />
      ))}
    </Box>
  )
}

/** The first photos on the sheets, side by side. */
export function PhotosPicture({ thumbs }: { thumbs: Blob[] }) {
  const [urls, setUrls] = useState<string[]>([])
  useEffect(() => {
    const next = thumbs.map((blob) => URL.createObjectURL(blob))
    setUrls(next)
    // An address keeps its photo in memory until it is revoked.
    return () => next.forEach((url) => URL.revokeObjectURL(url))
  }, [thumbs])

  if (urls.length === 0) return <Empty step="editor" />
  // One row while it is enough: two rows of a half-empty grid look broken.
  const columns = urls.length > 4 ? PICTURE_PHOTOS / 2 : urls.length
  return (
    <Box component="span" sx={{ display: 'grid', gridTemplateColumns: `repeat(${columns}, 1fr)`, gridAutoRows: '1fr', gap: '3px', height: '100%' }}>
      {urls.map((url) => (
        <Box key={url} component="img" alt="" src={url} sx={{ width: '100%', height: '100%', minHeight: 0, objectFit: 'cover', display: 'block' }} />
      ))}
    </Box>
  )
}
