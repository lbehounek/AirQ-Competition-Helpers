import { describe, expect, it } from 'vitest';
import { checkBeforePdf, checkPart, isOnlyToCorrect, keysOfCheck, needsAnswer, placeToFix, stillAgreed, trayOf, whereToFix } from '../utils/checkBeforePdf';
import type { ApiPhoto, ApiPhotoSession } from '../types/api';

// The rules of the one question before the PDF; how it looks is in editorDialogAndPdf.test.tsx.

const photo = (id: string, extra: Partial<ApiPhoto> = {}): ApiPhoto => ({ id, filename: `${id}.jpg`, label: '', ...extra }) as ApiPhoto;
const photos = (prefix: string, count: number) => Array.from({ length: count }, (_, i) => photo(`${prefix}${i}`));

/** A session with these photos on the two sheets and in Candidates. */
const session = (set1: ApiPhoto[], set2: ApiPhoto[], tray: ApiPhoto[] = [], titles = ['SP - TP5', 'TP5 - FP']) => ({
  id: 's', mode: 'track', layoutMode: 'landscape',
  sets: { set1: { title: titles[0], photos: set1 }, set2: { title: titles[1], photos: set2 } },
  candidates: { photos: tray },
}) as unknown as ApiPhotoSession;

/** The check with letters nobody gave by hand, so they are in order: labels have tests of their own. */
const check = (s: ApiPhotoSession, isPrecision = false) =>
  checkBeforePdf(s, isPrecision, { mode: 'track', isPrecision, ...s.sets, chosen: 'letters', onMap: 'letters' });

describe('checkBeforePdf', () => {
  it('finds nothing on finished sheets', () => {
    const s = session(photos('a', 9), photos('b', 3));
    expect(check(s)).toEqual({ turning: null, track: null, labels: null, tray: [], freeCells: null, titles: [] });
    expect(needsAnswer(keysOfCheck(check(s), s), new Set())).toBe(false);
  });

  it('takes free cells for forgotten only when the second sheet was filled by hand', () => {
    expect(check(session(photos('a', 5), photos('b', 2))).freeCells).toEqual({ count: 4 });
    expect(check(session(photos('a', 5), [])).freeCells).toBeNull();
    expect(check(session(photos('pm-a', 5), photos('pm-b', 2))).freeCells).toBeNull();
    expect(check(session(photos('a', 5), photos('b', 2)), true).freeCells).toBeNull();
  });

  it('leaves out candidates that were put aside or belong to the other kind of sheet', () => {
    const tray = [photo('mine'), photo('rejected', { flag: 'reject' }), photo('takenOff', { keptOff: 'track' }), photo('pm-turning', { flag: 'pick-turning' })];
    expect(check(session(photos('a', 9), [], tray)).tray.map(p => p.id)).toEqual(['mine']);
  });

  it('asks about TPX only in a title that is printed', () => {
    const titles = ['SP - TPX', 'tpx - FP'];
    expect(check(session(photos('a', 9), photos('b', 1), [], titles)).titles.map(t => t.setKey)).toEqual(['set1', 'set2']);
    expect(check(session(photos('a', 9), [], [], titles)).titles.map(t => t.setKey)).toEqual(['set1']);
  });

  it('keeps an answer for what was shown and asks about anything new', () => {
    const before = session(photos('a', 9), [], [photo('x')]);
    const agreed = new Set(keysOfCheck(check(before), before).notes);
    const more = session(photos('a', 9), [], [photo('x'), photo('y')]);
    expect(needsAnswer(keysOfCheck(check(before), before), agreed)).toBe(false);
    expect(needsAnswer(keysOfCheck(check(more), more), agreed)).toBe(true);
  });

  it('forgets an answer when the thing is gone, but not that of the other kind of sheets (2026-12-31)', () => {
    const before = session(photos('a', 9), [], [photo('x'), photo('y')]);
    const { notes } = keysOfCheck(check(before), before);
    const agreed = new Set([...notes, 's/turningpoint/tray/z']);
    expect(stillAgreed(agreed, notes, before)).toBe(agreed);
    const placed = session([...photos('a', 8), photo('y')], [], [photo('x')]);
    const kept = stillAgreed(agreed, keysOfCheck(check(placed), placed).notes, placed);
    expect([...kept]).toEqual(['s/track/tray/x', 's/turningpoint/tray/z']);
    // An undo brings the photo back to Candidates: asked again.
    expect(needsAnswer(keysOfCheck(check(before), before), kept)).toBe(true);
  });

  it('leads to Candidates when a photo waits there, otherwise to the sheets', () => {
    const waiting = check(session(photos('a', 9), [], [photo('x')]));
    const title = check(session(photos('a', 9), [], [], ['SP - TPX', '']));
    expect([placeToFix(waiting), isOnlyToCorrect(waiting)]).toEqual(['tray', false]);
    expect([placeToFix(title), isOnlyToCorrect(title)]).toEqual(['sheets', true]);
  });

  it('of a PDF with both kinds lists the tray once and leads to the sheets with the problem (2026-12-31)', () => {
    /** The check of one kind; `free` = the first sheet has free cells while the second is used. */
    const part = (mode: 'track' | 'turningpoint', free: boolean, tray: ApiPhoto[] = []) => {
      const s = { ...session(photos('a', free ? 2 : 9), free ? photos('b', 1) : [], tray, ['', '']), mode };
      return checkPart(s, false, { mode, isPrecision: false, ...s.sets, chosen: 'letters', onMap: 'letters' });
    };
    const left = [photo('x')];
    expect(trayOf([part('track', false, left), part('turningpoint', false, left)]).map(p => p.id)).toEqual(['x']);
    // The same leftover is agreed to for each kind on its own.
    expect(part('track', false, left).keys.notes).not.toEqual(part('turningpoint', false, left).keys.notes);

    const lead = (track: boolean, turning: boolean, onScreen: 'track' | 'turningpoint', tray: ApiPhoto[] = []) =>
      whereToFix([part('track', track, tray), part('turningpoint', turning, tray)], onScreen);
    expect(lead(true, false, 'turningpoint')).toEqual({ kind: 'track', place: 'sheets' });
    expect(lead(true, true, 'turningpoint')).toEqual({ kind: 'turningpoint', place: 'sheets' });
    expect(lead(false, false, 'turningpoint', left)).toEqual({ kind: 'turningpoint', place: 'tray' });
  });
});
