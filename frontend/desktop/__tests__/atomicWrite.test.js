// STO-02, 2026-12-23: every file the main process wrote was truncated first and
// filled afterwards, so a power cut or a full disk destroyed the previous
// content. "Interrupted" is simulated the way it happens: `writeFileSync` puts
// half of the bytes on the disk and then fails.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { atomicWriteFileSync, sweepStaleTempFiles } = require('../lib/atomicWrite');
const { createStorageFiles } = require('../lib/storageFiles');

let dir;
const at = (...parts) => path.join(dir, ...parts);
const errno = (code) => Object.assign(new Error(`${code}: simulated`), { code });

/** The next write stops half way, as on a full disk. */
function interruptWrites() {
  const real = fs.writeFileSync;
  return vi.spyOn(fs, 'writeFileSync').mockImplementation((target, data, ...rest) => {
    const bytes = Buffer.from(data);
    real(target, bytes.subarray(0, Math.floor(bytes.length / 2)), ...rest);
    throw errno('ENOSPC');
  });
}

beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'airq-atomic-')); });
afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('storage writes that are interrupted (STO-02)', () => {
  it('leave the previous JSON complete, and no leftovers', () => {
    const files = createStorageFiles(() => dir);
    files.writeJson(dir, 'session.json', { photos: ['a', 'b'] });
    interruptWrites();

    expect(() => files.writeJson(dir, 'session.json', { photos: ['a', 'b', 'c'] })).toThrow('ENOSPC');

    expect(files.readJsonResult(dir, 'session.json')).toEqual({ status: 'ok', data: { photos: ['a', 'b'] } });
    expect(fs.readdirSync(dir)).toEqual(['session.json']);
  });

  it('leave the previous photo complete', () => {
    const files = createStorageFiles(() => dir);
    files.savePhoto(dir, 'p1', Buffer.from('OLD-JPEG').toString('base64'), 'image/jpeg');
    interruptWrites();
    expect(() => files.savePhoto(dir, 'p1', Buffer.from('NEW-LONGER-JPEG').toString('base64'), 'image/jpeg'))
      .toThrow('ENOSPC');
    expect(fs.readFileSync(at('p1.jpg'), 'utf8')).toBe('OLD-JPEG');
  });
});

describe('atomicWriteFileSync', () => {
  it('flushes the content before it takes the name of the target', () => {
    const order = [];
    for (const name of ['writeFileSync', 'fsyncSync', 'renameSync']) {
      const real = fs[name];
      vi.spyOn(fs, name).mockImplementation((...args) => { order.push(name); return real(...args); });
    }
    atomicWriteFileSync(at('a.json'), 'x');
    expect(order).toEqual(['writeFileSync', 'fsyncSync', 'renameSync']);
  });

  it('waits for a target another program holds open for a moment', () => {
    fs.writeFileSync(at('a.json'), 'old');
    const real = fs.renameSync;
    let refusals = 2;
    vi.spyOn(fs, 'renameSync').mockImplementation((...args) => {
      if (refusals-- > 0) throw errno('EPERM');
      return real(...args);
    });
    atomicWriteFileSync(at('a.json'), 'new');
    expect(fs.readFileSync(at('a.json'), 'utf8')).toBe('new');
  });

  it('gives up on a target that stays locked, and keeps it', () => {
    fs.writeFileSync(at('a.json'), 'old');
    vi.spyOn(fs, 'renameSync').mockImplementation(() => { throw errno('EBUSY'); });
    expect(() => atomicWriteFileSync(at('a.json'), 'new')).toThrow('EBUSY');
    expect(fs.readdirSync(dir)).toEqual(['a.json']);
    expect(fs.readFileSync(at('a.json'), 'utf8')).toBe('old');
  });

  // Creating symbolic links needs a privilege on Windows.
  it.skipIf(process.platform === 'win32')('writes through a symbolic link instead of replacing it', () => {
    fs.writeFileSync(at('real.json'), 'old');
    fs.symlinkSync(at('real.json'), at('link.json'));
    atomicWriteFileSync(at('link.json'), 'new');
    expect(fs.lstatSync(at('link.json')).isSymbolicLink()).toBe(true);
    expect(fs.readFileSync(at('real.json'), 'utf8')).toBe('new');
  });
});

describe('sweepStaleTempFiles', () => {
  const HOUR_AGO = new Date(Date.now() - 3_600_000);

  it('removes only its own old temporary files', async () => {
    const stale = 'session.json.4242-0123456789ab.airq-tmp';
    const fresh = 'session.json.4243-0123456789ab.airq-tmp';
    fs.mkdirSync(at('competitions', 'comp-1'), { recursive: true });
    const files = {
      stale: at('competitions', 'comp-1', stale),
      // May belong to a second copy of the app that is writing right now.
      fresh: at('competitions', 'comp-1', fresh),
      users: at('competitions', 'comp-1', 'notes.airq-tmp'),
      json: at('competitions', 'comp-1', 'session.json'),
    };
    for (const file of Object.values(files)) fs.writeFileSync(file, 'x');
    for (const key of ['stale', 'users', 'json']) fs.utimesSync(files[key], HOUR_AGO, HOUR_AGO);

    expect(await sweepStaleTempFiles(dir)).toBe(0); // not recursive: nothing here
    expect(await sweepStaleTempFiles(dir, { recursive: true })).toBe(1);
    expect(fs.readdirSync(at('competitions', 'comp-1')).sort())
      .toEqual(['notes.airq-tmp', 'session.json', fresh].sort());
  });

  it('recognises the names the writer really uses', async () => {
    vi.spyOn(fs, 'renameSync').mockImplementation(() => { throw errno('EIO'); });
    vi.spyOn(fs, 'unlinkSync').mockImplementation(() => {}); // died before cleaning up
    expect(() => atomicWriteFileSync(at('a.json'), 'x')).toThrow('EIO');
    expect(fs.readdirSync(dir)).toHaveLength(1);
    expect(await sweepStaleTempFiles(dir, { now: Date.now() + 3_600_000 })).toBe(1);
    expect(fs.readdirSync(dir)).toEqual([]);
  });

  it('does nothing in a directory that does not exist yet', async () => {
    await expect(sweepStaleTempFiles(at('nope'), { recursive: true })).resolves.toBe(0);
  });
});
