import type { CanvasSetting } from '../../utils/canvasStatePatch';

/** The number in typed text, with a decimal comma or point and a sign; null when there is none. */
export function parseNumber(text: string): number | null {
  const number = parseFloat(text.replace(',', '.').replace(/[^\d.-]/g, ''));
  return Number.isNaN(number) ? null : number;
}

/** A typed percentage as the factor that is stored: `120%` is 1.2. */
export function parsePercent(text: string): number | null {
  const number = parseNumber(text);
  return number === null ? null : number / 100;
}

/** A stored factor as a percentage: 1.2 is `120%`. */
export const asPercent = (value: number): string => `${Math.round(value * 100)}%`;

/** A value around zero, so with its sign: `+12`, `0`, `-5`. */
export const asSigned = (value: number): string => (value > 0 ? `+${value}` : String(value));

/** How each value that can be given to all photos is written; the slider and the message about it agree. */
const FORMATS: Record<CanvasSetting, (value: number) => string> = {
  scale: asPercent,
  brightness: asSigned,
  contrast: asPercent,
  sharpness: String,
  'whiteBalance.temperature': asSigned,
  'whiteBalance.tint': asSigned,
};

/** Text key with the name of each of these values. */
const NAMES: Record<CanvasSetting, string> = {
  scale: 'controls.zoom',
  brightness: 'controls.brightness',
  contrast: 'controls.contrast',
  sharpness: 'controls.sharpness',
  'whiteBalance.temperature': 'controls.temperature',
  'whiteBalance.tint': 'controls.tint',
};

/** The value of a setting as the user reads it on its slider. */
export const formatSetting = (setting: CanvasSetting, value: number): string => FORMATS[setting](value);

/** Text key with the name of a setting. */
export const settingName = (setting: CanvasSetting): string => NAMES[setting];
