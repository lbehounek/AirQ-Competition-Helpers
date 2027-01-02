/** What counts as a drawing that can be opened: everything the edits can make, and nothing else. */
import { describe, expect, it } from 'vitest';
import {
  answerSearch, appendPoint, chooseWay, courseChecksum, drawingFromCourse, EMPTY_DRAWING, insertPoint, keepAllStraight, movePoint,
  openSearches, removePoint, retrySearches, setScenic, type Along, type CourseDrawing,
} from '../../shared-route-network/src/index.ts';
import { courseDrawing, declaresLegs, isDrawingOf, MAX_PLACES, MAX_POINTS, readDrawing } from '../src/drawing';
import { newNotes } from '../src/shapes';
import { drawn } from './support/competitions';

/** As it is after a save and a load: also no two parts of it are one object any more. */
const stored = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const draft = () => stored(drawn().map!.drawingDraft) as any;
const applied = () => stored(drawn().map!.drawing) as any;

/** Numbers that look random and are the same in every run. */
function dice(seed: number) {
  let x = seed * 7919 + 1;
  return (below: number) => {
    x = (x * 48271) % 2147483647;
    return x % below;
  };
}

/** A drawing after `steps` edits chosen by the dice, with the answers of the search among them. */
function edited(start: CourseDrawing, seed: number, steps: number): CourseDrawing {
  const roll = dice(seed);
  const at = () => [14 + roll(1000) / 1000, 49 + roll(1000) / 1000] as const;
  const along: Along[] = ['straight', 'road', 'lane', 'rail', 'water', 'power', 'mix', 'own'];
  let drawing = start;
  for (let step = 0; step < steps; step++) {
    const point = drawing.points[roll(Math.max(drawing.points.length, 1))]?.id ?? '';
    const leg = roll(Math.max(drawing.legs.length, 1));
    const [search] = openSearches(drawing);
    drawing = [
      () => appendPoint(drawing, { id: `s${seed}-${step}`, at: at() }),
      () => insertPoint(drawing, roll(drawing.points.length + 1), { id: `s${seed}-${step}`, at: at() }),
      () => movePoint(drawing, point, at()),
      // Onto its neighbour: two points at one place and a leg without a length.
      () => movePoint(drawing, point, drawing.points[0]?.at ?? at()),
      () => removePoint(drawing, point),
      () => chooseWay(drawing, leg, { along: along[roll(along.length)], points: [at(), at()] }, '2026-12'),
      () => setScenic(drawing, leg, roll(2) === 0),
      () => (search ? answerSearch(drawing, search, 'noData') : drawing),
      () => (search ? answerSearch(drawing, search, { way: null, dataVersion: '2026-12' }) : drawing),
      () => retrySearches(drawing),
      () => (roll(5) === 0 ? keepAllStraight(drawing) : drawing),
    ][roll(11)]();
  }
  return drawing;
}

describe('a drawing the app has made', () => {
  // A check that is stricter than the edits would throw away a draft of the user when he
  // comes back to it, so it is tried on what the edits really give.
  it.each([
    ['from scratch', EMPTY_DRAWING],
    ['with names of a file', draft() as CourseDrawing],
  ])('always opens again, whatever was done to it: %s', (_name, start) => {
    const states = new Set<string>();
    for (let seed = 1; seed <= 150; seed++) {
      const drawing = edited(start, seed, 5 + (seed % 40));
      drawing.legs.forEach((leg) => states.add(`${leg.along} ${leg.state}`));
      expect(readDrawing(stored(drawing), 'drawing'), `seed ${seed}`).toEqual({ drawing: stored(drawing), problem: null });
    }
    // The dice really came to every kind of leg.
    expect(states.size).toBeGreaterThanOrEqual(20);
  });

  it('of a course from a file opens again, lost legs and scenic ones included', () => {
    const waypoint = (name: string, lng: number, track = true) =>
      ({ name, coord: [lng, 50] as const, ...(track ? { trackToNext: [[lng, 50], [lng + 0.05, 50.02], [lng + 0.1, 50]] as const } : {}) });
    const drawing = drawingFromCourse({
      geojson: { type: 'FeatureCollection', features: [] },
      waypoints: [waypoint('SP', 14), waypoint('CP 1 A', 14.1), waypoint('CP 3', 14.2, false), waypoint('FP', 14.3)],
      warnings: [{ key: 'dashed', from: 'SP', to: 'CP 1 A' }],
    })!;
    expect(drawing.legs.map(({ state, scenic }) => [state, scenic])).toEqual([['done', true], ['done', false], ['lost', false]]);
    expect(readDrawing(stored(drawing), 'drawing').drawing).toEqual(drawing);
  });
});

