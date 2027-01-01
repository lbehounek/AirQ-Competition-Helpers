import { OSM_CREDIT } from '@airq/shared-route-network'

const SYMBOLS: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }

/**
 * A credit for the map on screen. Both libraries read it as HTML, so a name out of somebody's
 * file is written as plain text, and only the credit of OpenStreetMap becomes a link: its
 * licence asks for one wherever it can be clicked. The print has the words alone.
 */
export const creditHtml = (credit: string): string => credit
  .replace(/[&<>"]/g, (symbol) => SYMBOLS[symbol])
  .replaceAll(OSM_CREDIT, `<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">${OSM_CREDIT}</a>`)
