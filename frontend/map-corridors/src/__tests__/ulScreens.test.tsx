// The screens of a competition of ultralights by the rules of LAA ČR (Sportovní řád UL 2026):
// the quiet list of checks, the names of points, the facts in a window, the menu of signs, the
// answer sheet and the renumbering of photos. Each test says what the author of a course sees.

import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { FeatureCollection } from 'geojson'
import {
  buildCourseMatcher, computeRoute, corridorConfig, type GroundMarker, type GroundMarkerType, type PhotoMarker,
} from '@airq/shared-route-core'
import { getLabelsForDiscipline } from '@airq/shared-discipline'
import { AnswerSheetDialog } from '../answerSheet/AnswerSheetDialog'
import { warningLines } from '../components/courseWarningTexts'
import { DisciplineProvider, disciplineWords } from '../contexts/DisciplineContext'
import { I18nProvider } from '../contexts/I18nContext'
import { PlaceFactsContext } from '../contexts/PlaceFactsContext'
import { laaChecks, legLines } from '../laaChecks/checks'
import { LaaChecksPanel, type BesideChecks } from '../laaChecks/LaaChecksPanel'
import { checkLines, type CheckLine } from '../laaChecks/lines'
import cs from '../locales/cs.json'
import en from '../locales/en.json'
import { courseOverlays } from '../map/courseOverlays'
import { PlaceFactsLine } from '../map/windows/PlaceFactsLine'
import { signGroups } from '../map/windows/SignDetails'
import { givenBack, renumbered, strangers } from '../renumber/renumber'

const UL = corridorConfig('ul', false)
const KM = 1000 / 111_194.93
/** A place by kilometres to the north of the start and to the east of the course. */
const at = (km: number, east = 0) => ({ lng: 15 + (east * KM) / Math.cos(((50 + km * KM) * Math.PI) / 180), lat: 50 + km * KM })
const place = (km: number, east = 0) => { const { lng, lat } = at(km, east); return [lng, lat] }

/** A course straight to the north through these points, by kilometres from the start. */
function courseOf(points: ReadonlyArray<readonly [string, number]>) {
  const geojson: FeatureCollection = {
    type: 'FeatureCollection',
    features: [
      { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: points.map(([, km]) => place(km)) } },
      ...points.map(([name, km]) => ({ type: 'Feature' as const, properties: { name }, geometry: { type: 'Point' as const, coordinates: place(km) } })),
    ],
  }
  const { route } = computeRoute(geojson, UL)
  return { route, course: buildCourseMatcher(route, UL) }
}
const { course: COURSE, route: ROUTE } = courseOf([['SP', 0], ['TP 1', 20], ['TP 2', 40], ['FP', 60]])

const photo = (id: string, km: number, east = 0, over: Partial<PhotoMarker> = {}): PhotoMarker => ({ id, ...at(km, east), name: `${id}.jpg`, photoId: `pm-${id}`, flag: 'pick-track', ...over })
const sign = (id: string, type: GroundMarkerType, km: number, east = 0): GroundMarker => ({ id, type, ...at(km, east) })

/** The texts of a language, as the app fills them in. */
const translator = (texts: unknown) => (key: string, params: Record<string, string | number> = {}): string => {
  const text = key.split('.').reduce<unknown>((part, name) => (part as Record<string, unknown> | undefined)?.[name], texts)
  return typeof text === 'string' ? text.replace(/{{(\w+)}}/g, (_all, name: string) => String(params[name])) : key
}
const tCs = translator(cs)

/** The lines of the check as a Czech author of class `ulClass` reads them. */
function linesOf(photos: readonly PhotoMarker[], signs: readonly GroundMarker[] = [], ulClass: 'A' | 'B' = 'B', course = COURSE): CheckLine[] {
  const words = disciplineWords('ul', ulClass, 'cz')
  return checkLines(laaChecks({ course, photos, signs, ulClass }), { t: tCs, words, waypoints: course.waypoints, legs: legLines(course), photos, signs })
}
const textsOf = (lines: readonly CheckLine[]) => lines.map(({ text }) => text.replace(/\u00A0/g, ' '))

beforeEach(() => localStorage.setItem('app-locale', 'cz'))
afterEach(cleanup)

