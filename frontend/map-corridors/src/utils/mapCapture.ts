import { gl, setEngineAccessToken } from '../mapEngine'
import type { LngLatBoundsLike, StyleSpecification } from 'mapbox-gl'
import type { GeoJSON } from 'geojson'
import { PRESERVE_DRAWING_BUFFER_OPTIONS } from '../config/drawingBuffer'
import { getStyleAttribution, LABEL_OPTIONS, printStyle } from '../config/mapProviders'
import { lineLayers } from '../map/lineLayers'
import { groundMarkerSvgString } from '../components/GroundMarkerIcons'
import type { GroundMarkerType } from '@airq/shared-route-core'
import { PRINT_GROUND_ICON_SIZE, PRINT_MARKER_DOT_RADIUS } from './markerSizes'
import { PrintCancelledError, waitForMap, waitForWholeMap, watchTiles, type WatchedMap } from './printWait'

type OverlayConfig = {
  id: string
  data: GeoJSON
  type: 'line' | 'circle'
  // Mapbox paint/layout shapes are a layer-type-keyed discriminated union;
  // `Record<string, unknown>` is narrow enough to catch typos without enumerating it.
  paint?: Record<string, unknown>
  layout?: Record<string, unknown>
  /** Lines that fit this filter are dashed. */
  dashedWhen?: unknown[]
}

type MarkerConfig = {
  lng: number
  lat: number
  /**
   * Pre-composed pill text (answer-sheet label and/or photo name) — built by
   * `buildPhotoMarkerPrintLabel` at the call site rather than here, so the
   * naming rule stays in one place next to the KML one. Empty/undefined draws
   * a bare dot.
   */
  text?: string
}

type GroundMarkerPrintConfig = {
  lng: number
  lat: number
  type: GroundMarkerType
}

/**
 * A page that is laid out by somebody else than this file: the map sheet (mapSheet/print),
 * which is true to scale and therefore not the map as the library draws it. Without one the
 * course is fitted into an A4 and the picture of the library is the page.
 */
export type PrintPage = {
  /** The finished picture in pixels. */
  width: number
  height: number
  /** The map to draw first, with the north up: its size in pixels, its middle and its zoom. */
  source: { width: number; height: number; center: [number, number]; zoom: number }
  /**
   * How many pixels of the drawn map make one pixel of the finished picture, 1 when left out.
   * With less than 1 the names in the tiles of the base map come out bigger on the paper;
   * lines, points and names drawn here are made thinner by the same number, so that they
   * end as wide on the paper as always.
   */
  detail?: number
  /** Where a place lies on the finished picture. */
  project: (at: [number, number]) => { x: number; y: number }
  /** Lays the drawn map onto the finished picture. */
  draw: (ctx: CanvasRenderingContext2D, drawn: HTMLCanvasElement) => void
  /** How far from the edge of the picture names have to stay, in pixels. */
  edge: number
  /** The map on the page, in pixels. A photo or a sign outside it is not on the sheet and is left out. */
  area: { x: number; y: number; width: number; height: number }
  /** Draws what the page has of its own over everything else, and the credits. */
  finish: (ctx: CanvasRenderingContext2D, credits: string) => void
  /** A page of 300 dpi is a photograph of a map; as a PNG it would be several times bigger. */
  mime: 'image/jpeg'
}

type PrintOptions = {
  /** What the map is fitted to, unless a `page` says where it lies. */
  bbox?: [[number, number], [number, number]] // [[minLng, minLat], [maxLng, maxLat]]
  /** The page to draw, when it is not the course fitted into an A4. */
  page?: PrintPage
  /**
   * `mapbox://` URL, hosted style JSON URL, or an inline `StyleSpecification`: the map on
   * screen. One that may not be printed is replaced here, so that no caller can forget it.
   */
  style: string | StyleSpecification
  /** Whom to credit for that style. A replacement brings its own credit. */
  attribution: string
  /** Whom to credit for the lines of the course; printed with whatever map there is. */
  courseCredit?: string
  accessToken?: string
  overlays: OverlayConfig[]
  markers: MarkerConfig[]
  groundMarkers?: GroundMarkerPrintConfig[]
  /** Gives the print up: the user's "Cancel" (`PrintCancelledError`). */
  signal?: AbortSignal
  /** The user was told how many pictures of the base map are missing and wants the print all the same. */
  acceptsMissing?: boolean
}

