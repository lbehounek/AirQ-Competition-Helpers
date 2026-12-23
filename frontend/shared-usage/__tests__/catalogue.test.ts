// @vitest-environment node
// The list of events exists three times: as types, as calls in the apps and as
// the table people read. A name missing from one of them is either a report
// nobody can interpret or a line in the table that never gets data.
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const FRONTEND = path.resolve(__dirname, '../..');
const APPS = ['landing', 'photo-helper', 'map-corridors'];

/** Every source file below `dir`, tests excluded. */
const sources = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) return e.name === '__tests__' ? [] : sources(full);
    return /\.tsx?$/.test(e.name) && !/\.(test|spec)\./.test(e.name) ? [readFileSync(full, 'utf8')] : [];
  });

/** Every `track(` / `trackOnce(` call: the first argument, and the call up to its first `)`. */
const calls = (files: string[]) =>
  files.flatMap((text) => [...text.matchAll(/\btrack(?:Once)?\(\s*([^,)\s]+)[^)]*/g)].map((m) => ({ name: m[1], whole: m[0] })));

const byApp = Object.fromEntries(APPS.map((app) => [app, calls(sources(path.join(FRONTEND, app, 'src')))]));
const shared = calls(['tour.ts', 'saveFailure.ts'].map((file) =>
  readFileSync(path.join(FRONTEND, 'shared-usage/src', file), 'utf8')));
const literal = (argument: string) => /^'([a-z0-9_]+)'$/.exec(argument)?.[1];

const typed = [...readFileSync(path.join(FRONTEND, 'shared-usage/src/events.ts'), 'utf8')
  .split('export interface UsageEvents {')[1].split('\n}')[0]
  .matchAll(/^ {2}([a-z0-9_]+):/gm)].map((m) => m[1]).sort();
const documented = [...readFileSync(path.join(FRONTEND, '../docs/analytics.md'), 'utf8')
  .matchAll(/^\| `([a-z0-9_]+)` \|/gm)].map((m) => m[1]).sort();

describe('the event catalogue', () => {
  it('finds the events at all', () => {
    expect(typed.length).toBeGreaterThan(40);
  });
  it('documents exactly the events that exist', () => {
    expect(documented).toEqual(typed);
  });
  it('sends every event that exists', () => {
    const sent = [...Object.values(byApp).flat(), ...shared].map((c) => literal(c.name));
    expect(typed.filter((name) => !sent.includes(name))).toEqual([]);
  });
  it.each(APPS)('%s names every event with a literal and never makes the same report in two places', (app) => {
    expect(byApp[app].filter((c) => !literal(c.name))).toEqual([]);
    // Compared with its data: the clean-up offer is turned down in two components,
    // and the event says in which.
    const whole = byApp[app].map((c) => c.whole);
    expect(whole.filter((call, i) => whole.indexOf(call) !== i)).toEqual([]);
  });
  it('is the only way to report: no app talks to the page sender itself', () => {
    const all = APPS.flatMap((app) => sources(path.join(FRONTEND, app, 'src')));
    expect(all.filter((text) => /\b_t\b/.test(text))).toEqual([]);
  });
});
