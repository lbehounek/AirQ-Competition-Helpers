/**
 * The warnings about a route were English in the Czech application too, although
 * they are what tells the user not to trust the map (2026-12-28).
 */
import { describe, expect, it } from 'vitest'
import cs from '../locales/cs.json'
import en from '../locales/en.json'
import { courseWarningText } from '../corridors/courseWarnings'

const placeholders = (text: string) => [...new Set(text.match(/{{\w+}}/g) ?? [])].sort()

describe('course warnings', () => {
  it('have the same keys and values in both languages', () => {
    expect(Object.keys(cs.courseWarning)).toEqual(Object.keys(en.courseWarning))
    for (const key of Object.keys(en.courseWarning) as (keyof typeof en.courseWarning)[]) {
      expect(placeholders(cs.courseWarning[key]), key).toEqual(placeholders(en.courseWarning[key]))
      expect(cs.courseWarning[key], key).not.toBe(en.courseWarning[key])
    }
  })

  it('pass their values to the translation', () => {
    const t = (key: string, params?: Record<string, string | number>) => `${key} ${JSON.stringify(params)}`
    expect(courseWarningText(t, { key: 'legTooShort', from: 'TP 1', to: 'TP 2', gate: 1 }))
      .toBe('courseWarning.legTooShort {"from":"TP 1","to":"TP 2","gate":1}')
  })
})
