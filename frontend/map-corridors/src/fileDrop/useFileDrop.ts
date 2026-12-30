import { useCallback, useState } from 'react'

/** Whether files are being dragged, as opposed to a photo or ground marker from the toolbar. */
function isFileDrag(e: React.DragEvent): boolean {
  const types: readonly string[] = e.dataTransfer?.types ? Array.from(e.dataTransfer.types) : []
  const isMarkerDrag = types.includes('application/x-photo-marker') || types.includes('application/x-ground-marker')
  return (types.includes('Files') || types.includes('public.file-url')) && !isMarkerDrag
}

/** The dropped files. `items` first: it leaves out dragged text and links. */
function filesOf(dt: DataTransfer): File[] {
  if (dt.items && dt.items.length) {
    return Array.from(dt.items).flatMap(item => (item.kind === 'file' ? item.getAsFile() ?? [] : []))
  }
  return Array.from(dt.files ?? [])
}

/**
 * Files dropped on an element: spread `dropHandlers` on it and show the hint while
 * `isDragOver`. While `disabled` there is no hint, but a drop is still taken over, so
 * that the browser does not open the file in place of the app; `onFiles` decides.
 */
export function useFileDrop({ disabled, onFiles }: { disabled: boolean; onFiles: (files: File[]) => Promise<void> }) {
  const [isDragOver, setIsDragOver] = useState(false)

  const onDragOver = useCallback((e: React.DragEvent) => {
    if (!isFileDrag(e)) return
    e.preventDefault()
    e.stopPropagation()
    // No invitation to drop while a drop would be ignored; see `importFiles` in App.tsx.
    if (!isDragOver && !disabled) setIsDragOver(true)
  }, [isDragOver, disabled])

  const onDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    setIsDragOver(false)
  }, [])

  const onDrop = useCallback(async (e: React.DragEvent) => {
    if (!isFileDrag(e)) return
    e.preventDefault()
    e.stopPropagation()
    setIsDragOver(false)
    await onFiles(filesOf(e.dataTransfer))
  }, [onFiles])

  return { isDragOver, dropHandlers: { onDragOver, onDragEnter: onDragOver, onDragLeave, onDrop } }
}
