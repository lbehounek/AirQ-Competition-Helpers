import { METRES_PER, type LengthUnit } from '@airq/shared-discipline'
import type { PrintPage } from '../../utils/mapCapture'
import type { LngLat } from '@airq/shared-route-network'
import { barOf, type PagePlan } from './pagePlan'
import { placeNames } from './pointNames'

/** What is written on the page besides the map. */
export interface PageWords {
  /** "1 : 200 000". */
  scale: string
  /** What stands beside the scale: the name of the competition and the advice to print at 100 %. */
  caption: string
  /** The units of the scale bars, from the top; kilometres and nautical miles when nobody says. */
  bars?: readonly LengthUnit[]
}

/** A point of the course to name on the page, with where its legs leave it. */
export interface PagePoint { name: string; at: LngLat; towards: readonly LngLat[] }

const FONT = 'Arial, Helvetica, sans-serif'
const NAVY = '#1a237e'
/** Where the scale bars are on the white card, in millimetres from its top, and how far under the last one it ends. */
const BARS_MM = [8.6, 14.4], UNDER_BARS_MM = 3.1

/**
 * The names of the points, each on a white plate with the blue edge of its point: as on the
 * screen, and readable on any map under it. 3.2 mm letters, a little more than the names of
 * towns, because these are what the page is read for.
 */
function nameThePoints(ctx: CanvasRenderingContext2D, points: readonly PagePoint[], { perMm, map, project }: PagePlan): void {
  ctx.font = `bold ${3.2 * perMm}px ${FONT}`
  const spot = (at: LngLat): [number, number] => { const { x, y } = project([at[0], at[1]]); return [x, y] }
  const spots = points.map(({ name, at, towards }) => ({ name, x: spot(at)[0], y: spot(at)[1], towards: towards.map(spot) }))
  const plates = placeNames(spots, (name) => ({ width: ctx.measureText(name).width + 2.4 * perMm, height: 5 * perMm }), 2.8 * perMm, map)
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.lineWidth = 0.35 * perMm
  for (const { name, x, y, width, height } of plates) {
    ctx.beginPath()
    if (ctx.roundRect) ctx.roundRect(x, y, width, height, 1.2 * perMm); else ctx.rect(x, y, width, height)
    ctx.fillStyle = '#fff'
    ctx.fill()
    ctx.strokeStyle = NAVY
    ctx.stroke()
    ctx.fillStyle = NAVY
    ctx.fillText(name, x + width / 2, y + height / 2 + 0.15 * perMm)
  }
}

/** Lay the drawn map onto the page, cell by cell. */
function layMap(ctx: CanvasRenderingContext2D, drawn: HTMLCanvasElement, { cells, source }: PagePlan): void {
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  for (const { x, y, width, height, matrix } of cells) {
    ctx.save()
    ctx.beginPath()
    ctx.rect(x, y, width, height)
    ctx.clip()
    ctx.setTransform(...matrix)
    // In the pixels of the plan, however many the graphics card really drew (a screen of 200 % draws four times as many).
    ctx.drawImage(drawn, 0, 0, source.width, source.height)
    ctx.restore()
  }
}

/** One scale bar with its numbers above it: black and white parts, as on a printed chart. */
function bar(ctx: CanvasRenderingContext2D, x: number, y: number, perMm: number, lengthMm: number, parts: number, total: number, unit: string): void {
  const height = 1.1 * perMm, part = (lengthMm * perMm) / parts
  ctx.lineWidth = 0.15 * perMm
  ctx.strokeStyle = '#000'
  for (let i = 0; i < parts; i += 1) {
    ctx.fillStyle = i % 2 ? '#fff' : '#000'
    ctx.fillRect(x + i * part, y, part, height)
  }
  ctx.strokeRect(x, y, lengthMm * perMm, height)
  ctx.fillStyle = '#000'
  ctx.font = `${2.3 * perMm}px ${FONT}`
  ctx.textBaseline = 'bottom'
  ctx.textAlign = 'center'
  ctx.fillText('0', x, y - 0.3 * perMm)
  ctx.fillText(`${total}\u00A0${unit}`, x + lengthMm * perMm, y - 0.3 * perMm)
}

