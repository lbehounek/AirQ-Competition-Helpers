/**
 * Whether a stored value is a point that can be measured: two finite numbers, more are allowed.
 *
 * An opened file or a damaged storage can hold anything in a line; `null` or a missing number
 * turns into 0 or NaN further on, a place in the Gulf of Guinea or none at all.
 */
export const isPoint = (value: unknown): value is [number, number, ...number[]] =>
  Array.isArray(value) && Number.isFinite(value[0]) && Number.isFinite(value[1])