describe('the check by the rules of LAA, as lines', () => {
  it('finds nothing on a course and photos that keep the rules', () => {
    expect(linesOf([photo('a', 5, 0.1, { label: '1' }), photo('b', 30)], [sign('s', 'LETTER_E', 20), sign('p', 'PI', 50)])).toEqual([])
  })

  it('names a photo by its number and the point by its Czech name, in kilometres (art. 2.8.7(a), (b))', () => {
    const lines = linesOf([photo('a', 21.5, 0, { label: '4' }), photo('b', 10, 0.25)])
    expect(textsOf(lines)).toEqual([
      'Fotka 4 leží 1,50 km za bodem OB 1, nejméně má být 2,00 km za ním.',
      'Fotka b.jpg leží 250 m od osy trati, nejvýše smí 200 m.',
    ])
    expect(lines.map(({ article }) => article)).toEqual(['2.8.7(a)(b)', '2.8.7(a)(b)'])
    // A click shows the photo and opens its window.
    expect(lines[0].open).toEqual({ kind: 'photo', id: 'a' })
    expect(lines[0].places).toEqual([place(21.5)])
  })

  it('says which leg is too short or too long for class B, and nothing of it in class A (art. 2.8.7(f)(4))', () => {
    const { course } = courseOf([['SP', 0], ['TP 1', 4], ['TP 2', 24], ['TP 3', 56], ['TP 4', 80], ['TP 5', 104], ['FP', 128]])
    expect(textsOf(linesOf([], [], 'B', course))).toEqual([
      'Úsek VBT → OB 1 měří 4,00 km, nejméně má mít 5,00 km.',
      'Úsek OB 2 → OB 3 měří 32,00 km, nejvýše smí mít 30,00 km.',
      'Trať měří 128,00 km, nejvýše smí měřit 125,00 km.',
    ])
    expect(linesOf([], [], 'A', course)).toEqual([])
  })

  it('keeps the English names of points in English', () => {
    const words = disciplineWords('ul', 'B', 'en'), photos = [photo('a', 21.5, 0, { label: '4' })]
    const lines = checkLines(laaChecks({ course: COURSE, photos, signs: [], ulClass: 'B' }), { t: translator(en), words, waypoints: COURSE.waypoints, legs: legLines(COURSE), photos, signs: [] })
    expect(textsOf(lines)).toEqual(['Photo 4 lies 1.50 km after TP 1, it should be at least 2.00 km after it.'])
  })

  it('says a letter belongs to a turning point and a symbol along the track (art. 2.8.7(e))', () => {
    const lines = linesOf([], [sign('l', 'LETTER_E', 10), sign('p', 'PI', 40)])
    expect(textsOf(lines)).toEqual([
      'Znak Pí leží u bodu OB 2. U otočného bodu má být písmeno, symboly patří na trať.',
      'Znak Písmeno E leží 10,00 km od nejbližšího bodu trati. Písmeno označuje otočný bod, má tedy ležet u něj.',
    ])
    expect(lines[1].open).toEqual({ kind: 'sign', id: 'l' })
    // A letter of a rally is none of the rules: a false object, which class B does not have.
    expect(textsOf(linesOf([], [sign('a', 'LETTER_A', 20)]))).toEqual(['Znak Písmeno A není v katalogu znaků LAA, je to tedy nepravý objekt. Ty v této třídě nejsou.'])
    expect(linesOf([], [sign('a', 'LETTER_A', 20)], 'A')).toEqual([])
  })

  it('has every sentence in both languages with the same values', () => {
    const placeholders = (text: string) => [...new Set(text.match(/{{\w+}}/g) ?? [])].sort()
    const flat = (texts: object, prefix = ''): [string, string][] => Object.entries(texts).flatMap(([key, value]) =>
      (typeof value === 'string' ? [[prefix + key, value] as [string, string]] : flat(value as object, `${prefix}${key}.`)))
    for (const part of ['laa', 'renumber'] as const) {
      const [czech, english] = [flat(cs[part]), new Map(flat(en[part]))]
      // Czech has one more form of the plural.
      for (const [key, text] of czech.filter(([key]) => !key.endsWith('.few'))) expect(placeholders(english.get(key) ?? ''), key).toEqual(placeholders(text))
    }
  })
})

