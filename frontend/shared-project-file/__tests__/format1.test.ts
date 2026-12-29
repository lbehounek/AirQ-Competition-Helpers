/**
 * A file saved by format version 1 in December 2026. It has to open for ever.
 *
 * NEVER save `fixtures/format-1.zip` again. When this fails, the package has lost the
 * ability to open what users have on their disks; that is what needs repairing. A new
 * version of the format gets a file of its own next to it. `format-1.opened.json` is
 * what has to be stored after opening; it may only grow by fields the apps added.
 */
import fs from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { BACKENDS, competitionFiles, type Backend } from './support/backends';
import { check, open } from './support/results';

const fixture = (name: string) => fs.readFileSync(new URL(`./fixtures/${name}`, import.meta.url));

describe.each(BACKENDS)('a file of version 1 on $name', ({ create }) => {
  let backend: Backend | undefined;
  afterEach(() => backend?.dispose());

  it('opens with everything in it', async () => {
    backend = create();
    const file = new File([fixture('format-1.zip')], 'format-1.zip');
    expect(await check(file)).toMatchObject({ name: 'Rallye „Žďár“ 1/2 "finále"', photoCount: 7, photoProblems: [], leftBehind: [] });
    const { competition } = await open(backend.storage, file);
    const files = await competitionFiles(backend.storage, competition.id);
    const opened = JSON.stringify({ competition, files })
      .replaceAll(competition.id, 'COMPETITION')
      .replaceAll((files['session.json'] as { id: string }).id, 'SESSION');
    expect(JSON.parse(opened)).toEqual(JSON.parse(fixture('format-1.opened.json').toString()));
  });
});
