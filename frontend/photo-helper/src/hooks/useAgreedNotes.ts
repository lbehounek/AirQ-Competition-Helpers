import { useState } from 'react';
import type { ApiPhotoSession } from '../types/api';
import { stillAgreed, type keysOfCheck } from '../utils/checkBeforePdf';

/**
 * What the user has already agreed to print as it is (photos left in Candidates, free
 * cells, an unfinished title), so that it is not asked before every PDF.
 *
 * An answer holds only while the thing is there. Without that, an undo that brought a
 * solved problem back printed it without a word (2026-12-31).
 * `keys` is null while there is nothing to check yet. Returns the agreed keys and `agree`,
 * which adds some and returns the new set, for the export that follows right away.
 */
export function useAgreedNotes(
  session: Pick<ApiPhotoSession, 'id' | 'mode'> | null | undefined,
  keys: ReturnType<typeof keysOfCheck> | null | undefined,
) {
  const [stored, setAgreed] = useState<ReadonlySet<string>>(new Set());
  const agreed = session && keys ? stillAgreed(stored, keys.notes, session) : stored;
  // During the render, not in an effect: a problem that is solved and back again within one
  // batch of changes must not find the old answer.
  if (agreed !== stored) setAgreed(agreed);
  const agree = (notes: readonly string[]): ReadonlySet<string> => {
    const next = new Set([...agreed, ...notes]);
    setAgreed(next);
    return next;
  };
  return { agreed, agree };
}
