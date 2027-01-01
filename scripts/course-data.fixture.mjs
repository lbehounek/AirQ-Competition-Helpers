/**
 * A tiny but complete set of map data for the tests in this directory, made by the real
 * packer, so its manifest and its archive are what a published version would have.
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { gzipSync } from 'node:zlib';

import { LAYERS } from '../frontend/shared-route-network/src/classes.ts';
import { encodeTile } from '../frontend/shared-route-network/src/tile.ts';
import { NETWORK_FORMAT, readArchive } from './fetch-course-data.mjs';
import { packCourseData } from './route-network/pack_archive.mjs';

/**
 * `{ manifest, archive, files }` of a country with `tiles` tiles in each layer. `airspace`
 * is the day of the airspace; another day gives another version. `change` may edit the Map
 * of files before packing.
 */
export function sampleData({ tiles = 2, airspace = '2026-12-30', change = () => {} } = {}) {
  const source = new Map([
    ['airspace.json', Buffer.from(JSON.stringify({ format: 1, data: airspace, attribution: 'test', covered: [[15, 50], [16, 50], [16, 51], [15, 50]], areas: [{ name: 'LKXX CTR' }] }))],
    ['airfields.json', Buffer.from(JSON.stringify({ format: 1, data: '2026-12-01', attribution: 'test', airfields: [{ name: 'Testov', code: 'LKXX', kind: 'airfield', at: [15.1, 50.1] }] }))],
  ]);
  const layers = {};
  LAYERS.forEach((layer, number) => {
    layers[layer] = {};
    for (let i = 0; i < tiles; i += 1) {
      const content = gzipSync(encodeTile([{ kind: 0, points: Int32Array.of(1500000 + i, 5000000, 1500100 + i, 5000100 + number) }]));
      source.set(`${layer}/${75 + (i % 35)}_${240 + Math.floor(i / 35)}.bin`, content);
      layers[layer][`${75 + (i % 35)}_${240 + Math.floor(i / 35)}`] = content.length;
    }
  });
  source.set('index.json', Buffer.from(JSON.stringify({ format: NETWORK_FORMAT, area: 'Test', tile: 0.2, scale: 100000, layers, data: '2026-12-01', attribution: 'test' })));
  change(source);
  const { manifest, archive } = packCourseData(source);
  return { manifest, archive, files: readArchive(archive) };
}

/** Write a Map of name to content under `dir`; returns `dir`. */
export function writeFiles(dir, files) {
  for (const [name, content] of files) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), content);
  }
  return dir;
}
