import { useCallback, useRef } from 'react'
import { Box, Dialog, DialogContent, IconButton, Table, TableBody, TableCell, TableHead, TableRow, Tooltip, Typography } from '@mui/material'
import { Print } from '@mui/icons-material'
import type { GroundMarker, PhotoMarker } from '@airq/shared-route-core'
import type { PhotoLabel } from '@airq/shared-discipline'
import { GROUND_MARKER_ICON } from '../components/GroundMarkerIcons'
import { UL_CLASS_NAME } from '@airq/shared-discipline'
import { useDiscipline } from '../contexts/DisciplineContext'
import { useI18n } from '../contexts/I18nContext'
import { decimal } from '../utils/wording'
import { printAnswerSheet } from './printAnswerSheet'

/** Numbers by the id of the photo or sign; missing or null prints an empty cell. */
type ById<T> = Readonly<Record<string, T | null>>

interface AnswerSheetDialogProps {
  open: boolean
  onClose: () => void
  /** Every letter or number of the discipline, the unused ones as well. */
  labels: readonly PhotoLabel[]
  labelToMarker: ReadonlyMap<PhotoLabel, PhotoMarker>
  markerDistanceById: ById<number>
  markerFromTpById: ById<string>
  groundMarkers: readonly GroundMarker[]
  groundMarkerDistanceById: ById<number>
  groundMarkerFromTpById: ById<string>
}

/** The answer sheet: each photo letter and sign with its distance and the point before it. */
export function AnswerSheetDialog({
  open, onClose, labels, labelToMarker, markerDistanceById, markerFromTpById,
  groundMarkers, groundMarkerDistanceById, groundMarkerFromTpById,
}: AnswerSheetDialogProps) {
  const { t, locale } = useI18n()
  const { discipline, ulClass, units, pointName } = useDiscipline()
  // The sheet of the ultralights says what it is and in what it measures: two competitions of
  // one day differ only in the class, and a judge must not read kilometres as miles. The
  // sheets of rally and precision flying stay as they are printed today.
  const isUl = discipline === 'ul'
  // With the decimal mark of the language, as in the window of a photo; the other sheets keep their dot.
  const number = (value: number) => (isUl ? decimal(value, locale, 2) : value.toFixed(2))
  const sheetRef = useRef<HTMLDivElement | null>(null)

  const handlePrint = useCallback(() => {
    const container = sheetRef.current
    if (!container) return
    printAnswerSheet({
      html: container.innerHTML,
      title: `${t('app.title')} - ${t('sheet.print')}`,
      fallbackError: t('errors.printFailed'),
    })
  }, [t])

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth>
      <DialogContent dividers sx={{ p: 1 }}>
        <Box sx={{ position: 'relative' }}>
          <Tooltip title={t('sheet.print')}>
            <IconButton onClick={handlePrint} size="small" sx={{ position: 'absolute', top: 4, right: 4 }} aria-label={t('sheet.print')}>
              <Print fontSize="small" />
            </IconButton>
          </Tooltip>
          <div ref={sheetRef}>
            {isUl && (
              <Box data-testid="answer-sheet-title" sx={{ px: 1.25, pt: 0.5, pb: 1, pr: 5 }}>
                <Box component="h1" sx={{ m: 0, fontSize: 18, fontWeight: 700 }}>{t('sheet.title')}</Box>
                <Box sx={{ fontSize: 13, color: 'text.secondary' }}>{t('sheet.classLine', { name: UL_CLASS_NAME[ulClass] })}</Box>
              </Box>
            )}
            <Table size="small" sx={{ '& .MuiTableCell-root': { py: 0.75, px: 1.25, fontSize: 15 } }}>
              <TableHead>
                <TableRow>
                  <TableCell>{t(isUl ? 'sheet.photoNumber' : 'sheet.photoLabel')}</TableCell>
                  <TableCell>{isUl ? t('sheet.distanceIn', { unit: units.length }) : t('sheet.distance')}</TableCell>
                  <TableCell>{t(isUl ? 'sheet.fromPoint' : 'sheet.fromTp')}</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {labels.map((L) => {
                  const m = labelToMarker.get(L)
                  const dist = m ? markerDistanceById[m.id] : null
                  const from = m ? (markerFromTpById[m.id] || '') : ''
                  return (
                    <TableRow key={L} hover>
                      <TableCell>{L}</TableCell>
                      <TableCell>{dist != null ? number(dist) : ''}</TableCell>
                      <TableCell>{pointName(from)}</TableCell>
                    </TableRow>
                  )
                })}
                {/* Ground markers (FAI signs) in order of placement. User asked
                    for signs in the answer sheet, not only photo letters
                    (feedback 2026-04-23). */}
                {groundMarkers.length > 0 && (
                  <TableRow>
                    <TableCell
                      colSpan={3}
                      sx={{ bgcolor: 'grey.100', fontWeight: 600, fontSize: 13, py: 0.5 }}
                    >
                      {t('sheet.signs')}
                    </TableCell>
                  </TableRow>
                )}
                {groundMarkers.map((gm, idx) => {
                  const Icon = GROUND_MARKER_ICON[gm.type]
                  const dist = groundMarkerDistanceById[gm.id]
                  const from = groundMarkerFromTpById[gm.id] || ''
                  return (
                    <TableRow key={gm.id} hover>
                      <TableCell sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                        <Typography component="span" sx={{ fontSize: 13, color: 'text.secondary', minWidth: 18 }}>
                          {idx + 1}.
                        </Typography>
                        {Icon ? <Icon size={20} /> : <Typography component="span">{gm.type}</Typography>}
                      </TableCell>
                      <TableCell>{dist != null ? number(dist) : ''}</TableCell>
                      <TableCell>{pointName(from)}</TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          </div>
        </Box>
      </DialogContent>
    </Dialog>
  )
}
