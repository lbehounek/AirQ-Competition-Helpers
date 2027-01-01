/**
 * Where the keyboard goes on when the thing that had the focus disappears: the button of a
 * tool, or a photo that was deleted or sent to the sheets not on screen. Without it the
 * focus was lost and Tab began again at the top of the page (2027-01-01).
 */

/** How long to wait for the change to be on screen, in frames; about half a second. */
const FRAMES = 30;
const PHOTOS = ['data-photo-tile', 'data-tray-photo'] as const;

/** Focus the first of these that takes it; a hidden or disabled one does not. */
export function focusFirst(elements: Iterable<HTMLElement | null>): void {
  for (const element of elements) {
    element?.focus({ preventScroll: true });
    if (element && document.activeElement === element) return;
  }
}

/** The photo with this id, on a sheet or among the unplaced ones. */
const findTile = (id: string) =>
  document.querySelector<HTMLElement>(PHOTOS.map(name => `[${name}="${CSS.escape(id)}"]`).join());

/**
 * Call it BEFORE photo `photoId` is moved or deleted, or before the tools for the selection
 * close. Once the focused element is gone, the focus goes to: the photo itself, if `itself`
 * is set; the photos that were next to it, the following ones first; the first button of
 * the unplaced photos. Does nothing while something else has the focus, or when nothing
 * had it before, as with a finger.
 */
export function keepFocusNear(photoId: string | undefined, { itself = false } = {}): void {
  if (!document.activeElement || document.activeElement === document.body) return;
  const tile = photoId === undefined ? null : findTile(photoId);
  const attribute = PHOTOS.find(name => tile?.hasAttribute(name));
  const group = attribute ? [...document.querySelectorAll<HTMLElement>(`[${attribute}]`)] : [];
  const index = tile ? group.indexOf(tile) : 0;
  const around = [...group.slice(index + 1), ...group.slice(0, index).reverse()].map(el => el.getAttribute(attribute!)!);
  const wanted = [...(itself && photoId !== undefined ? [photoId] : []), ...around];

  const look = (framesLeft: number) => requestAnimationFrame(() => {
    if (document.activeElement && document.activeElement !== document.body) {
      if (framesLeft > 0) look(framesLeft - 1);
      return;
    }
    // By their ids: a photo that has moved is another element now.
    focusFirst([...wanted.map(findTile), ...document.querySelectorAll<HTMLElement>('[data-tour="tray"] button')]);
  });
  look(FRAMES);
}
