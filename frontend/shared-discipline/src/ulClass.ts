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
