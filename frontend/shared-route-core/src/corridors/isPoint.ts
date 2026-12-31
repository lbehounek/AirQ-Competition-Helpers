/**
 * Whether a stored value is a place on Earth: longitude and latitude, more numbers are allowed.
 *
 * An opened file or a damaged storage can hold anything in a line; `null` or a missing number
 * turns into 0 or NaN further on, a place in the Gulf of Guinea or none at all. A huge number
 * makes the search for the legs endless, as NaN does.
 */
export const isPoint = (value: unknown): value is [number, number, ...number[]] =>
  Array.isArray(value) && Number.isFinite(value[0]) && Number.isFinite(value[1])
  && Math.abs(value[0]) <= 180 && Math.abs(value[1]) <= 90
