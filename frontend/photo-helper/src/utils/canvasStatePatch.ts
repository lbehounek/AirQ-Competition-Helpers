import type { Photo } from '../types/index';

export type CanvasState = Photo['canvasState'];

/**
 * The closed set of settings `applySettingPatch` knows how to write.
 * Narrowing this to a union turns typos at call sites into compile errors.
 */
export type CanvasSetting =
  | 'scale'
  | 'brightness'
  | 'contrast'
  | 'sharpness'
  | 'whiteBalance.temperature'
  | 'whiteBalance.tint';

const makeDefaultCanvasState = (): CanvasState => ({
  position: { x: 0, y: 0 },
  scale: 1,
  brightness: 0,
  contrast: 1,
  sharpness: 0,
  whiteBalance: { temperature: 0, tint: 0, auto: false },
  labelPosition: 'bottom-left',
});

/** Whether two values of one setting are the same. White balance and the circle are objects, made anew by every edit. */
export const sameSetting = (a: unknown, b: unknown): boolean => a === b || JSON.stringify(a) === JSON.stringify(b);

// Frozen at top level and nested so accidental in-place mutation throws
// (modules run in strict mode). Consumers still spread it to get a mutable copy.
export const DEFAULT_CANVAS_STATE: CanvasState = (() => {
  const s = makeDefaultCanvasState();
  Object.freeze(s.position);
  Object.freeze(s.whiteBalance);
  Object.freeze(s);
  return s;
})();

/**
 * Apply a single setting change to a canvasState, returning a new object with
 * independent nested objects (never aliasing DEFAULT_CANVAS_STATE or the input).
 * Non-finite values are ignored so NaN can never reach downstream canvas ops.
 */
export function applySettingPatch(
  canvasState: CanvasState | undefined | null,
  setting: CanvasSetting,
  value: number,
): CanvasState {
  const base = canvasState ?? undefined;
  const next: CanvasState = {
    ...makeDefaultCanvasState(),
    ...base,
    position: base?.position ? { ...base.position } : { x: 0, y: 0 },
    whiteBalance: base?.whiteBalance
      ? { ...base.whiteBalance }
      : { temperature: 0, tint: 0, auto: false },
  };

  if (!Number.isFinite(value)) {
    return next;
  }

  if (setting === 'scale') {
    next.scale = Math.max(1, value);
  } else if (setting === 'brightness') {
    next.brightness = value;
  } else if (setting === 'contrast') {
    next.contrast = value;
  } else if (setting === 'sharpness') {
    next.sharpness = value;
  } else if (setting === 'whiteBalance.temperature') {
    next.whiteBalance.temperature = value;
    next.whiteBalance.auto = false;
  } else if (setting === 'whiteBalance.tint') {
    next.whiteBalance.tint = value;
    next.whiteBalance.auto = false;
  }

  return next;
}

/**
 * Apply a setting to all photos in an array, optionally excluding one photo by ID.
 */
export function applySettingToAllPhotos<T extends { id: string; canvasState: CanvasState }>(
  photos: T[] | undefined | null,
  setting: CanvasSetting,
  value: number,
  excludePhotoId?: string,
): T[] {
  if (!photos) return [];
  return photos.map(p => (p.id === excludePhotoId ? p : withCanvasState(p, applySettingPatch(p.canvasState, setting, value))));
}

/**
 * `photo` with this canvas state; the very same photo when it has it already. Whoever
 * compares photos by identity (undo, the memo of the tiles) then sees that nothing changed.
 */
function withCanvasState<T extends { canvasState: CanvasState }>(photo: T, canvasState: CanvasState): T {
  const isSame = JSON.stringify(canvasState) === JSON.stringify(photo.canvasState);
  return isSame ? photo : { ...photo, canvasState };
}

export interface PhotoSetShape<P extends { id: string; canvasState: CanvasState }> {
  title: string;
  photos: P[];
}

export interface PhotoSessionShape<P extends { id: string; canvasState: CanvasState }> {
  version: number;
  updatedAt: string;
  sets: { set1: PhotoSetShape<P>; set2: PhotoSetShape<P> };
}

/**
 * Session-level transformer used by every hook's `applySettingToAll` wiring.
 * Returns a new session with both sets patched, or the same one when no photo has
 * changed (`withSheetPhotos`). Shared helper + signature means a regression to a
 * silent no-op is immediately visible at the hook's single call site.
 */
export function applySettingToAllInSession<
  P extends { id: string; canvasState: CanvasState },
  S extends PhotoSessionShape<P>,
>(
  session: S,
  setting: CanvasSetting,
  value: number,
  excludePhotoId?: string,
): S {
  return withSheetPhotos(
    session,
    applySettingToAllPhotos(session.sets.set1.photos, setting, value, excludePhotoId),
    applySettingToAllPhotos(session.sets.set2.photos, setting, value, excludePhotoId),
  );
}

/**
 * Label position is a string union (`'top-left' | 'top-right' | 'bottom-left'
 * | 'bottom-right'`) rather than a number, so it sits outside `CanvasSetting`
 * and gets its own narrow helper. Used by the modal "Sync to all" button so
 * one click pins the same corner for every photo across both sets.
 */
export type LabelPosition = CanvasState['labelPosition'];

export function applyLabelPositionToAllPhotos<
  T extends { id: string; canvasState: CanvasState },
>(
  photos: T[] | undefined | null,
  position: LabelPosition,
  excludePhotoId?: string,
): T[] {
  if (!photos) return [];
  return photos.map(p => (p.id === excludePhotoId ? p : withCanvasState(p, { ...p.canvasState, labelPosition: position })));
}

/**
 * `session` with these photos on its two sheets, `version` bumped and `updatedAt`
 * refreshed. The same session when every photo is the same: a fan-out that changes nothing
 * is no step for undo. "Undo" after it seemed not to work (2026-12-31).
 */
function withSheetPhotos<
  P extends { id: string; canvasState: CanvasState },
  S extends PhotoSessionShape<P>,
>(session: S, set1: P[], set2: P[]): S {
  const isSame = (['set1', 'set2'] as const).every(key =>
    (key === 'set1' ? set1 : set2).every((photo, i) => photo === session.sets[key].photos[i]));
  if (isSame) return session;
  return {
    ...session,
    version: session.version + 1,
    updatedAt: new Date().toISOString(),
    sets: { ...session.sets, set1: { ...session.sets.set1, photos: set1 }, set2: { ...session.sets.set2, photos: set2 } },
  };
}

export function applyLabelPositionToAllInSession<
  P extends { id: string; canvasState: CanvasState },
  S extends PhotoSessionShape<P>,
>(
  session: S,
  position: LabelPosition,
  excludePhotoId?: string,
): S {
  return withSheetPhotos(
    session,
    applyLabelPositionToAllPhotos(session.sets.set1.photos, position, excludePhotoId),
    applyLabelPositionToAllPhotos(session.sets.set2.photos, position, excludePhotoId),
  );
}