// Result of a print capture. `warnings` lists non-fatal issues (e.g. ground-marker
// SVGs that failed to load and were substituted with the diamond fallback) so the
// caller can surface them to the user rather than silently shipping a wrong map.
export type PrintCaptureResult = {
  blob: Blob
  warnings: string[]
  /** The sheet has another base map than the screen (`printStyle`), which the user has to know. */
  isOtherMap: boolean
  /** How many pictures of the base map are missing in it; more than none only when the user accepted that. */
  missing: number
}

/**
 * The graphics card gave up while the print was being drawn, so the picture is
 * empty although every step reported success.
 */
export class PrintContextLostError extends Error {}

// A4 at 300 DPI
const A4_LANDSCAPE = { width: 3508, height: 2480 }
const A4_PORTRAIT = { width: 2480, height: 3508 }
const PADDING = 100 // pixels padding around track in print

/**
 * Keep-out band at the page edges for label pills: 36 px ≈ 3 mm at 300 DPI.
 * Clamping to the exact edge is not enough — consumer printers have an
 * unprintable margin of roughly 3-5 mm, so a name flush against the edge
 * survives the PNG and is then guillotined by the printer, and the photo ends
 * up nameless on the sheet that actually reaches the competitor. Sized to the
 * low end of that range: enough to clear a typical printer, small enough not
 * to shove pills away from their dots.
 */
const PRINT_EDGE_MARGIN_PX = 36

/** A label pill's box: `y` is its CENTRE line, `x` its left text origin. */
export type PrintLabelBox = { x: number; y: number; w: number; h: number }

/**
 * Push overlapping label pills down the page so co-located photos stay legible,
 * returning the resolved centre-`y` for each box **in input order**.
 *
 * Greedy and order-preserving: each pill keeps its natural position unless it
 * would collide with one already placed, in which case it drops by one pill
 * height (+ `gap`) until it is clear. Earlier markers therefore win their spot,
 * which keeps the output stable across prints of the same map — a layout that
 * reshuffled between two prints of one competition would be worse than the
 * overlap it fixes.
 *
 * Pure (no canvas, no DOM) so the packing rule is unit-testable; the caller
 * supplies widths already measured against the print font.
 *
 * Only ever moves pills DOWN, never sideways: the pill must stay visually tied
 * to its dot, and horizontal drift breaks that association faster than a
 * vertical offset does. Nothing is dropped — a missing name on a competition
 * map is worse than a slightly displaced one.
 *
 * @param maxY Bottom edge of the page in canvas pixels. A pill is never nudged
 *   past it. Photos clustered at the southernmost turning point sit near y ≈
 *   2380 on a 2480 px A4, and each nudge is ~50 px — so without this bound the
 *   third and fourth variants of one point walk straight off the sheet, losing
 *   exactly the names this function exists to keep. Overlapping at the page
 *   edge is the lesser evil: still readable, still there.
 */
export function resolveLabelCollisions(
  boxes: PrintLabelBox[],
  gap = 4,
  maxY = Infinity,
): number[] {
  const placed: PrintLabelBox[] = []
  return boxes.map(box => {
    // Clamp the natural position too, not just the nudge: a dot sitting within
    // half a pill of the bottom edge would otherwise start out already
    // overhanging the page and never be corrected, since the loop below only
    // ever moves pills DOWN.
    let y = Math.min(box.y, maxY - box.h / 2)
    // Each nudge clears at least one already-placed pill, so the worst case is
    // one step per prior box — bounded, no runaway on pathological input.
    for (let step = 0; step <= placed.length; step++) {
      const hits = placed.some(p =>
        box.x < p.x + p.w && box.x + box.w > p.x &&
        y - box.h / 2 < p.y + p.h / 2 && y + box.h / 2 > p.y - p.h / 2,
      )
      if (!hits) break
      const nextY = y + box.h + gap
      if (nextY + box.h / 2 > maxY) break
      y = nextY
    }
    placed.push({ ...box, y })
    return y
  })
}

