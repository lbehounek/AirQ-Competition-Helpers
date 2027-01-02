import React from 'react'
import type { GroundMarkerType } from '@airq/shared-route-core'

// Canvas shapes of FAI precision flying and of the LAA rules for ultralights — own inline SVG
// Each SVG uses viewBox="0 0 100 100", black strokes, no fill

const SVG_CONTENT: Record<GroundMarkerType, string> = {
  // Letters
  LETTER_A: '<path d="M 25 85 L 50 15 L 75 85"/><path d="M 33 62 L 67 62"/>',
  LETTER_C: '<path d="M 75 20 L 25 20 L 25 80 L 75 80"/>',
  LETTER_E: '<path d="M 75 15 L 25 15 L 25 85 L 75 85"/><path d="M 25 50 L 65 50"/>',
  LETTER_F: '<path d="M 25 85 L 25 15 L 75 15"/><path d="M 25 50 L 65 50"/>',
  LETTER_G: '<path d="M 75 20 L 25 20 L 25 80 L 75 80 L 75 50 L 55 50"/>',
  LETTER_I: '<path d="M 30 15 L 70 15"/><path d="M 50 15 L 50 85"/><path d="M 30 85 L 70 85"/>',
  LETTER_K: '<path d="M 25 15 L 25 85"/><path d="M 25 50 L 75 15"/><path d="M 25 50 L 75 85"/>',
  LETTER_L: '<path d="M 25 15 L 25 85 L 75 85"/>',
  LETTER_O: '<rect x="25" y="15" width="50" height="70"/>',
  LETTER_P: '<path d="M 25 85 L 25 15 L 70 15 L 70 50 L 25 50"/>',
  LETTER_R: '<path d="M 25 85 L 25 15 L 70 15 L 70 50 L 25 50"/><path d="M 45 50 L 75 85"/>',
  LETTER_S: '<path d="M 75 20 L 25 20 L 25 50 L 75 50 L 75 80 L 25 80"/>',
  // Symbols
  PARALLELOGRAM: '<path d="M 30 80 L 45 20 L 85 20 L 70 80 Z"/>',
  PI: '<path d="M 20 25 L 80 25"/><path d="M 32 25 L 32 80"/><path d="M 68 25 L 68 80"/>',
  CROSSED_LEGS: '<path d="M 20 30 L 80 30"/><path d="M 50 30 L 25 85"/><path d="M 50 30 L 75 85"/>',
  TRIANGLE: '<path d="M 20 25 L 80 25"/><path d="M 50 25 L 20 85 L 80 85 Z"/>',
  SQUARE_DIAGONAL: '<rect x="20" y="20" width="60" height="60"/><path d="M 20 20 L 80 80"/>',
  SPLIT_RECT: '<rect x="15" y="25" width="70" height="50"/><path d="M 50 25 L 50 75"/>',
  FIGURE_8: '<path d="M 25 15 L 75 15 L 50 50 L 25 15 Z"/><path d="M 25 85 L 75 85 L 50 50 L 25 85 Z"/>',
  SMALL_TRIANGLE: '<path d="M 50 20 L 20 85 L 80 85 Z"/>',
  THREE_BARS: '<path d="M 30 20 L 30 80"/><path d="M 50 20 L 50 80"/><path d="M 70 20 L 70 80"/>',
  TRIANGLE_ON_LINE: '<path d="M 50 35 L 20 70 L 80 70 Z"/><path d="M 20 85 L 80 85"/>',
  PERPENDICULAR: '<path d="M 50 20 L 50 65"/><path d="M 20 65 L 80 65"/><path d="M 20 85 L 80 85"/>',
  WANG: '<path d="M 20 25 L 80 25"/><path d="M 20 50 L 80 50"/><path d="M 20 75 L 80 75"/><path d="M 50 25 L 50 75"/>',
  SLANTED_CROSS: '<path d="M 20 35 L 80 35"/><path d="M 20 65 L 80 65"/><path d="M 20 20 L 80 80"/>',
  HOOK: '<path d="M 25 25 L 60 25 L 60 80 L 95 80"/>',
  // Only in the LAA catalogue for ultralights, art. 2.8.7(e). The letters are laid from 4 m
  // strips like the others; HASH keeps the proportions of its strips: the two bars and the two
  // posts are 0.3 of their length apart.
  LETTER_M: '<path d="M 25 85 L 25 15 L 50 50 L 75 15 L 75 85"/>',
  LETTER_N: '<path d="M 25 85 L 25 15 L 75 85 L 75 15"/>',
  LETTER_V: '<path d="M 25 15 L 50 85 L 75 15"/>',
  LETTER_Z: '<path d="M 25 15 L 75 15 L 25 85 L 75 85"/>',
  HASH: '<path d="M 41 20 L 41 80"/><path d="M 59 20 L 59 80"/><path d="M 20 41 L 80 41"/><path d="M 20 59 L 80 59"/>',
}

const SVG_ATTRS_PRINT_BASE = 'xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" stroke-width="10" fill="none" stroke-linecap="square" stroke-linejoin="miter"'

function lookupSvgContent(type: GroundMarkerType): string {
  // Guard against prototype keys (`toString`, `constructor`, ...) leaking through.
  // Only own keys of the literal SVG_CONTENT record are valid content.
  return Object.prototype.hasOwnProperty.call(SVG_CONTENT, type) ? SVG_CONTENT[type] : ''
}

function GroundMarkerSvg({ type, size = 24 }: { type: GroundMarkerType; size?: number }) {
  const content = lookupSvgContent(type)
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      xmlns="http://www.w3.org/2000/svg"
      stroke="black"
      strokeWidth="5"
      fill="none"
      strokeLinecap="square"
      strokeLinejoin="miter"
      dangerouslySetInnerHTML={{ __html: content }}
    />
  )
}

// Lookup: type → React component
export const GROUND_MARKER_ICON: Record<GroundMarkerType, React.FC<{ size?: number }>> =
  Object.fromEntries(
    Object.keys(SVG_CONTENT).map(type => [
      type,
      ({ size = 24 }: { size?: number }) => <GroundMarkerSvg type={type as GroundMarkerType} size={size} />,
    ])
  ) as Record<GroundMarkerType, React.FC<{ size?: number }>>

// Raw SVG string for canvas print rendering (mapCapture.ts) — double stroke width for print.
// Returns '' for unknown types so callers can detect the miss and surface a warning
// (see mapCapture.ts). The guard uses hasOwnProperty to reject prototype keys.
// `stroke` lets callers pick a color per surface — black for print-on-white
// (mapCapture) and white for KML icons that sit on top of satellite imagery
// (feedback 2026-04-18).
export function groundMarkerSvgString(type: GroundMarkerType, size: number, stroke: string = 'black'): string {
  const content = lookupSvgContent(type)
  if (!content) return ''
  // Attribute value is embedded via string interpolation — keep it to a strict
  // color-token subset (default 'black', otherwise validated by the caller)
  // rather than hand-rolling XML escaping for arbitrary input.
  return `<svg ${SVG_ATTRS_PRINT_BASE} stroke="${stroke}" width="${size}" height="${size}">${content}</svg>`
}

/**
 * Raw FAI-symbol path content for a given marker type, in the same
 * `0 0 100 100` viewBox as `groundMarkerSvgString`. Returns `''` for
 * unknown / prototype-key types. Callers can embed this inside a larger
 * SVG (e.g. the KML pin composite in `groundMarkerPng.ts`) so the
 * symbol renders inline without an intermediate canvas drawImage.
 */
export function groundMarkerSvgInner(type: GroundMarkerType): string {
  return lookupSvgContent(type)
}
