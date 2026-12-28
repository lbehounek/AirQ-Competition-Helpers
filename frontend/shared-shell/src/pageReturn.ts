/**
 * Calls `onReturn` when the user comes back to a page that stayed open, and
 * returns a function that stops it. For things another page may have changed
 * meanwhile, such as the name of the competition (2026-12-28).
 *
 * One return can fire several of these events, so `onReturn` must be harmless
 * when repeated.
 */
export function watchPageReturn(onReturn: () => void): () => void {
  // The tab was hidden behind another one.
  const onVisibility = () => { if (document.visibilityState === 'visible') onReturn(); };
  // The browser's Back button restored the page exactly as it was left.
  const onPageShow = (event: PageTransitionEvent) => { if (event.persisted) onReturn(); };
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('pageshow', onPageShow);
  // Two windows side by side: neither is ever hidden.
  window.addEventListener('focus', onReturn);
  return () => {
    document.removeEventListener('visibilitychange', onVisibility);
    window.removeEventListener('pageshow', onPageShow);
    window.removeEventListener('focus', onReturn);
  };
}
