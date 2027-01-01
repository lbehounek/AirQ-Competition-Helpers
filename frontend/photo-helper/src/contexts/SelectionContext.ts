import { createContext, useContext } from 'react';
import type { PhotoSelection } from '../hooks/usePhotoSelection';

/** Without a provider nothing can be selected and a click opens the photo. */
const NO_SELECTION: PhotoSelection = {
  ids: new Set(),
  isPicking: false,
  click: () => false,
  toggle: () => {},
  extend: () => {},
  draggedWith: id => [id],
  goToTools: () => {},
};

/**
 * The selection for every photo on the page. A context, because the photos lie several
 * components deep, in the sheets as well as among the unplaced ones, and nothing between
 * them needs it.
 */
export const SelectionContext = createContext<PhotoSelection>(NO_SELECTION);

export const useSelection = (): PhotoSelection => useContext(SelectionContext);
