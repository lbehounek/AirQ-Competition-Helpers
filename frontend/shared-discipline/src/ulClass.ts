/**
 * Classes of ultralight competitions (LAA art. 1.2.2): A is the sport class, B the recreational
 * one. Class C (veterans) is evaluated by the parameters of B, so it is not a third value.
 *
 * One competition has one class (owner, 2027-01-02): A and B usually fly a course each, or a
 * common one with different photos, and each is founded as a competition of its own. The class
 * decides only which checks apply. No corridor, distance or print depends on it.
 */
export const UL_CLASSES = ['A', 'B'] as const;
export type UlClass = (typeof UL_CLASSES)[number];

/**
 * The class of a competition that says none, and the one preselected for a new one: B has the
 * strict limits, so a wrong guess only warns too much.
 */
export const DEFAULT_UL_CLASS: UlClass = 'B';

export const isUlClass = (value: unknown): value is UlClass =>
  typeof value === 'string' && (UL_CLASSES as readonly string[]).includes(value);

/**
 * How a class is written on screen, in every language: class C has the parameters of B, so the
 * second one reads "B, C". With the discipline before it: "UL · B, C".
 */
export const UL_CLASS_NAME: Readonly<Record<UlClass, string>> = { A: 'A', B: 'B, C' };

/**
 * "UL · B, C": the name of a discipline with the class of its competition. Two competitions
 * of ultralights of one day differ in nothing else, so wherever the discipline is named the
 * class stands beside it. The names of other disciplines come back as they are.
 */
export const withUlClass = (name: string, discipline: unknown, ulClass: unknown): string =>
  (discipline === 'ul' ? `${name} · ${UL_CLASS_NAME[isUlClass(ulClass) ? ulClass : DEFAULT_UL_CLASS]}` : name);
