import React, { createContext, useContext, useState, useCallback, useMemo } from 'react';
import {
  getLabelingMode,
  traitsOf,
  type Discipline,
} from '@airq/shared-discipline';
import { resolveDiscipline } from '../utils/parseDiscipline';

export interface LabelingOption {
  id: 'letters' | 'numbers';
  name: string;
  description: string;
}

export const LABELING_OPTIONS: LabelingOption[] = [
  {
    id: 'letters',
    name: 'Letters',
    description: 'A, B, C...'
  },
  {
    id: 'numbers',
    name: 'Numbers',
    description: '1, 2, 3...'
  }
];

const LETTERS_OPTION = LABELING_OPTIONS[0];
const NUMBERS_OPTION = LABELING_OPTIONS[1];

/**
 * Maps the URL-derived discipline to the photo-helper-specific
 * `LabelingOption` (which carries UI metadata like name/description).
 * The discipline → mode rule itself lives in `@airq/shared-discipline`
 * (`getLabelingMode`) so a future change there propagates to every app
 * that picks labels by discipline.
 */
export const resolveDefaultLabeling = (search: string): LabelingOption => {
  // Full chain (URL -> boot-resolved persisted value -> rally), not the raw
  // URL parser: a precision competition opened without ?discipline= must not
  // fall back to letters.
  const discipline: Discipline = resolveDiscipline(search);
  return getLabelingMode(discipline) === 'numbers' ? NUMBERS_OPTION : LETTERS_OPTION;
};

interface LabelingContextType {
  /**
   * Letters or numbers, as chosen by the user. Which label a photo gets, and
   * whether the choice applies at all, is up to `computeSheetLabels`.
   */
  currentLabeling: LabelingOption;
  setLabeling: (labeling: LabelingOption) => void;
  /**
   * True when the discipline mandates a fixed labeling scheme
   * (precision and ultralights → numbers). Consumers should hide the labeling
   * selector to prevent the user from picking an invalid option
   * for the active competition.
   */
  isLocked: boolean;
}

const LabelingContext = createContext<LabelingContextType | null>(null);

export const LabelingProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const search = typeof window !== 'undefined' ? window.location.search : '';
  const discipline = resolveDiscipline(search);
  const isLocked = traitsOf(discipline).labelsFixed;
  const [currentLabeling, setCurrentLabeling] = useState<LabelingOption>(() => resolveDefaultLabeling(search));

  const setLabeling = useCallback((labeling: LabelingOption) => {
    // Precision and ultralights lock labeling to numbers — silently ignore any
    // attempt to switch it (defense in depth: the selector is hidden in
    // the UI, but a stale render or test could still call this).
    if (isLocked && labeling.id !== getLabelingMode(discipline)) return;
    setCurrentLabeling(labeling);
  }, [isLocked, discipline]);

  const value = useMemo(
    () => ({ currentLabeling, setLabeling, isLocked }),
    [currentLabeling, setLabeling, isLocked],
  );

  return (
    <LabelingContext.Provider value={value}>
      {children}
    </LabelingContext.Provider>
  );
};

export const useLabeling = () => {
  const context = useContext(LabelingContext);
  if (!context) {
    throw new Error('useLabeling must be used within a LabelingProvider');
  }
  return context;
};
