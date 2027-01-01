import { recall, remember } from '../useRemembered'

const KEY = 'airq.drawing.view'

/** What part of the world a map shows. */
export interface MapView { readonly longitude: number; readonly latitude: number; readonly zoom: number }

/** The whole of Czechia, for the first competition in this browser. */
export const CZECHIA: MapView = { longitude: 15.4, latitude: 49.85, zoom: 6.6 }

/** Where the last course was drawn in this browser; clubs draw around the same airfield again and again. */
export function lastView(): MapView {
  const [longitude, latitude, zoom, ...rest] = (recall(KEY) ?? '').split(' ').map((part) => (part ? Number(part) : NaN))
  const isView = !rest.length && Math.abs(longitude) <= 180 && Math.abs(latitude) <= 85 && zoom >= 0 && zoom <= 22
  return isView ? { longitude, latitude, zoom } : CZECHIA
}

/** Remember the view for the next new competition. To about a kilometre: nobody needs the place of a secret point. */
export const keepView = ({ longitude, latitude, zoom }: MapView): void =>
  remember(KEY, [longitude.toFixed(2), latitude.toFixed(2), Math.min(zoom, 12).toFixed(1)].join(' '))
