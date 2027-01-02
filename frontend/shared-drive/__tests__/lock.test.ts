/** One tab sends a competition at a time. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { withBackupLock } from '../src/lock';

afterEach(() => vi.unstubAllGlobals());

/** Locks as a browser has them, for the one mode that is used. */
function browserLocks() {
  const held = new Set<string>();
  return {
    held,
    async request(name: string, options: { ifAvailable?: boolean }, run: (lock: object | null) => unknown) {
      if (held.has(name)) return run(options.ifAvailable ? null : {});
      held.add(name);
      try { return await run({ name }); } finally { held.delete(name); }
    },
  };
}

describe('the lock of a backup', () => {
  it('lets one tab in and tells the other that it is busy, without running it', async () => {
    const locks = browserLocks();
    vi.stubGlobal('navigator', { locks });
    let end!: (value: string) => void;
    const first = withBackupLock('comp-1', () => new Promise<string>((resolve) => { end = resolve; }));
    await Promise.resolve();
    const second = vi.fn(async () => 'second');
    expect(await withBackupLock('comp-1', second)).toBe('busy');
    expect(second).not.toHaveBeenCalled();
    // Another competition is not held up.
    expect(await withBackupLock('comp-2', async () => 'other')).toBe('other');
    end('first');
    expect(await first).toBe('first');
    expect(await withBackupLock('comp-1', second)).toBe('second');
  });

  it('is free again after a backup that threw', async () => {
    const locks = browserLocks();
    vi.stubGlobal('navigator', { locks });
    await expect(withBackupLock('comp-1', async () => { throw new Error('boom'); })).rejects.toThrow('boom');
    expect(locks.held.size).toBe(0);
  });

  it('has a name of its own, so that saving in another tab is not held up, and says nothing but the id', async () => {
    const request = vi.fn(async (_name: string, _options: object, run: (lock: object) => unknown) => run({}));
    vi.stubGlobal('navigator', { locks: { request } });
    await withBackupLock('comp-1', async () => 1);
    expect(request.mock.calls[0]!.slice(0, 2)).toEqual(['airq-backup-comp-1', { ifAvailable: true }]);
  });

  it('simply runs where there are no locks', async () => {
    vi.stubGlobal('navigator', {});
    expect(await withBackupLock('comp-1', async () => 7)).toBe(7);
  });
});
