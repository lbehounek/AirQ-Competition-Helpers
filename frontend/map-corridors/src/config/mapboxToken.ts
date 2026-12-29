/**
 * The Mapbox token of this window: the one from the desktop settings, otherwise the
 * one of the build. Null when there is none or the settings cannot be read.
 */
export async function readMapboxToken(): Promise<string | null> {
  let saved: string | undefined
  try {
    saved = await window.electronAPI?.getConfig?.('mapboxToken')
  } catch (err) {
    console.warn('[map tokens] getConfig("mapboxToken") failed, falling back to env:', err)
  }
  // Vite inlines this only when it is written out exactly like this.
  return saved?.trim() || import.meta.env.VITE_MAPBOX_TOKEN || null
}
