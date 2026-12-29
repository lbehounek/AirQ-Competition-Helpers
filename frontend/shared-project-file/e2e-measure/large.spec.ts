import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium, expect, test } from '@playwright/test';

const PHOTOS = Number(process.env.PROJECT_FILE_PHOTOS ?? 300);
const MEGABYTES = Number(process.env.PROJECT_FILE_MB ?? 8);

/** Memory of all processes of the browser with this profile, in MB (Linux only). */
function memoryOf(profile: string): { total: number; largest: number } {
  const processes = fs.readdirSync('/proc').filter((name) => /^\d+$/.test(name)).map((pid) => {
    try {
      const ppid = Number(/^PPid:\s+(\d+)/m.exec(fs.readFileSync(`/proc/${pid}/status`, 'utf8'))?.[1]);
      const command = fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8');
      // PSS: memory shared by several processes is counted once in the sum.
      const kb = Number(/^Pss:\s+(\d+)/m.exec(fs.readFileSync(`/proc/${pid}/smaps_rollup`, 'utf8'))?.[1] ?? 0);
      return { pid: Number(pid), ppid, command, mb: kb / 1024 };
    } catch {
      return null; // ended meanwhile, or not ours
    }
  }).filter((p) => p !== null);
  const ours = new Set(processes.filter((p) => p.command.includes(profile)).map((p) => p.pid));
  for (let size = -1; size !== ours.size;) {
    size = ours.size;
    for (const p of processes) if (ours.has(p.ppid)) ours.add(p.pid);
  }
  const sizes = processes.filter((p) => ours.has(p.pid)).map((p) => p.mb);
  return { total: Math.round(sizes.reduce((a, b) => a + b, 0)), largest: Math.round(Math.max(0, ...sizes)) };
}

test(`${PHOTOS} photos of ${MEGABYTES} MB`, async ({ baseURL }) => {
  // A profile on the disk: a private window would keep the whole storage in memory.
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'airq-measure-'));
  const context = await chromium.launchPersistentContext(profile, { baseURL, acceptDownloads: true });
  try {
    const page = await context.newPage();
    await page.goto('/');
    await page.waitForFunction(() => 'projectFile' in window);

    /** Run one step and say how long it took and how far the memory went. */
    const measured = async <T>(what: string, run: () => Promise<T>): Promise<T> => {
      const before = memoryOf(profile);
      let peak = before;
      const timer = setInterval(() => {
        const now = memoryOf(profile);
        peak = { total: Math.max(peak.total, now.total), largest: Math.max(peak.largest, now.largest) };
      }, 200);
      const started = Date.now();
      try {
        return await run();
      } finally {
        clearInterval(timer);
        console.log(`${what}: ${((Date.now() - started) / 1000).toFixed(1)} s, all processes ${before.total} -> ${peak.total} MB, largest one ${before.largest} -> ${peak.largest} MB`);
      }
    };

    const id = await measured('prepare', () => page.evaluate(([count, mb]) => window.projectFile.storeLarge(count, mb), [PHOTOS, MEGABYTES]));
    const file = path.join(profile, 'saved.zip');
    const downloading = page.waitForEvent('download', { timeout: 0 });
    const saved = await measured('save', () => page.evaluate((c) => window.projectFile.save(c), id));
    // The six the small competition has besides the one replaced by ours.
    expect(saved).toMatchObject({ status: 'saved', photoCount: PHOTOS + 6, photoProblems: [] });
    await measured('write the download', async () => { fs.renameSync(await (await downloading).path(), file); });
    console.log(`the file has ${(fs.statSync(file).size / 1e9).toFixed(2)} GB`);

    await page.setInputFiles('#file', file);
    const opened = await measured('check and open', () => page.evaluate(() => window.projectFile.open()));
    expect(opened).toMatchObject({ status: 'opened', photoProblems: [] });
    const { checkMs, writeMs } = opened as { checkMs: number; writeMs: number };
    console.log(`of that check ${(checkMs / 1000).toFixed(1)} s, writing ${(writeMs / 1000).toFixed(1)} s`);
  } finally {
    await context.close();
    fs.rmSync(profile, { recursive: true, force: true });
  }
});