/**
 * Whether a place in the finished picture is to be drawn: anywhere when the course is fitted
 * into an A4, which is made to hold everything; on a `page` only inside its map.
 */
export const isOnPage = (page: Pick<PrintPage, 'area'> | undefined) => ({ x, y }: { x: number; y: number }): boolean =>
  !page || (x >= page.area.x && x <= page.area.x + page.area.width && y >= page.area.y && y <= page.area.y + page.area.height)

/**
 * Render a high-resolution offscreen map at A4 300 DPI.
 * Auto-detects landscape vs portrait from the track bounding box.
 */
export async function captureMapForPrint(options: PrintOptions): Promise<PrintCaptureResult> {
  const { bbox, page, accessToken, overlays, markers } = options
  if (!page && !bbox) throw new Error('Nothing says what part of the map to print')
  const style = printStyle(options.style)
  const attribution = style === options.style ? options.attribution : getStyleAttribution(style)
  const warnings: string[] = []

  const dims = page ? { width: page.source.width, height: page.source.height } : detectOrientation(bbox!)
  /** The finished picture, which only a page of its own makes another size than the drawn map. */
  const out = page ?? dims
  const edge = page?.edge ?? PRINT_EDGE_MARGIN_PX

  // Create hidden container
  const container = document.createElement('div')
  container.style.width = `${dims.width}px`
  container.style.height = `${dims.height}px`
  container.style.position = 'absolute'
  container.style.left = '-9999px'
  container.style.top = '-9999px'
  container.style.visibility = 'hidden'
  document.body.appendChild(container)

  if (accessToken) {
    // Goes to the map library directly instead of through `setProviderToken`, so that
    // a print changes nothing for the map on screen. The caller is expected to
    // pass the same value the rest of the app uses (`getMapboxAccessToken()`), so
    // this is normally a no-op write. If a caller ever passes a different value, the
    // module-scoped `_tokens.mapbox` will briefly lag until the next `setProviderToken`.
    setEngineAccessToken(accessToken)
  }

  // NOTE: mapbox-gl has no `pixelRatio` MapOption (that's MapLibre-only), so
  // the WebGL canvas backing store is always `dims × window.devicePixelRatio`.
  // On Windows display scaling >100% that's up to 2× per axis. We can't stop
  // the oversized render, but the capture below normalizes the exported PNG
  // back to exactly `dims`, so the output size is machine-independent.
  // See config/drawingBuffer.ts for why both context-attribute shapes are
  // passed. Cast for the same reason as there: mapbox-gl's typings do not
  // declare `canvasContextAttributes`, but MapLibre needs it.
  const mapOptions = {
    container,
    style,
    ...PRESERVE_DRAWING_BUFFER_OPTIONS,
    // A style behind an address keeps its own fonts here: this map never changes to another one.
    ...(typeof style !== 'string' && LABEL_OPTIONS),
    interactive: false,
    fadeDuration: 0,
    attributionControl: false,
  } as unknown as ConstructorParameters<typeof gl.Map>[0]

  const map = new gl.Map(mapOptions)

  try {
    // Chromium resets the graphics process when one picture takes it too long, and a
    // whole A4 can on a slow computer. Nothing throws then: the canvas is simply
    // empty, and a blank sheet was saved as a finished print (2026-12-29).
    // Every wait below races against this, because a map without its context never
    // reports 'load' or 'idle': the user waited 15 s for an English timeout message.
    const contextLost = new Promise<never>((_, reject) => {
      map.once('webglcontextlost', () => reject(new PrintContextLostError('The WebGL context was lost during the print')))
    })
    // It may also be lost between two waits; the next one reports it, so the browser
    // must not call it an unhandled error in the meantime.
    contextLost.catch(() => {})

    // Wait for the style to load: as long as the map shows signs of life, not a fixed time (utils/printWait.ts).
    const watched = map as unknown as WatchedMap, tiles = watchTiles(watched)
    await Promise.race([contextLost, waitForMap(watched, 'load', { signal: options.signal })])

    // Boost settlement/place labels so printed A4 maps have prominent town
    // names (feedback 2026-04-18). This only affects vector Mapbox styles —
    // raster styles (Mapy.cz, OSM, ESRI) bake labels into the tile image and
    // can't be re-styled at render time, but Mapy.cz's default Czech label
    // density is already strong enough.
    boostSettlementLabels(map)

    // Fit to track bounds
    if (page) map.jumpTo({ center: page.source.center, zoom: page.source.zoom })
    else map.fitBounds(bbox as LngLatBoundsLike, { padding: PADDING, duration: 0 })
    const project = page ? page.project : (at: [number, number]) => map.project(at)
    /** A width or a size as it has to be drawn to end right in the finished picture. */
    const detail = page?.detail ?? 1
    const sized = (paint: Record<string, unknown>) => Object.fromEntries(Object.entries(paint).map(([key, value]) => (
      [key, typeof value === 'number' && /-(width|radius)$/.test(key) ? value * detail : value])))

    // Add GeoJSON overlays (track line, gates, exact-point labels)
    for (const ov of overlays) {
      map.addSource(ov.id, { type: 'geojson', data: ov.data })

      if (ov.type === 'line') {
        const isTrack = ov.id === 'uploaded-geojson'
        const basePaint = { 'line-color': '#00b3ff', 'line-width': 8, ...(ov.paint || {}) }
        // Boost line widths for print legibility
        const printPaint = isTrack
          ? { ...basePaint, 'line-width': 12 }
          : { ...basePaint, 'line-width': Math.max(6, (basePaint['line-width'] as number) * 4) }
        for (const layer of lineLayers({ ...ov, paint: sized(printPaint) })) map.addLayer({ ...layer, source: ov.id } as Parameters<typeof map.addLayer>[0])
      } else if (ov.type === 'circle') {
        map.addLayer({
          id: `${ov.id}-circles`,
          type: 'circle',
          source: ov.id,
          paint: sized({ 'circle-radius': 0, 'circle-color': '#000000', ...(ov.paint || {}) }),
        })
        map.addLayer({
          id: `${ov.id}-labels`,
          type: 'symbol',
          source: ov.id,
          paint: sized({ 'text-color': '#000000', 'text-halo-color': '#ffffff', 'text-halo-width': 4 }),
          layout: {
            'text-field': ['get', 'name'],
            'text-font': ['Open Sans Regular', 'Arial Unicode MS Regular'],
            'text-size': 36 * detail,
            'text-offset': [0, -2],
            'text-anchor': 'bottom',
            'text-allow-overlap': true,
            'text-ignore-placement': true,
            ...(ov.layout ?? {}),
          },
        })
      }
    }

    // Wait for all tiles + layers to render. Tiles that failed are asked for again; a map
    // that stays incomplete is refused instead of being printed with blurred blocks in it.
    const missing = await Promise.race([contextLost, waitForWholeMap(watched, tiles, { signal: options.signal, acceptsMissing: options.acceptsMissing })])
    tiles.stop()

    // Capture the WebGL canvas, normalized to exactly `dims` (A4 @ 300 DPI).
    // The backing store may be devicePixelRatio× larger (see the Map options
    // note above); drawing it scaled into a dims-sized canvas keeps the PNG
    // byte size machine-independent. The old canvas-sized export produced a
    // 4× -pixel PNG on 200% Windows scaling, blowing past the desktop app's
    // IPC size cap ("Image data too large") — and when the store IS larger,
    // this is supersampling, so print quality doesn't suffer.
    const mapCanvas = map.getCanvas()
    const offscreen = document.createElement('canvas')
    offscreen.width = out.width
    offscreen.height = out.height
    const ctx = offscreen.getContext('2d')
    if (!ctx) throw new Error('Failed to create 2D canvas context — image may be too large for this device')
    if (page) page.draw(ctx, mapCanvas)
    else ctx.drawImage(mapCanvas, 0, 0, dims.width, dims.height)

    // With the output normalized to `dims`, `map.project()` CSS-pixel coords
    // map 1:1 onto the offscreen canvas. Kept as named constants because the
    // marker/label math below was originally written against a variable
    // canvas-to-CSS ratio and reads better with the factor visible.
    const scaleX = 1
    const scaleY = 1

    // Composite photo markers. Screen now uses 12px diameter (was 8); print
    // was originally tuned to 20px (10px radius) after the 2026-04-18 round
    // when 36px looked too dominant on A4, then bumped +50% to 30px (15px
    // radius) at the 2026-05-10 round to match the ground-marker bump. Both
    // values now live in `markerSizes.ts` as the single source of truth.
    const markerRadius = PRINT_MARKER_DOT_RADIUS * scaleX
    const fontSize = Math.round(42 * scaleX)

    // Dots first, then every pill on top — otherwise a nudged pill belonging to
    // one photo can be overdrawn by a later photo's dot.
    // On a page of its own only what lies on its map: the names of photos far off the sheet
    // were clamped to its frame, a row of names of places that are not on the paper (2027-01-02).
    const projected = markers.map(m => {
      const px = project([m.lng, m.lat])
      return { text: m.text, x: px.x * scaleX, y: px.y * scaleY }
    }).filter(isOnPage(page))

    for (const p of projected) {
      // Yellow circle with dark border
      ctx.beginPath()
      ctx.arc(p.x, p.y, markerRadius, 0, Math.PI * 2)
      ctx.fillStyle = '#FFFF00'
      ctx.fill()
      ctx.strokeStyle = '#333333'
      ctx.lineWidth = 1.5 * scaleX
      ctx.stroke()
    }

    // Label pills. Measuring needs the final font set on the context.
    ctx.font = `bold ${fontSize}px Arial, sans-serif`
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    const padX = 4 * scaleX
    const padY = 2 * scaleY
    const pillH = fontSize + padY * 2

    // Unlike the live map, the print projects raw coordinates with no marker
    // fan (markerFan.ts), so photos shot at the same turning point land on the
    // same pixel. Bare dots merely overlapped; text would render as an
    // unreadable pile, so pills that collide get pushed down the page.
    const pills = projected
      .filter(p => p.text)
      .map(p => {
        const text = p.text as string
        const w = ctx.measureText(text).width + padX * 2
        return {
          text,
          // Clamped inside the printable area: renames allow 200 characters,
          // and even a plain `DSC_0123.JPG` is ~300 px wide at this font — a
          // photo near the right edge would otherwise print its name off the
          // sheet, which loses it just as completely as never drawing it.
          //
          // The outer Math.max is the floor, and it is not redundant: a name
          // WIDER than the page makes the right-edge term negative, and
          // without the floor the pill is drawn far off the left edge and
          // disappears entirely — a worse outcome than the overflow it was
          // meant to prevent, and the very failure this feature exists to fix.
          // A too-wide name now starts at the margin and runs off the right,
          // so the first ~80 characters stay readable.
          x: Math.max(
            padX + edge,
            Math.min(
              p.x + markerRadius + 4 * scaleX,
              out.width - w - padX - edge,
            ),
          ),
          y: p.y,
          w,
          h: pillH,
        }
      })
    const pillYs = resolveLabelCollisions(
      pills, Math.round(4 * scaleY), out.height - edge,
    )

    pills.forEach((pill, i) => {
      const y = pillYs[i]
      ctx.fillStyle = 'rgba(255, 255, 255, 0.85)'
      ctx.beginPath()
      ctx.roundRect(pill.x - padX, y - pill.h / 2, pill.w, pill.h, 4 * scaleX)
      ctx.fill()
      ctx.strokeStyle = '#e5e7eb'
      ctx.lineWidth = 1 * scaleX
      ctx.stroke()
      ctx.fillStyle = '#111111'
      ctx.fillText(pill.text, pill.x, y)
    })

    // Composite ground markers (SVG icons).
    // SVG load failures are collected into `warnings` so the caller can surface them —
    // silently substituting a diamond for the wrong shape on a printed competition map
    // is a correctness bug, not a cosmetic one.
    const gms = options.groundMarkers || []
    if (gms.length) {
      // Base icon size originally tuned (40) so the two symbol types read at
      // similar visual weight on A4 (feedback 2026-04-18). Bumped +50% to 60
      // (feedback 2026-05-10) — markers were undersized on print.
      const iconSize = Math.round(PRINT_GROUND_ICON_SIZE * scaleX)
      const uniqueTypes = [...new Set(gms.map(gm => gm.type))]
      const gmImages = new Map<GroundMarkerType, HTMLImageElement>()
      const failedTypes = new Set<GroundMarkerType>()
      await Promise.all(uniqueTypes.map(async (type) => {
        const svgStr = groundMarkerSvgString(type, iconSize)
        if (!svgStr) {
          failedTypes.add(type)
          warnings.push(`Unknown ground marker type "${type}" — rendered as fallback diamond`)
          return
        }
        try {
          const dataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgStr)}`
          const img = new Image()
          await new Promise<void>((resolve, reject) => {
            img.onload = () => resolve()
            img.onerror = () => reject(new Error(`image onerror for ${type}`))
            img.src = dataUrl
          })
          gmImages.set(type, img)
        } catch (err) {
          failedTypes.add(type)
          const reason = err instanceof Error ? err.message : String(err)
          warnings.push(`Failed to rasterize ground marker "${type}" (${reason}) — rendered as fallback diamond`)
        }
      }))
      if (failedTypes.size) {
        console.warn('[mapCapture] Ground marker SVG load failures:', Array.from(failedTypes))
      }
      // Match the on-screen layout: 8px dot at the true point, icon in a white
      // pill offset to the upper-right (feedback 2026-04-18 — the icon was
      // previously centered on the point and obscured the exact position).
      const iconPad = 4 * scaleX
      const pillRadius = 4 * scaleX
      for (const gm of gms) {
        const px = project([gm.lng, gm.lat])
        const x = px.x * scaleX
        const y = px.y * scaleY
        if (!isOnPage(page)({ x, y })) continue
        // Yellow dot marks the exact position.
        ctx.beginPath()
        ctx.arc(x, y, markerRadius, 0, Math.PI * 2)
        ctx.fillStyle = '#FFFF00'
        ctx.fill()
        ctx.strokeStyle = '#333333'
        ctx.lineWidth = 1.5 * scaleX
        ctx.stroke()

        const img = gmImages.get(gm.type)
        if (img) {
          // Offset the icon pill up and to the right of the dot. The pill's
          // left edge sits at `markerRadius + iconPad` from the dot; its
          // vertical midline is raised ~60% of the icon height so the pill
          // never overlaps the dot itself.
          const pillW = img.width + iconPad * 2
          const pillH = img.height + iconPad * 2
          const pillLeft = x + markerRadius + iconPad
          const pillTop = y - pillH * 0.6 - markerRadius * 0.5
          ctx.fillStyle = 'rgba(255, 255, 255, 0.9)'
          ctx.beginPath()
          ctx.roundRect(pillLeft, pillTop, pillW, pillH, pillRadius)
          ctx.fill()
          ctx.strokeStyle = '#e5e7eb'
          ctx.lineWidth = 1 * scaleX
          ctx.stroke()
          ctx.drawImage(img, pillLeft + iconPad, pillTop + iconPad, img.width, img.height)
        } else {
          // Fallback: orange diamond offset to the right (shape unavailable — see `warnings`)
          const r = 24 * scaleX
          const cx = x + markerRadius + iconPad + r
          const cy = y - r * 0.4 - markerRadius * 0.5
          ctx.beginPath()
          ctx.moveTo(cx, cy - r)
          ctx.lineTo(cx + r, cy)
          ctx.lineTo(cx, cy + r)
          ctx.lineTo(cx - r, cy)
          ctx.closePath()
          ctx.fillStyle = '#FF9800'
          ctx.fill()
          ctx.strokeStyle = '#333'
          ctx.lineWidth = 1 * scaleX
          ctx.stroke()
        }
      }
    }

    // Whom to credit. 22 px are 1.9 mm on the paper; with the 10 px of before 2026-12-30
    // nobody could read it.
    const attrSize = Math.round(22 * scaleX)
    const credits = [attribution, options.courseCredit].filter(Boolean).join(' · ')
    if (page) {
      page.finish(ctx, credits)
    } else {
      ctx.font = `${attrSize}px Arial, sans-serif`
      ctx.textAlign = 'right'
      ctx.textBaseline = 'bottom'
      const [creditX, creditY] = [offscreen.width - PRINT_EDGE_MARGIN_PX, offscreen.height - PRINT_EDGE_MARGIN_PX / 2]
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)'
      ctx.lineWidth = 5 * scaleX
      ctx.strokeText(credits, creditX, creditY)
      ctx.fillStyle = 'rgba(0, 0, 0, 0.7)'
      ctx.fillText(credits, creditX, creditY)
    }

    const encoded = new Promise<Blob>((resolve, reject) => {
      offscreen.toBlob(b => {
        if (b) resolve(b)
        else reject(new Error('Canvas toBlob returned null'))
      }, page?.mime ?? 'image/png', 0.92)
    })
    // Making the PNG waits for the drawing, so a reset during it is known by its end.
    // `contextLost` comes first in the race: a loss wins over a finished (blank) PNG.
    const blob = await Promise.race([contextLost, encoded])
    // Given up while the picture was being made: nothing may come of it any more.
    if (options.signal?.aborted) throw new PrintCancelledError('The print was cancelled')
    return { blob, warnings, isOtherMap: style !== options.style, missing }
  } finally {
    map.remove()
    document.body.removeChild(container)
  }
}

/** Detect landscape vs portrait from bbox aspect ratio, adjusted for Mercator projection. */
export function detectOrientation(bbox: [[number, number], [number, number]]) {
  const midLat = (bbox[0][1] + bbox[1][1]) / 2
  const lngSpan = Math.abs(bbox[1][0] - bbox[0][0]) * Math.cos(midLat * Math.PI / 180)
  const latSpan = Math.abs(bbox[1][1] - bbox[0][1])
  return lngSpan >= latSpan ? A4_LANDSCAPE : A4_PORTRAIT
}

/**
 * Vector Mapbox styles expose town / village labels as symbol layers whose
 * ids contain "settlement" or "place". Bump their `text-size` by 1.8× and
 * widen the halo so small towns don't disappear at print scale.
 *
 * Silent on raster styles (no matching layers). Silent on any layer whose
 * existing `text-size` is an expression we can't multiply — better to leave
 * it unchanged than throw and lose the whole print.
 */
export function boostSettlementLabels(map: import('mapbox-gl').Map): void {
  const style = map.getStyle?.()
  if (!style || !Array.isArray(style.layers)) return
  const targetIdFragments = ['settlement', 'place-label', 'place_label', 'town-label', 'city-label']
  for (const layer of style.layers) {
    if (layer.type !== 'symbol') continue
    const id = String(layer.id)
    if (!targetIdFragments.some(frag => id.includes(frag))) continue

    // Split the three property writes so a failure on one doesn't skip the
    // others. Previously a single try/catch could leave a layer with boosted
    // text but no halo, making small towns unreadable on satellite imagery.
    let sizeBoosted = false
    try {
      const curr = map.getLayoutProperty(id, 'text-size')
      if (curr === undefined) {
        // Default Mapbox text-size applies; wrapping `undefined` in an
        // expression ('*', 1.8, undefined) would produce an invalid spec.
        // Skip rather than silently crashing the layer.
      } else {
        // Wrap existing value in a multiply expression so zoom-dependent
        // ramps keep their shape — just scaled up.
        const boosted = typeof curr === 'number' ? curr * 1.8 : ['*', 1.8, curr]
        map.setLayoutProperty(id, 'text-size', boosted as unknown as number)
        sizeBoosted = true
      }
    } catch (err) {
      console.warn(`[mapCapture] boostSettlementLabels: text-size failed for layer "${id}":`, err)
    }

    try {
      map.setPaintProperty(id, 'text-halo-width', 2)
      map.setPaintProperty(id, 'text-halo-color', '#ffffff')
    } catch (err) {
      console.warn(`[mapCapture] boostSettlementLabels: halo failed for layer "${id}" (size boosted: ${sizeBoosted}):`, err)
    }
  }
}

export function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms)
    promise.then(
      val => { clearTimeout(timer); resolve(val) },
      err => { clearTimeout(timer); reject(err) }
    )
  })
}
