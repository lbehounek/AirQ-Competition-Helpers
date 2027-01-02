// Measuring a printed map sheet: the PDF is taken apart and its picture is looked at pixel
// by pixel, in the browser that made it, so the test needs no program besides Playwright.
import type { Page } from '@playwright/test'

/** The page of a PDF written by the app: its size in millimetres, where the picture lies on it, and the picture. */
export function readSheetPdf(pdf: Buffer) {
  const text = pdf.toString('latin1'), mm = (points: string) => (Number(points) * 25.4) / 72
  const box = /\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/.exec(text)!
  // "q a 0 0 d e f cm /Map Do Q": the picture is stretched to a × d points from (e, f).
  const placed = /q ([\d.]+) 0 0 ([\d.]+) ([\d.]+) ([\d.]+) cm \/Map Do Q/.exec(text)!
  const size = /\/Width (\d+) \/Height (\d+)/.exec(text)!
  const from = text.indexOf('stream\n', text.indexOf('/DCTDecode')) + 7, length = Number(/\/Length (\d+)/.exec(text.slice(text.indexOf('/DCTDecode') - 200))![1])
  return {
    pageMm: { width: mm(box[1]), height: mm(box[2]) },
    pictureMm: { width: mm(placed[1]), height: mm(placed[2]), x: mm(placed[3]), y: mm(placed[4]) },
    pixels: { width: Number(size[1]), height: Number(size[2]) },
    isPrintedAsIs: text.includes('/PrintScaling /None'),
    jpeg: pdf.subarray(from, from + length),
  }
}

export interface Seen {
  /** The middles of the white discs that mark the points of the course, in pixels, from the west. */
  discs: { x: number; y: number; pixels: number }[]
  /** The first and the last dark pixel of the row and of the column through the middle: the frame of the map. */
  frame: { left: number; right: number; top: number; bottom: number }
  width: number
  height: number
}

/**
 * Look at the picture of a sheet. The points of a course are white discs inside a dark blue
 * ring; the middle of each disc is where the point was printed. White pixels that touch are
 * one piece, and a piece is a disc when it is as big and as round as one.
 */
export function lookAt(page: Page, jpeg: Buffer, paperWidthMm: number): Promise<Seen> {
  return page.evaluate(async ([base64, paperWidthMm]) => {
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))
    const picture = await createImageBitmap(new Blob([bytes], { type: 'image/jpeg' }))
    const { width, height } = picture, canvas = new OffscreenCanvas(width, height), ctx = canvas.getContext('2d', { willReadFrequently: true })!
    ctx.drawImage(picture, 0, 0)
    const { data } = ctx.getImageData(0, 0, width, height)
    const isWhite = (i: number) => data[i * 4] > 232 && data[i * 4 + 1] > 232 && data[i * 4 + 2] > 232
    const isDark = (i: number) => data[i * 4] < 90 && data[i * 4 + 1] < 90 && data[i * 4 + 2] < 90
    const perMm = width / paperWidthMm
    const seen = new Uint8Array(width * height), discs: { x: number; y: number; pixels: number }[] = []
    for (let start = 0; start < width * height; start += 1) {
      if (seen[start] || !isWhite(start)) continue
      let pixels = 0, sumX = 0, sumY = 0, left = width, right = 0, top = height, bottom = 0
      const todo = [start]
      seen[start] = 1
      while (todo.length) {
        const at = todo.pop()!, x = at % width, y = (at - x) / width
        pixels += 1; sumX += x; sumY += y
        left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y)
        for (const next of [at - 1, at + 1, at - width, at + width]) {
          if (next < 0 || next >= width * height || seen[next] || Math.abs((next % width) - x) > 1 || !isWhite(next)) continue
          seen[next] = 1
          todo.push(next)
        }
      }
      // A disc: 1.9 mm across, as high as wide, and filling π/4 of the square around it. The
      // white inside a letter is smaller and no circle; the white of the paper is far bigger.
      const w = right - left + 1, h = bottom - top + 1, across = Math.max(w, h) / perMm
      if (across > 1.3 && across < 2.6 && Math.abs(w - h) <= 3 && pixels / (w * h) > 0.68 && pixels / (w * h) < 0.9) discs.push({ x: sumX / pixels + 0.5, y: sumY / pixels + 0.5, pixels })
    }
    const row = Math.floor(height / 2) * width, column = Math.floor(width / 2)
    const across = Array.from({ length: width }, (_, x) => x).filter((x) => isDark(row + x))
    const down = Array.from({ length: height }, (_, y) => y).filter((y) => isDark(y * width + column))
    return { discs: discs.sort((a, b) => a.x - b.x), frame: { left: across[0], right: across.at(-1)! + 1, top: down[0], bottom: down.at(-1)! + 1 }, width, height }
  }, [jpeg.toString('base64'), paperWidthMm] as const)
}

/**
 * Metres between two places on the WGS84 ellipsoid, by Vincenty's inverse formula: what a
 * surveyor would measure, and nothing the app computes its sheets with.
 */
export function metresBetween([lng1, lat1]: readonly [number, number], [lng2, lat2]: readonly [number, number]): number {
  const a = 6378137, f = 1 / 298.257223563, b = a * (1 - f), rad = Math.PI / 180
  const U1 = Math.atan((1 - f) * Math.tan(lat1 * rad)), U2 = Math.atan((1 - f) * Math.tan(lat2 * rad)), L = (lng2 - lng1) * rad
  let lambda = L, sinSigma = 0, cosSigma = 0, sigma = 0, cosSqAlpha = 0, cos2SigmaM = 0
  for (let i = 0; i < 100; i += 1) {
    const sinLambda = Math.sin(lambda), cosLambda = Math.cos(lambda)
    sinSigma = Math.hypot(Math.cos(U2) * sinLambda, Math.cos(U1) * Math.sin(U2) - Math.sin(U1) * Math.cos(U2) * cosLambda)
    cosSigma = Math.sin(U1) * Math.sin(U2) + Math.cos(U1) * Math.cos(U2) * cosLambda
    sigma = Math.atan2(sinSigma, cosSigma)
    const sinAlpha = (Math.cos(U1) * Math.cos(U2) * sinLambda) / sinSigma
    cosSqAlpha = 1 - sinAlpha ** 2
    cos2SigmaM = cosSigma - (2 * Math.sin(U1) * Math.sin(U2)) / cosSqAlpha
    const C = (f / 16) * cosSqAlpha * (4 + f * (4 - 3 * cosSqAlpha)), before = lambda
    lambda = L + (1 - C) * f * sinAlpha * (sigma + C * sinSigma * (cos2SigmaM + C * cosSigma * (-1 + 2 * cos2SigmaM ** 2)))
    if (Math.abs(lambda - before) < 1e-12) break
  }
  const uSq = (cosSqAlpha * (a * a - b * b)) / (b * b)
  const A = 1 + (uSq / 16384) * (4096 + uSq * (-768 + uSq * (320 - 175 * uSq))), B = (uSq / 1024) * (256 + uSq * (-128 + uSq * (74 - 47 * uSq)))
  const deltaSigma = B * sinSigma * (cos2SigmaM + (B / 4) * (cosSigma * (-1 + 2 * cos2SigmaM ** 2) - (B / 6) * cos2SigmaM * (-3 + 4 * sinSigma ** 2) * (-3 + 4 * cos2SigmaM ** 2)))
  return b * A * (sigma - deltaSigma)
}
