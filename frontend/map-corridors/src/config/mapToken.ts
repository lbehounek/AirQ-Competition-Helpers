/**
 * The key of one map service in this window: the one from the settings of the Windows
 * app, otherwise the one of the build. Null when there is none; settings that cannot be
 * read count as empty. Saving is only in the Windows app, in a window of its own.
 */
export async function readMapToken(service: 'mapbox' | 'mapy'): Promise<string | null> {
  const setting = `${service}Token` as const
  let saved: string | undefined
  try {
    saved = await window.electronAPI?.getConfig?.(setting)
  } catch (err) {
    console.warn(`[map tokens] getConfig("${setting}") failed, falling back to env:`, err)
  }
  // Vite inlines these only when they are written out exactly like this.
  const ofTheBuild = service === 'mapbox' ? import.meta.env.VITE_MAPBOX_TOKEN : import.meta.env.VITE_MAPYCZ_TOKEN
  return saved?.trim() || ofTheBuild || null
}
