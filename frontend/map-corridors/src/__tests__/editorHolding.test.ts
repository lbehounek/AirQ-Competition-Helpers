import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { readEditorHolding } from '../session/editorHolding'

/** 2027-01-01: on Windows the answer was always `unknown`, so every photo file was kept. Never released. */
describe('what the map learns about a photo in Photo Editor', () => {
  const sheets = { set1: { title: '', photos: [{ id: 'pm-2' }] }, set2: { title: '', photos: [] } }
  const storage = { readJSONResult: async () => ({ status: 'ok', data: { id: 's', mode: 'track', sets: sheets } }) } as never
  const ask = (folder: string, photoId: string) => readEditorHolding(storage, { path: folder } as never, photoId)

  it.each([
    ['the web', '/competitions/comp-1'],
    ['the Windows app', path.win32.join('C:\\Users\\u\\AppData\\Roaming\\app\\photo-sessions', 'competitions', 'comp-1')],
  ])('is an answer in %s', async (_where, folder) => {
    expect(await ask(folder, 'pm-1')).toBe('none')
    expect(['none', 'unknown']).not.toContain(await ask(folder, 'pm-2'))
  })
  it('is unknown where the competition cannot be told', async () => {
    expect(await ask('/elsewhere', 'pm-1')).toBe('unknown')
  })
})