describe('a drawing that is refused', () => {
  it.each<[string, (d: any) => unknown, string]>([
    ['a text', () => 'drawing', 'draft'],
    ['a list', () => [], 'draft'],
    ['no points', (d) => { delete d.points; return d; }, 'draft.points'],
    ['points that are no list', (d) => ({ ...d, points: { 0: d.points[0] } }), 'draft.points'],
    ['a version of another app', (d) => ({ ...d, version: '1' }), 'draft.version'],
    ['a point without an id', (d) => { delete d.points[1].id; return d; }, 'draft.points[].id'],
    ['one id twice', (d) => { d.points[1].id = d.points[2].id; return d; }, 'draft.points[].id'],
    ['a point that is nowhere', (d) => { d.points[0].at = [null, 50]; return d; }, 'draft.points[].at'],
    ['a point past the pole', (d) => { d.points[0].at = [14, 90.1]; return d; }, 'draft.points[].at'],
    ['a point with an altitude', (d) => { d.points[0].at = [14.1, 49.9, 300]; return d; }, 'draft.points[].at'],
    ['one point without a name', (d) => { delete d.points[3].name; return d; }, 'draft.points[].name'],
    ['a name that is a number', (d) => { d.points[3].name = 4; return d; }, 'draft.points[].name'],
    ['a leg too few', (d) => { d.legs.pop(); return d; }, 'draft.legs'],
    ['a leg too many', (d) => { d.legs.push(d.legs[0]); return d; }, 'draft.legs'],
    ['legs without points', (d) => ({ ...d, points: [] }), 'draft.legs'],
    ['a line of one place', (d) => { d.legs[0].line.length = 1; return d; }, 'draft.legs[].line'],
    ['a place on a line that is none', (d) => { d.legs[2].line[1] = ['14', '50']; return d; }, 'draft.legs[].line'],
    ['a line that begins beside its point', (d) => { d.legs[1].line[0] = [14.2100001, 49.96]; return d; }, 'draft.legs[].line'],
    ['a line that ends beside its point', (d) => { d.legs[2].line.at(-1)[1] += 1e-9; return d; }, 'draft.legs[].line'],
    ['a straight leg that is searched', (d) => { Object.assign(d.legs[1], { along: 'straight', state: 'searching' }); return d; }, 'draft.legs[].state'],
    ['a lost straight leg', (d) => { Object.assign(d.legs[1], { along: 'straight', state: 'lost', scenic: false }); return d; }, 'draft.legs[].state'],
    ['a track of a file that is searched', (d) => { Object.assign(d.legs[1], { along: 'own', state: 'noData' }); return d; }, 'draft.legs[].state'],
    ['a lost leg that is scenic', (d) => { Object.assign(d.legs[1], { state: 'lost', scenic: true }); return d; }, 'draft.legs[].state'],
    ['a credit of a leg along a road', (d) => { d.legs[1].source = 'somebody'; return d; }, 'draft.legs[].state'],
    ['a state nobody knows', (d) => { d.legs[0].state = 'maybe'; return d; }, 'draft.legs[].state'],
    ['something to follow nobody knows', (d) => { d.legs[0].along = 'cable'; return d; }, 'draft.legs[].along'],
  ])('%s', (_name, spoil, path) => {
    const { drawing, problem } = readDrawing(spoil(draft()), 'draft');
    expect(drawing).toBeNull();
    expect(problem).toMatch(new RegExp(`^${path.replace(/[[\].]/g, '\\$&')}: `));
  });

  it('for its size: too many points, too many places', () => {
    /** Without a name, as in a course drawn from scratch; all at one place, which is allowed. */
    const big = (count: number, places: number) => ({
      ...EMPTY_DRAWING,
      points: Array.from({ length: count }, (_, i) => ({ id: `p${i}`, at: [14, 50] })),
      legs: Array.from({ length: Math.max(count - 1, 0) }, (_, i) => (
        { along: 'own', state: 'done', scenic: false, line: Array.from({ length: i === 0 ? places : 2 }, () => [14, 50]) })),
    });
    expect(readDrawing(big(MAX_POINTS, 2), 'd').problem).toBeNull();
    expect(readDrawing(big(MAX_POINTS + 1, 2), 'd').problem).toMatch(/^d\.points: expected at most 1000/);
    expect(readDrawing(big(3, MAX_PLACES - 2), 'd').problem).toBeNull();
    expect(readDrawing(big(3, MAX_PLACES - 1), 'd').problem).toMatch(/^d\.legs\[\]\.line/);
  });

  it('says where the problem is and nothing of the course, which is secret', () => {
    const { problem } = readDrawing({ ...draft(), legs: [{ along: 'Tajný hrad', state: 'done', scenic: false, line: [[14.123, 49.987], [1, 2]] }] }, 'draft');
    expect(problem).not.toMatch(/hrad|14\.123|49\.987|CP/);
  });
});

