import { afterEach, describe, expect, it } from 'vitest';
import { fileTimestamp } from '../utils/fileTimestamp';

const homeZone = process.env.TZ;
afterEach(() => {
  if (homeZone === undefined) delete process.env.TZ;
  else process.env.TZ = homeZone;
});

describe('the time in the name of a PDF is the time on the clock (2026-12-31)', () => {
  it.each([
    // It was UTC: "2026-06-30-22-05-09", the day before.
    ['Europe/Prague', '2026-07-01-00-05-09'],
    ['America/New_York', '2026-06-30-18-05-09'],
    ['UTC', '2026-06-30-22-05-09'],
  ])('%s', (zone, expected) => {
    process.env.TZ = zone;
    expect(fileTimestamp(new Date('2026-06-30T22:05:09Z'))).toBe(expected);
  });
});
