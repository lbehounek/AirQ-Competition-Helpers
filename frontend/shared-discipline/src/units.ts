/**
 * Units a discipline is measured in, and the only place that turns metres into them.
 *
 * Everything is computed in metres and seconds. A nautical mile or a kilometre appears when a
 * number is shown, printed or typed, always through this file: two disciplines with two units
 * in one app would otherwise meet on one printed sheet sooner or later.
 */
import type { Discipline } from './index';

export type LengthUnit = 'NM' | 'km';
export type SpeedUnit = 'kt' | 'km/h';

/** One unit of length in metres. Both are exact by definition. */
export const METRES_PER: Readonly<Record<LengthUnit, number>> = { NM: 1852, km: 1000 };

export interface Units {
  readonly length: LengthUnit;
  /** The unit of length per hour, so that a speed is always `length / h`. */
  readonly speed: SpeedUnit;
  /** What a speed may be: 30 to 250 kt, and the speeds of an ultralight in km/h. */
  readonly speedLimits: { readonly min: number; readonly max: number };
}

/** FAI rules measure in nautical miles, those of LAA ČR in kilometres (art. 2.8.2(a), 2.8.7). */
const UNITS: Readonly<Record<Discipline, Units>> = (() => {
  const nautical: Units = { length: 'NM', speed: 'kt', speedLimits: { min: 30, max: 250 } };
  return { precision: nautical, rally: nautical, ul: { length: 'km', speed: 'km/h', speedLimits: { min: 50, max: 300 } } };
})();

export const unitsOf = (discipline: Discipline): Units => UNITS[discipline];

/** Metres in the unit, not rounded. */
export const inUnit = (metres: number, unit: LengthUnit): number => metres / METRES_PER[unit];

/** A length in the unit as metres. */
export const toMetres = (value: number, unit: LengthUnit): number => value * METRES_PER[unit];

/** Metres in the unit as they are printed: rounded to two decimals (LAA art. 2.8.2(a) asks for 0.01 km). */
export const roundedIn = (metres: number, unit: LengthUnit): number => Math.round(inUnit(metres, unit) * 100) / 100;

/** "7,42 km" in the number format of the language, with a space where no line breaks. */
export const formatLength = (metres: number, unit: LengthUnit, locale: string): string =>
  `${roundedIn(metres, unit).toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}\u00A0${unit}`;

/** Time over a distance at a speed in `unit` per hour (kt for miles, km/h for kilometres), in whole seconds. */
export const secondsAt = (metres: number, speed: number, unit: LengthUnit): number =>
  Math.round((inUnit(metres, unit) / speed) * 3600);
