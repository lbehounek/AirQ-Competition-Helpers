import { useCallback, useEffect, useRef, useState } from 'react'
import type { AppMessage } from '../components/MessageSnackbar'
import { useI18n } from '../contexts/I18nContext'
import { classifyFiles } from '../fileDrop/classifyFiles'
import type { CorridorSessionStore } from '../hooks/useCorridorSessionOPFS'

/**
 * The sample competition of local demo builds: whether there is one, loading it on request,
 * and loading it by itself into the competition made for it.
 */
export function useSample({
  competitionId, storage, competitionDir, setMarkers: persistMarkers, importRoute, importPhotos, saveEverything, onImportStarted, onRenamed, showMessage,
}: Pick<CorridorSessionStore, 'storage' | 'competitionDir' | 'setMarkers'> & {
  competitionId: string | null
  importRoute: (files: File[]) => Promise<boolean>
  importPhotos: (files: File[]) => Promise<unknown>
  saveEverything: () => Promise<boolean>
  /** Called before the files are taken in, for a page that is being left (useFinishWork.ts). */
  onImportStarted: () => void
  /** The competition got the name of the sample. */
  onRenamed: (name: string) => void
  showMessage: (message: AppMessage) => void
}) {
  const { t } = useI18n()
  // Whether a sample competition is bundled (local demo builds only).
  const [sampleAvailable, setSampleAvailable] = useState(false)
  useEffect(() => {
    let cancelled = false
    const api = window.electronAPI?.sample
    api?.manifest?.().then(m => { if (!cancelled) setSampleAvailable(!!m?.available) }).catch(() => {})
    return () => { cancelled = true }
  }, [])

  // Load the bundled sample competition (local demo builds) through the normal
  // import pipeline: read each bundled file via Electron, rebuild File objects,
  // and route KML → importRoute, images → importPhotos (same as a manual drop).
  // Returns true only if the sample actually imported — the auto-import effect
  // uses this to decide whether to consume the `.sample-pending` marker, so a
  // failed/early-returned import is retried on the next open instead of being
  // permanently cleared.
  const loadSample = useCallback(async (): Promise<boolean> => {
    const electronAPI = window.electronAPI
    const api = electronAPI?.sample
    if (!api?.manifest || !api?.readFile) return false
    try {
      const manifest = await api.manifest()
      if (!manifest?.available || !manifest.files?.length) return false
      const files: File[] = []
      for (const f of manifest.files) {
        const b64 = await api.readFile(f.name)
        const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0))
        files.push(new File([bytes], f.name, { type: f.type }))
      }
      const { kml, image } = classifyFiles(files)
      onImportStarted()
      const [routeLoaded] = await Promise.all([
        kml.length > 0 ? importRoute(kml) : true,
        importPhotos(image),
      ])
      // Auto-pick the imported sample photos as TRACK photos so the demo is
      // complete end to end: the picks cross the handoff and the Photo Editor
      // shows them (otherwise the editor stays empty — feedback). Only flags
      // un-categorised GPS markers (the freshly-imported sample); operates on the
      // latest markers via the updater, not the closure snapshot.
      const sessionSaved = await persistMarkers(prev =>
        prev.map(m => (m.photoId && !m.flag) ? { ...m, flag: 'pick-track' as const } : m))
      // The imports report their own failures instead of throwing. Without this
      // check the sample would count as loaded and never be retried.
      if (!routeLoaded || !sessionSaved) throw new Error('The sample was not stored')
      // Write ALL picks to the handoff file now, rather than waiting for the debounced
      // [markers] effect. Without this, opening the editor right after import races the
      // 300ms debounce and lands on a partial/empty map-picks.json — the "editor shows
      // only one photo" bug. It builds the course from the live session: `course` of this
      // render is the one from before the import, with other sets (review, 2026-12-30).
      if (!await saveEverything()) throw new Error('The photo selection of the sample was not stored')
      // Mark the competition as a sample/VZOR so it's clearly a demo, not a real
      // competition. Renames the competition + refreshes the header chip.
      const sampleName = t('app.sampleName', { label: manifest.label || 'Plasy Blue' })
      if (electronAPI?.competitions?.rename && competitionId) {
        await electronAPI.competitions.rename(competitionId, sampleName)
        onRenamed(sampleName)
      }
      return true
    } catch (err) {
      console.error('[sample] load failed:', err)
      showMessage({ severity: 'error', text: t('app.loadSampleFailed') })
      return false
    }
  }, [importRoute, importPhotos, persistMarkers, saveEverything, t, competitionId, onImportStarted, onRenamed, showMessage])

  // Auto-import the bundled sample into the preloaded "VZOR – Plasy Blue"
  // competition the first time it's opened (main.js marks it `.sample-pending`).
  // Runs once when the competition storage is ready.
  const sampleAutoImportRef = useRef(false)
  useEffect(() => {
    if (sampleAutoImportRef.current) return
    if (!competitionId || !storage || !competitionDir) return
    const api = window.electronAPI?.sample
    if (!api?.isPending) return
    sampleAutoImportRef.current = true
    void (async () => {
      try {
        if (!(await api.isPending(competitionId))) return
        // Only consume the pending marker if the import actually succeeded —
        // otherwise leave it so the next open retries (loadSample swallows its
        // own errors and resolves either way).
        // The guard stays set: this effect also runs when the route changes, so
        // re-arming it here would import again and again while saving fails.
        if (await loadSample()) await api.clearPending?.(competitionId)
      } catch (e) {
        console.warn('[sample] auto-import failed:', e)
        sampleAutoImportRef.current = false
      }
    })()
  }, [competitionId, storage, competitionDir, loadSample])

  return { sampleAvailable, loadSample }
}
