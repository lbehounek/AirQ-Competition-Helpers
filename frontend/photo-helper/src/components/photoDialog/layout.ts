/**
 * From this width the controls are in a column next to the photo, below it they are under
 * the photo. 700 px and not a usual breakpoint, because a phone held sideways (844 × 390)
 * has no height to put anything under the photo.
 */
export const SIDE_BY_SIDE = '@media (min-width: 700px)';

/** A window as low as a phone held sideways: every pixel of height goes to the photo. */
export const LOW_WINDOW = '@media (max-height: 520px)';