describe('what does not take the drawing along', () => {
  it.each<[string, object]>([
    ['rules that make no sense', { rules: { kind: 'own', limits: 5 } }],
    ['rules that are a text', { rules: 'fai' }],
    ['rules of its own without numbers', { rules: { kind: 'own' } }],
    ['published rules of nobody', { rules: { kind: 'fai' } }],
    ['a version of the data that is a number', { dataVersion: 7 }],
    ['fields that are missing', { rules: undefined, dataVersion: undefined }],
  ])('%s', (_name, change) => {
    const [key, other] = Object.keys(change);
    expect(readDrawing({ ...draft(), ...change }, 'draft').drawing).toEqual({ ...draft(), [key]: null, ...(other ? { [other]: null } : {}) });
  });

  it('copies only the fields it knows', () => {
    const value = draft();
    Object.assign(value, { script: '<b>', points: value.points.map((p: object) => ({ ...p, html: 'x' })) });
    expect(readDrawing(value, 'draft').drawing).toEqual(draft());
  });

  it('allows a longitude from a map turned around the world', () => {
    const drawing = appendPoint(EMPTY_DRAWING, { id: 'a', at: [374.1, 50] });
    expect(readDrawing(stored(drawing), 'd').drawing).toEqual(drawing);
  });
});

it('a drawing belongs to the course it has the checksum of', () => {
  const { geojson } = drawn().map!;
  expect(courseDrawing.read(applied(), 'd', newNotes(false))).toEqual(applied());
  expect(isDrawingOf(applied(), geojson)).toBe(true);
  expect(isDrawingOf(applied(), stored(geojson))).toBe(true);
  expect(isDrawingOf(applied(), { ...(geojson as object), name: 'other' })).toBe(false);
  expect(isDrawingOf(applied(), null)).toBe(false);
  expect(isDrawingOf(EMPTY_DRAWING, geojson)).toBe(false);
  expect(isDrawingOf({ ...EMPTY_DRAWING, course: courseChecksum(geojson as never) }, geojson)).toBe(true);
});

it('a course declares its legs only on lines, and odd features do no harm', () => {
  const feature = (properties: unknown, geometry: unknown) => ({ type: 'Feature', properties, geometry });
  const line = { type: 'LineString', coordinates: [[14, 50], [15, 50]] };
  const course = (...features: unknown[]) => ({ type: 'FeatureCollection', features });
  expect(declaresLegs(course(feature({ airqLeg: 0 }, line)))).toBe(true);
  // From a KML every value is a text, and a damaged number is still a declaration.
  expect(declaresLegs(course(feature(null, null), feature({ airqLeg: 'x' }, line)))).toBe(true);
  expect(declaresLegs(feature({ airqLeg: 0 }, line) as never)).toBe(true);
  expect(declaresLegs(course(feature({ name: 'A' }, line), feature({ airqLeg: 0 }, null), feature('airqLeg', line), {}))).toBe(false);
  expect(declaresLegs(null)).toBe(false);
});

// 2026-12-31: a suggested course replaced the legs chosen by hand; the mark has to survive a save and the file.
it('a leg the user decided about is still his after a save and a load', () => {
  const drawing = chooseWay(draft() as CourseDrawing, 0, { along: 'straight', points: [] });
  expect(drawing.legs[0].chosen).toBe(true);
  expect(readDrawing(stored(drawing), 'drawing').drawing!.legs.map(({ chosen }) => chosen)).toEqual(drawing.legs.map(({ chosen }) => chosen));
  // A drawing stored before the mark existed opens as well; nobody has decided about its legs.
  const old = stored(drawing) as any;
  for (const leg of old.legs) delete leg.chosen;
  expect(readDrawing(old, 'drawing').drawing!.legs.some((leg) => 'chosen' in leg)).toBe(false);
  // Nonsense in our own storage costs the mark, never the drawing.
  old.legs[0].chosen = 'yes';
  expect(readDrawing(old, 'drawing').drawing!.legs).toHaveLength(drawing.legs.length);
});

// 2027-01-02: the map guessed which variant a drawing belongs to, and wrote it over another one.
it('the variant a drawing belongs to survives a save and a load, and nonsense there costs only the label', () => {
  for (const notes of [newNotes(true), newNotes(false)]) {
    expect(courseDrawing.read(stored({ ...draft(), variant: 'v-12ab' }), 'd', notes)).toEqual({ ...draft(), variant: 'v-12ab' });
    for (const variant of [null, 7, '', 'two words', '<b>', 'x'.repeat(65)]) {
      expect(courseDrawing.read({ ...draft(), variant }, 'd', notes)).toEqual(draft());
    }
  }
});
