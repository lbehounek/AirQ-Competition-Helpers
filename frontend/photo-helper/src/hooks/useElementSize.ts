import { useLayoutEffect, useState } from 'react';

export interface ElementSize { width: number; height: number }

/**
 * The inner CSS size of an element, kept up to date; null while there is no element or
 * nothing to measure (jsdom without `ResizeObserver` reports zeros, which mean the same).
 *
 * Takes the ELEMENT from a callback ref, not a ref object, for the reason in
 * `useElementWidth`. Unlike that hook it measures in a layout effect and does not wait
 * after a resize: it places ONE photo in the dialog, and a photo that is too large for a
 * moment would push the buttons next to it off the window.
 */
export function useElementSize(el: HTMLElement | null): ElementSize | null {
  const [size, setSize] = useState<ElementSize | null>(null);

  useLayoutEffect(() => {
    if (!el) return;
    const measure = () => {
      const next = { width: el.clientWidth, height: el.clientHeight };
      if (next.width <= 0 || next.height <= 0) return;
      // The same object for the same size, so that a report without a change draws nothing.
      setSize(prev => (prev && prev.width === next.width && prev.height === next.height ? prev : next));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [el]);

  return size;
}
