import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * A value that disappears by itself `ms` after it was last shown.
 * Returns it (null = nothing to show) and the function that shows one; showing another
 * one, or the same one again, starts the time over.
 */
export function useShownFor<T>(ms: number): [T | null, (value: T) => void] {
  const [value, setValue] = useState<T | null>(null);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const show = useCallback((next: T) => {
    window.clearTimeout(timer.current);
    setValue(next);
    timer.current = window.setTimeout(() => setValue(null), ms);
  }, [ms]);
  return [value, show];
}
