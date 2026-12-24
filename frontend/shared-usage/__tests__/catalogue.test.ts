// @vitest-environment node
// The list of events exists four times: as types, as calls in the apps, as the
// table people read and as the list the relay lets through. A name missing from
// one of them is a report nobody can interpret, one that is thrown away, or a
// line in the table that never gets data.
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { SITE_ID } from '../vitePlugin';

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

/**
 * `UsageEvents` as data: `{ event: { field: [allowed values] } }`. Read through
 * the compiler, because most values are named types (CountBucket, GroundSign).
 * Throws on anything but text literals: such a type would not be closed.
 */
function catalogueFromTypes(): Record<string, Record<string, string[]>> {
  const file = path.join(FRONTEND, 'shared-usage/src/events.ts');
  // Literal unions need no library types; without them this takes a fraction.
  const program = ts.createProgram([file], { noLib: true, types: [], strict: true, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler });
  const checker = program.getTypeChecker();
  const source = program.getSourceFile(file)!;
  const events = source.statements.find((s): s is ts.InterfaceDeclaration => ts.isInterfaceDeclaration(s) && s.name.text === 'UsageEvents')!;
  const fieldsOf = (type: ts.Type) => checker.getPropertiesOfType(type).map((p) => [p.name, checker.getTypeOfSymbolAtLocation(p, events)] as const);
  const literals = (where: string, type: ts.Type): string[] =>
    (type.isUnion() ? type.types : [type]).map((t) => {
      if (!t.isStringLiteral()) throw new Error(`${where} is not a closed list of words: ${checker.typeToString(t)}`);
      return t.value;
    }).sort();
  return Object.fromEntries(fieldsOf(checker.getTypeAtLocation(events)).map(([event, data]) => [
    event,
    data.flags & ts.TypeFlags.Undefined ? {} : Object.fromEntries(fieldsOf(data).map(([field, type]) => [field, literals(`${event}.${field}`, type)])),
  ]));
}

const RELAY = path.join(FRONTEND, '../relay/a.php');

/**
 * The relay with its list written anew from the types, everything else as it is.
 * Throws when the place for the list is gone, or when a word would need quoting
 * in PHP.
 */
function relayFromTypes(): string {
  const quoted = (word: string) => {
    if (!/^[a-z0-9_+-]+$/.test(word)) throw new Error(`not a plain word: ${word}`);
    return `'${word}'`;
  };
  const events = Object.entries(catalogueFromTypes()).map(([event, fields]) => {
    const list = Object.entries(fields).map(([field, values]) => `${quoted(field)} => [${values.map(quoted).join(', ')}]`);
    return `    ${quoted(event)} => [${list.join(', ')}],\n`;
  });
  const parts = readFileSync(RELAY, 'utf8').split(/(?<=^const CATALOGUE = \[\n)(?: .*\n)*(?=\];\n\/\/ END CATALOGUE$)/m);
  if (parts.length !== 2) throw new Error('relay/a.php has no place for the catalogue');
  return parts.join(events.join(''));
}

describe('the event catalogue', () => {
  // The relay is one file on another host, so it carries a copy. After a change of
  // events.ts write it anew with `pnpm exec vitest run -u` here, and upload the
  // relay: until then it drops what it does not know.
  it('is exactly what the relay lets through', async () => {
    expect(Object.keys(catalogueFromTypes()).sort()).toEqual(typed);
    await expect(relayFromTypes()).toMatchFileSnapshot(RELAY);
  });
  // A relay for another website id would drop every report without a word.
  it('is reported under the website id the relay accepts', () => {
    expect(readFileSync(RELAY, 'utf8')).toContain(`const WEBSITE_ID = '${SITE_ID}';`);
  });
  it('finds the events at all', () => {
    expect(typed.length).toBeGreaterThan(40);
  });
  it('documents exactly the events that exist', () => {
    expect(documented).toEqual(typed);
  });
  it('documents every field in the row of its event, and every word it can hold', () => {
    const text = readFileSync(path.join(FRONTEND, '../docs/analytics.md'), 'utf8');
    const missing = Object.entries(catalogueFromTypes()).flatMap(([event, fields]) => {
      const row = text.split('\n').find((line) => line.startsWith(`| \`${event}\` |`)) ?? '';
      return Object.entries(fields).flatMap(([field, values]) => [
        ...(row.includes(`\`${field}\``) || row.includes('same as above') ? [] : [`${event}.${field}`]),
        // Several rows share a list, so a word may be explained in another row.
        // The ground signs are the FAI list, of which the table names the ends.
        ...(field === 'sign' ? [] : values).filter((v) => !text.includes(`\`${v}\``)).map((v) => `${event}.${field}: ${v}`),
      ]);
    });
    expect(missing).toEqual([]);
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