describe('the list of checks on the map', () => {
  const lines = () => linesOf([photo('a', 21.5, 0, { label: '4' }), photo('b', 10, 0.25)])
  const show = (given: readonly CheckLine[], onShow = vi.fn(), isSmall = false, beside: BesideChecks = null) => {
    render(<I18nProvider><LaaChecksPanel lines={given} ulClass="B" onShow={onShow} isSmall={isSmall} beside={beside} /></I18nProvider>)
    return onShow
  }

  // 2027-01-02: the button lay under the list of photos, which has the same corner, and could not be pressed.
  it('stands beside the list of photos or its button, never under them', () => {
    const right = (beside: BesideChecks) => {
      show(lines(), vi.fn(), false, beside)
      const button = screen.getByTestId('laa-checks-button'), at = getComputedStyle(button).right
      cleanup()
      return at
    }
    expect(right(null)).toBe('12px')
    expect(right('button')).toBe('142px')
    // 280 px of the list and its two gaps; on a wide window the list is narrower and so is this.
    expect(right('list')).toBe('304px')
  })

  it('is quiet: a button with a number, closed until somebody opens it; no dialog and no alert', () => {
    show(lines())
    expect(screen.getByTestId('laa-checks-count')).toHaveTextContent('2')
    expect(screen.getByRole('button', { name: 'Kontrola podle řádu LAA: 2 věci k prohlédnutí' })).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByTestId('laa-checks')).toBeNull()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('opens into the lines with the class and small article numbers; a click shows the place', () => {
    const onShow = show(lines())
    fireEvent.click(screen.getByTestId('laa-checks-button'))
    const list = screen.getByRole('region', { name: 'Kontrola podle řádu LAA' })
    expect(list).toHaveTextContent('Třída B, C · 2 věci k prohlédnutí')
    const rows = within(list).getAllByTestId('laa-check')
    expect(rows).toHaveLength(2)
    expect(rows[0]).toHaveTextContent(/Fotka 4 leží 1,50\skm za bodem OB 1.*čl\.\s2\.8\.7\(a\)\(b\)/)
    fireEvent.click(rows[0])
    expect(onShow).toHaveBeenCalledWith(expect.objectContaining({ key: 'soonAfterPoint:a' }))
    // On a desk the list stays open for the next line.
    expect(screen.getByTestId('laa-checks')).toBeVisible()
  })

  it('closes with Esc and with its cross, and on a phone once a line was chosen', () => {
    show(lines(), vi.fn(), true)
    fireEvent.click(screen.getByTestId('laa-checks-button'))
    fireEvent.keyDown(screen.getByTestId('laa-checks'), { key: 'Escape' })
    expect(screen.queryByTestId('laa-checks')).toBeNull()
    fireEvent.click(screen.getByTestId('laa-checks-button'))
    fireEvent.click(screen.getByRole('button', { name: 'Zavřít kontrolu' }))
    expect(screen.queryByTestId('laa-checks')).toBeNull()
    fireEvent.click(screen.getByTestId('laa-checks-button'))
    fireEvent.click(screen.getAllByTestId('laa-check')[1])
    expect(screen.queryByTestId('laa-checks')).toBeNull()
  })

  it('says that all is in order, and what the app cannot check', () => {
    show([])
    expect(screen.getByRole('button', { name: 'Kontrola podle řádu LAA: vše v pořádku' })).toBeVisible()
    fireEvent.click(screen.getByTestId('laa-checks-button'))
    expect(screen.getByTestId('laa-checks')).toHaveTextContent('Na trati, fotkách ani znacích není nic, co by bylo proti řádu.')
    expect(screen.getByTestId('laa-checks')).toHaveTextContent('Aplikace nepozná směr a výšku snímku ani to, co na fotce je.')
  })
})

describe('the names of points', () => {
  const names = (overlays: ReturnType<typeof courseOverlays>) =>
    (overlays.find(({ id }) => id === 'exact-points')!.data as FeatureCollection).features.map(({ properties }) => properties?.name)

  it('are VBT, OB and KBT on the map and in its print for the ultralights in Czech, and stay stored as they were', () => {
    const shown = courseOverlays(ROUTE, 'ul', disciplineWords('ul', 'B', 'cz').pointName)
    expect(names(shown)).toEqual(['VBT', 'OB 1', 'OB 2', 'KBT'])
    expect((ROUTE.exactPoints as FeatureCollection).features.map(({ properties }) => properties?.name)).toEqual(['SP', 'TP 1', 'TP 2', 'FP'])
  })

  it('are untouched, as the very same object, for a rally and in English', () => {
    for (const words of [disciplineWords('rally', 'B', 'cz'), disciplineWords('ul', 'B', 'en'), disciplineWords('precision', 'B', 'cz')]) {
      const overlay = courseOverlays(ROUTE, words.discipline, words.pointName).find(({ id }) => id === 'exact-points')!
      expect(overlay.data).toBe(ROUTE.exactPoints)
    }
  })

  it('are shown in the warnings about a course, with kilometres (art. 2.8.2(a))', () => {
    const { pointName } = disciplineWords('ul', 'B', 'cz')
    const warnings = [{ key: 'noGate', from: 'TP 2', gate: 2, unit: 'km' }, { key: 'noTrack', from: 'SP', to: 'TP 1' }, { key: 'noPoints' }] as const
    expect(warningLines(tCs, 'cz', warnings, pointName)).toEqual([
      'Bez brány za bodem OB 2: úsek je příliš krátký pro bránu 2 km.',
      'Bez koridoru VBT → OB 1: za bodem VBT není použitelná trať.',
      'Žádné koridory: trať potřebuje VBT a alespoň jeden otočný bod.',
    ])
    // A rally reads what it always has.
    expect(warningLines(tCs, 'cz', [{ key: 'noPoints' }, { key: 'noGate', from: 'TP 2', gate: 5 }])).toEqual([
      'Žádné koridory: trať potřebuje SP a alespoň jeden otočný bod.', 'Bez brány za bodem TP 2: úsek je příliš krátký pro bránu 5 NM.',
    ])
  })
})

describe('the window of a photo or a sign', () => {
  const show = (facts: Parameters<typeof PlaceFactsContext.Provider>[0]['value']) => render(
    <I18nProvider><DisciplineProvider discipline="ul" ulClass="B"><PlaceFactsContext.Provider value={facts}><PlaceFactsLine id="a" /></PlaceFactsContext.Provider></DisciplineProvider></I18nProvider>,
  )

  it('says from which point and how far from the axis: "Vzdálenost od OB 3: 7,42 km · 180 m od osy"', () => {
    show(() => ({ distance: 7.42, from: 'TP 3', besideM: 180 }))
    expect(screen.getByTestId('place-facts').textContent?.replace(/\u00A0/g, ' ')).toBe('Vzdálenost od OB 3: 7,42 km · 180 m od osy')
  })

  it('says a place is off the course, and nothing in a rally', () => {
    show(() => ({ distance: null, from: null, besideM: 950 }))
    expect(screen.getByTestId('place-facts').textContent?.replace(/\u00A0/g, ' ')).toBe('Mimo trať · 950 m od osy')
    cleanup()
    show(null)
    expect(screen.queryByTestId('place-facts')).toBeNull()
  })
})

describe('the menu of signs', () => {
  it('has the 7 letters for turning points and the 9 symbols to find, in two groups (art. 2.8.7(e))', () => {
    const groups = signGroups('ul', 'PI')
    expect(groups.map(({ title, signs }) => [title, signs.length])).toEqual([['groundPopup.turningPoints', 7], ['groundPopup.toFind', 9]])
    expect(groups[0].signs.every((type) => type.startsWith('LETTER_'))).toBe(true)
  })

  it('still shows a sign placed while the competition was a rally', () => {
    expect(signGroups('ul', 'WANG').at(-1)).toEqual({ title: 'groundPopup.other', signs: ['WANG'] })
  })

  it('stays one list without headings in a rally and in precision flying', () => {
    for (const discipline of ['rally', 'precision'] as const) {
      const groups = signGroups(discipline, 'PI')
      expect(groups).toHaveLength(1)
      expect(groups[0].title).toBeNull()
    }
  })
})

describe('the answer sheet', () => {
  const markers = [photo('a', 5, 0, { label: '1' }), photo('b', 27.42, 0, { label: '2' })]
  const sheet = (discipline: 'ul' | 'rally', labels: readonly string[]) => render(
    <I18nProvider><DisciplineProvider discipline={discipline} ulClass="B">
      <AnswerSheetDialog
        open onClose={() => {}} labels={labels as never} labelToMarker={new Map(markers.map((m) => [m.label!, m])) as never}
        markerDistanceById={{ a: 5, b: 7.42 }} markerFromTpById={{ a: 'SP', b: 'TP 1' }}
        groundMarkers={[sign('s', 'PI', 50)]} groundMarkerDistanceById={{ s: 10 }} groundMarkerFromTpById={{ s: 'TP 2' }}
      />
    </DisciplineProvider></I18nProvider>,
  )
  const cells = () => screen.getAllByRole('row').map((row) => within(row).queryAllByRole('cell').concat(within(row).queryAllByRole('columnheader')).map((cell) => cell.textContent))

  it('of the ultralights says the class and the unit, numbers the photos 1 to 20 and names the points in Czech', () => {
    sheet('ul', getLabelsForDiscipline('ul'))
    expect(screen.getByTestId('answer-sheet-title')).toHaveTextContent('Odpovědní listUltralehké létání · třída B, C')
    const rows = cells()
    expect(rows[0]).toEqual(['Číslo fotky', 'Vzdálenost (km)', 'Od bodu'])
    expect(rows[1]).toEqual(['1', '5,00', 'VBT'])
    expect(rows[2]).toEqual(['2', '7,42', 'OB 1'])
    expect(rows[20]).toEqual(['20', '', ''])
    expect(rows.at(-1)).toEqual(['1.', '10,00', 'OB 2'])
  })

  it('of a rally is what it was: letters, no title, no unit, SP and TP', () => {
    sheet('rally', ['A', 'B'])
    expect(screen.queryByTestId('answer-sheet-title')).toBeNull()
    expect(cells()[0]).toEqual(['Označení fotky', 'Vzdálenost', 'Od TP'])
    expect(cells().at(-1)).toEqual(['1.', '10.00', 'TP 2'])
  })
})

describe('photos with letters in a competition of ultralights', () => {
  const NUMBERS = getLabelsForDiscipline('ul')
  const plain = (id: string, label?: string, over: Partial<PhotoMarker> = {}) => photo(id, 5, 0, { ...(label ? { label: label as PhotoMarker['label'] } : {}), ...over })
  const labels = (markers: readonly PhotoMarker[]) => markers.map(({ label }) => label ?? null)

  it('are found in the order of their letters', () => {
    expect(strangers([plain('x', 'C'), plain('y', '2'), plain('z', 'A'), plain('w')], NUMBERS).map(({ id }) => id)).toEqual(['z', 'x'])
    // A rejected photo holds no letter.
    expect(strangers([plain('x', 'C', { flag: 'reject' })], NUMBERS)).toEqual([])
  })

  it('get the numbers in one step, in the order of the letters, around the numbers already given', () => {
    const before = [plain('x', 'C'), plain('y', '2'), plain('z', 'A'), plain('w'), plain('v', 'B')]
    const step = renumbered(before, NUMBERS, '2027-01-02T10:00:00.000Z')
    expect(labels(step.markers)).toEqual(['4', '2', '1', null, '3'])
    expect(step.markers[0].labelUpdatedAt).toBe('2027-01-02T10:00:00.000Z')
    // Who was not touched is the very same object.
    expect(step.markers[1]).toBe(before[1])
    expect(strangers(step.markers, NUMBERS)).toEqual([])
  })

  it('get the letters back in one step, exactly as they were', () => {
    const before = [plain('x', 'C', { labelUpdatedAt: '2026-12-01T00:00:00.000Z' }), plain('z', 'A')]
    const step = renumbered(before, NUMBERS, '2027-01-02T10:00:00.000Z')
    expect(givenBack(step.markers, step.before)).toEqual(before)
  })

  it('keep what the author has changed after the step', () => {
    const step = renumbered([plain('x', 'A'), plain('z', 'B')], NUMBERS, '2027-01-02T10:00:00.000Z')
    // He gave photo x another number himself.
    const changed = step.markers.map((marker) => (marker.id === 'x' ? { ...marker, label: '7' as const } : marker))
    expect(labels(givenBack(changed, step.before))).toEqual(['7', 'B'])
  })

  it('leave a photo as it is when no number is free', () => {
    const full = NUMBERS.map((label, i) => plain(`n${i}`, label))
    expect(renumbered([...full, plain('x', 'A')], NUMBERS, 'now').markers.at(-1)?.label).toBe('A')
  })
})
