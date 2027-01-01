import { useId } from 'react'
import { GROUPS, type AirspaceGroup } from './groups'
import { BAND, HATCH, LINES, PROHIBITED } from './look'

const WIDTH = 34, HEIGHT = 22, ROUND = 4

/**
 * A kind of airspace as the map draws it, for the choice, which is the legend: the same
 * outline, dashes and band, from the same numbers (look.ts). Of the first kind only the
 * prohibited areas are filled, so only the left half of its sample is.
 */
export function AreaSwatch({ group }: { group: AirspaceGroup }) {
  const id = useId()
  const { color } = GROUPS[group], { width, dash } = LINES[group]
  const inset = width / 2 + 0.5, band = 4
  const box = (by: number) => ({ x: by, y: by, width: WIDTH - 2 * by, height: HEIGHT - 2 * by, rx: Math.max(0, ROUND - by + inset), fill: 'none', stroke: color })
  return (
    <svg aria-hidden width={WIDTH} height={HEIGHT} viewBox={`0 0 ${WIDTH} ${HEIGHT}`} style={{ flexShrink: 0 }}>
      {group === 'forbidden' && (
        <>
          <defs>
            <pattern id={`${id}-hatch`} width={HATCH.step} height={HATCH.step} patternUnits="userSpaceOnUse">
              <path d={`M-1 1 L1 -1 M0 ${HATCH.step} L${HATCH.step} 0 M${HATCH.step - 1} ${HATCH.step + 1} L${HATCH.step + 1} ${HATCH.step - 1}`} stroke={color} strokeWidth={HATCH.width} opacity={PROHIBITED.hatch} />
            </pattern>
            <clipPath id={`${id}-half`}><rect width={WIDTH / 2} height={HEIGHT} /></clipPath>
          </defs>
          <g clipPath={`url(#${id}-half)`}>
            <rect {...box(inset)} stroke="none" fill={color} opacity={PROHIBITED.fill} />
            <rect {...box(inset)} stroke="none" fill={`url(#${id}-hatch)`} />
          </g>
        </>
      )}
      <rect {...box(inset + width / 2 + band / 2)} strokeWidth={band} opacity={BAND.opacity} />
      <rect {...box(inset)} strokeWidth={width} strokeDasharray={dash?.map((part) => part * width).join(' ')} />
    </svg>
  )
}
