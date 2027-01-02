// The numbers of the rules of LAA ČR for ultralight flying (Sportovní řád UL 2026, valid
// from 2026-04-01) that concern a course and what is looked for along it. Lengths in metres.
// Every number stands here once; what was not written in the rules says so.

/** Limits of all classes. */
export const LAA = {
  /** Art. 2.8.7(a)(b): a photo or a sign lies at most this far from the axis of the course. */
  besideMaxM: 200,
  /** Art. 2.8.7(c)(d): further than this from the course it is a false one. */
  falseBeyondM: 400,
  /** Art. 2.8.7(a)(b): and not sooner than this after a turning point. The start is none (owner, 2027-01-02). */
  afterPointM: 2000,
  /** Art. 2.10.3(c): no part of a course is flown twice within this on each side of it. */
  twiceWithinM: 500,
} as const

/** Limits of class B, which class C shares (art. 1.2.2): art. 2.8.7(f), the number in brackets by each. */
export const LAA_B = {
  /** (1) Turning points besides the start and the finish. */
  otherPointsMax: 8,
  /** (3) */
  totalMaxM: 125_000,
  /** (4) */
  legMinM: 5000,
  legMaxM: 30_000,
  /** (6) Photos and signs together, and how many of them may be signs. */
  objectsMax: 18,
  signsMax: 8,
  /** (7) Between two of them, as the crow flies. */
  apartMinM: 2000,
} as const

/**
 * Metres as the rules compare them: to 0.01 km (art. 2.8.2(a)). So 204 m is within 200 m and
 * 205 m is not, and a leg printed as 5.00 km is never said to be shorter than 5 km.
 */
export const asMeasured = (metres: number): number => Math.round(metres / 10) * 10
