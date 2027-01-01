/**
 * `onClose` of a message at the bottom of the screen that a click elsewhere leaves alone. The
 * library closes a message with any click on the page, so a failed PDF or a refused photo was
 * gone before anybody read it (2027-01-01). The cross, Escape and the time still close it.
 */
export const unlessClickedAway = (close: () => void) => (_event: unknown, reason: string): void => {
  if (reason !== 'clickaway') close();
};