/**
 * What the print of a map needs to draw the page of a sheet (utils/mapCapture.ts): the
 * drawn map is laid onto the page, the white band for the printer is cleared, and the map
 * gets its frame, its scale with a bar in every unit asked for, and the credits. `points` are
 * named here; a caller that lets the map library write the names gives none.
 */
export function pageFor(plan: PagePlan, scale: number, words: PageWords, points: readonly PagePoint[] = []): PrintPage {
  const { perMm, map } = plan
  return {
    width: plan.width, height: plan.height, detail: plan.detail, source: { ...plan.source, center: [plan.source.center[0], plan.source.center[1]] },
    project: ([lng, lat]) => plan.project([lng, lat]),
    // Names stay clear of the frame by 3 mm.
    edge: Math.round(map.x + 3 * perMm),
    mime: 'image/jpeg',
    draw: (ctx, drawn) => layMap(ctx, drawn, plan),
    finish: (ctx, credits) => {
      nameThePoints(ctx, points, plan)
      // Whatever was drawn over the edge of the map, such as the name of a photo, ends at the frame.
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, plan.width, map.y)
      ctx.fillRect(0, map.y + map.height, plan.width, plan.height - map.y - map.height)
      ctx.fillRect(0, 0, map.x, plan.height)
      ctx.fillRect(map.x + map.width, 0, plan.width - map.x - map.width, plan.height)
      ctx.strokeStyle = '#000'
      ctx.lineWidth = 0.25 * perMm
      ctx.strokeRect(map.x, map.y, map.width, map.height)

      // The scale, in the lower left corner of the map on a white card.
      const bars = (words.bars ?? ['km', 'NM']).map((unit, i) => {
        const { lengthM, parts } = barOf(scale, METRES_PER[unit])
        return { unit, parts, total: lengthM / METRES_PER[unit], lengthMm: (lengthM * 1000) / scale, topMm: BARS_MM[i] }
      })
      const pad = 2 * perMm, cardWidth = Math.max(...bars.map(({ lengthMm }) => lengthMm)) * perMm + 2 * pad + 8 * perMm
      const cardHeight = (bars[bars.length - 1].topMm + UNDER_BARS_MM) * perMm
      const left = map.x + 3 * perMm, top = map.y + map.height - 3 * perMm - cardHeight
      ctx.fillStyle = 'rgba(255, 255, 255, 0.92)'
      ctx.fillRect(left, top, cardWidth, cardHeight)
      ctx.lineWidth = 0.12 * perMm
      ctx.strokeRect(left, top, cardWidth, cardHeight)
      ctx.fillStyle = '#000'
      ctx.textAlign = 'left'
      ctx.textBaseline = 'top'
      ctx.font = `bold ${3 * perMm}px ${FONT}`
      ctx.fillText(words.scale, left + pad, top + 1.6 * perMm)
      const afterScale = ctx.measureText(words.scale).width
      ctx.font = `${2.1 * perMm}px ${FONT}`
      ctx.fillStyle = '#333'
      ctx.fillText(words.caption, left + pad + afterScale + 2 * perMm, top + 2.3 * perMm, cardWidth - 2 * pad - afterScale - 2 * perMm)
      for (const { unit, parts, total, lengthMm, topMm } of bars) bar(ctx, left + pad + 1 * perMm, top + topMm * perMm, perMm, lengthMm, parts, total, unit)

      // Whom to credit, in the lower right corner; 1.9 mm high, the least that can be read.
      ctx.font = `${1.9 * perMm}px ${FONT}`
      ctx.textAlign = 'right'
      ctx.textBaseline = 'bottom'
      const room = map.width - cardWidth - 9 * perMm, creditWidth = Math.min(ctx.measureText(credits).width, room)
      ctx.fillStyle = 'rgba(255, 255, 255, 0.85)'
      ctx.fillRect(map.x + map.width - creditWidth - 3 * perMm, map.y + map.height - 4.4 * perMm, creditWidth + 2.4 * perMm, 3.8 * perMm)
      ctx.fillStyle = 'rgba(0, 0, 0, 0.8)'
      ctx.fillText(credits, map.x + map.width - 1.8 * perMm, map.y + map.height - 1.2 * perMm, room)
    },
  }
}
