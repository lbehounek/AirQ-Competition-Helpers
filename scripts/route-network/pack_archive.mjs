#!/usr/bin/env node
/**
 * Step 4: pack the finished data into the archive the builds download, and make its manifest.
 *
 *   node scripts/route-network/pack_archive.mjs <network directory> <airspace.json> <output directory>
 *
 * The network directory holds what build_network.py and build_airfields.py made of one map.
 *
 * Writes `course-data-<version>.tar` and `course-data.json` (the manifest) into the output
 * directory. The same input gives the same bytes on every machine, so anybody can check an
 * archive by making it again. Nothing is uploaded and nothing in the repository changes;
 * the next steps are in .claude/skills/course-data/SKILL.md.
 *
 * Standard library only.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gunzipSync } from 'node:zlib';

import { parseAirfields } from '../../frontend/shared-route-network/src/airfields.ts';
import { LAYERS } from '../../frontend/shared-route-network/src/classes.ts';
import { decodeTile } from '../../frontend/shared-route-network/src/tile.ts';
import { CourseDataProblem, archiveName, contentProblems, readDirectory, sha256, versionOf, writeArchive } from '../fetch-course-data.mjs';

/**
 * The text beside the data. Both licences ask for the source, the licence and a note of
 * what was changed, wherever the data go, and the archive is public on its own.
 */
const licences = (network, airspace) => `Map data for drawing a course in AirQ Competition Helpers

index.json, airfields.json and the directories ${LAYERS.join(', ')}
  Contain information from OpenStreetMap, (c) OpenStreetMap contributors, as of ${network}.
  Available under the Open Database License (ODbL) 1.0.
  https://www.openstreetmap.org/copyright
  https://opendatacommons.org/licenses/odbl/1-0/
  Changes: only roads, tracks, railways, waterways and power lines of 110 kV and more or of
  a voltage that is not in the map are kept, without their names and tags but for the numbers
  of roads; lines are simplified to 5 m, joined and cut into tiles. Short straight links that
  are not in the map are added between tracks side by side and between the ends of power
  lines. Of airfields only the name, code, kind and one place are kept. The programs that do
  it are in scripts/route-network of the source code of the application.

airspace.json
  The border of the country ("covered") contains information from OpenStreetMap, (c)
  OpenStreetMap contributors, as of ${network}, under the ODbL as above.
  Changes: joined into one line and simplified to 50 m.
  Everything else is airspace by openAIP, https://www.openaip.net, as of ${airspace}.
  Available under Creative Commons Attribution-NonCommercial 4.0 International (CC BY-NC 4.0),
  so it must not be used commercially.
  https://creativecommons.org/licenses/by-nc/4.0/
  Changes: only areas that begin below 5,000 ft or FL 50, coordinates rounded to 5 decimals.
  A help for preparing a course. It does not replace the AIP and NOTAM.
`;

/** The `data` day of a JSON file of the data; the version is made from it. */
function dayOf(files, name) {
  const { data } = JSON.parse(files.get(name).toString('utf8'));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) throw new CourseDataProblem(`${name} does not say the day of its data`);
  return data;
}

/**
 * Pack a data set given as a Map of name to content, without LICENCES.txt. Returns
 * `{ manifest, archive }`. Refuses what the app could not use: it would be found only by
 * a person whose leg is not offered a road.
 */
export function packCourseData(source) {
  const files = new Map(source);
  // Written first, so that the check below reports a missing index in its own words.
  files.set('LICENCES.txt', Buffer.from('-'));
  const problems = contentProblems(files);
  const layers = problems.length ? [] : Object.keys(JSON.parse(files.get('index.json').toString('utf8')).layers);
  if (!problems.length && layers.sort().join() !== [...LAYERS].sort().join()) {
    problems.push(`layers ${layers.join(', ')}; the app knows ${LAYERS.join(', ')}`);
  }
  if (problems.length) throw new CourseDataProblem(`These data cannot be packed:\n  ${problems.slice(0, 10).join('\n  ')}`);
  for (const [name, content] of files) {
    try {
      if (name.endsWith('.bin')) decodeTile(gunzipSync(content));
      if (name === 'airfields.json') parseAirfields(content);
    } catch (error) {
      throw new CourseDataProblem(`${name} cannot be read by the app: ${error.message}`);
    }
  }
  const network = dayOf(files, 'index.json'), airspace = dayOf(files, 'airspace.json');
  // LICENCES.txt names one day of the map for both.
  if (dayOf(files, 'airfields.json') !== network) throw new CourseDataProblem('airfields.json and index.json are of different days; make both of one map');
  files.set('LICENCES.txt', Buffer.from(licences(network, airspace)));
  const archive = writeArchive(files);
  const sum = sha256(archive);
  const version = versionOf(network > airspace ? network : airspace, sum);
  return {
    archive,
    manifest: { version, network, airspace, archive: archiveName(version), sha256: sum, bytes: archive.length, files: files.size },
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [networkDir, airspaceFile, outDir, ...rest] = process.argv.slice(2);
  if (!outDir || rest.length) {
    console.error('usage: pack_archive.mjs <network directory> <airspace.json> <output directory>');
    process.exit(2);
  }
  try {
    const files = readDirectory(networkDir);
    files.set('airspace.json', readFileSync(airspaceFile));
    const { manifest, archive } = packCourseData(files);
    mkdirSync(outDir, { recursive: true });
    const target = join(outDir, manifest.archive);
    if (!existsSync(target)) writeFileSync(target, archive);
    writeFileSync(join(outDir, 'course-data.json'), `${JSON.stringify(manifest, null, 2)}\n`);
    // The area is said aloud: a region packed by mistake has the same shape as the country.
    console.log(`Area: ${JSON.parse(files.get('index.json').toString('utf8')).area}`);
    console.log(`${target}\n  ${manifest.files} files, ${(manifest.bytes / 1e6).toFixed(1)} MB, sha256 ${manifest.sha256}`);
    console.log(`${join(outDir, 'course-data.json')}\n  the manifest for frontend/map-corridors/course-data.json`);
  } catch (error) {
    console.error(error instanceof CourseDataProblem ? error.message : error);
    process.exit(1);
  }
}
