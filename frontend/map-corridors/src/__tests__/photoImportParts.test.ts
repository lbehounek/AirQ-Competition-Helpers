// The pure parts of the photo import: what the session stores and what the user is told.

import { describe, expect, it } from 'vitest'
import { locales } from '../locales'
import { importMessage } from '../photoImport/importMessage'
import type { ChunkedImportResult } from '../photoImport/importPhotosInChunks'
import { toSessionPhotos } from '../photoImport/toSessionPhotos'
import type { ExifData, ImportedPhoto, ImportFailure } from '../photoImport/types'

const t = (key: string, params?: Record<string, string | number>) => (params ? `${key}${JSON.stringify(params)}` : key)

/** The real texts of a language. */
const translator = (locale: 'cz' | 'en') => (key: string, params: Record<string, string | number> = {}) =>
  Object.entries(params).reduce(
    (text, [name, value]) => text.replaceAll(`{{${name}}}`, String(value)),
    String(key.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown>)[k], locales[locale])),
  )

const photo = (id: string, exif: ExifData = {}): ImportedPhoto => ({
  photoId: id, file: new File(['x'], `${id}.jpg`), thumbnail: new Blob(), exif, contentHash: `hash-${id}`,
})
const failed: ImportFailure = { filename: 'bad.jpg', reason: 'corrupt', message: '' }
const duplicate = { filename: 'again.jpg', contentHash: 'h' }

/** A batch of which nothing came out, with the given parts replaced. */
const result = (parts: Partial<ChunkedImportResult>): ChunkedImportResult =>
  ({ ok: [], failed: [], duplicates: [], notSaved: 0, ...parts })

describe('what the session stores for imported photos', () => {
  it('puts photos with a place on the map and the others in the tray, both in order', () => {
    const { markers, noGpsPhotos } = toSessionPhotos([
      photo('a', { capturedAt: { lng: 14, lat: 49, altitude: 300 }, timestamp: '2026-05-01T10:00:00' }),
      photo('b', { timestamp: '2026-05-01T10:01:00' }),
      photo('c', { capturedAt: { lng: 15, lat: 50 } }),
      photo('d'),
    ])
    expect(markers).toEqual([
      {
        id: 'a', photoId: 'a', lng: 14, lat: 49, name: 'a.jpg', contentHash: 'hash-a',
        capturedAt: { lng: 14, lat: 49, altitude: 300, timestamp: '2026-05-01T10:00:00' },
      },
      { id: 'c', photoId: 'c', lng: 15, lat: 50, name: 'c.jpg', contentHash: 'hash-c', capturedAt: { lng: 15, lat: 50 } },
    ])
    // Absent, not undefined: the session is compared and stored as it is.
    expect(Object.keys(markers[1].capturedAt!)).toEqual(['lng', 'lat'])
    expect(noGpsPhotos).toStrictEqual([
      { photoId: 'b', filename: 'b.jpg', contentHash: 'hash-b', timestamp: '2026-05-01T10:01:00' },
      { photoId: 'd', filename: 'd.jpg', contentHash: 'hash-d' },
    ])
  })
})

describe('the message after a photo import', () => {
  it.each<[string, Partial<ChunkedImportResult>, object]>([
    ['one photo', { ok: [photo('a')] }, { severity: 'success', text: 'photo.import.noGps.one{"count":1}' }],
    ['more photos', { ok: [photo('a'), photo('b')] }, { severity: 'success', text: 'photo.import.noGps.few{"count":2}' }],
    ['a photo and a duplicate', { ok: [photo('a')], duplicates: [duplicate] },
      { severity: 'success', text: 'photo.import.noGps.one{"count":1} photo.import.duplicatesSkipped{"count":1}' }],
    ['only duplicates', { duplicates: [duplicate] }, { severity: 'info', text: 'photo.import.allDuplicates{"count":1}' }],
    ['only failures', { failed: [failed] }, { severity: 'error', text: 'photo.import.notAdded{"count":1} photo.import.reason.corrupt bad.jpg.' }],
    ['a part of the photos', { ok: [photo('a')], failed: [failed] },
      { severity: 'warning', text: 'photo.import.partial{"ok":1,"total":3} photo.import.notAdded{"count":1} photo.import.reason.corrupt bad.jpg.', sticky: true }],
    ['photos that were not stored', { ok: [photo('a')], failed: [failed], duplicates: [duplicate], notSaved: 1 },
      { severity: 'error', text: 'photo.import.notSaved{"count":1} photo.import.notAdded{"count":1} photo.import.reason.corrupt bad.jpg. photo.import.duplicatesSkipped{"count":1}' }],
  ])('%s', (_name, parts, expected) => {
    expect(importMessage(result(parts), 3, t, 'cz')).toStrictEqual(expected)
  })

  // It said only how many had come in, and nobody saw where they went (2026-12-31).
  it.each<['cz' | 'en', number, number, string]>([
    ['cz', 5, 2, '5 fotek na mapě, 2 bez GPS'], ['cz', 1, 0, '1 fotka na mapě'], ['cz', 3, 1, '3 fotky na mapě, 1 bez GPS'],
    ['cz', 0, 2, '2 fotky bez GPS'], ['en', 1, 1, '1 photo on the map, 1 without GPS'], ['en', 0, 5, '5 photos without GPS'],
  ])('says in %s where %i photos with a place and %i without it are', (locale, placed, others, text) => {
    const ok = [
      ...Array.from({ length: placed }, (_, i) => photo(`gps${i}`, { capturedAt: { lng: 14, lat: 49 } })),
      ...Array.from({ length: others }, (_, i) => photo(`none${i}`)),
    ]
    expect(importMessage(result({ ok }), ok.length, translator(locale), locale)).toEqual({ severity: 'success', text })
  })
})
