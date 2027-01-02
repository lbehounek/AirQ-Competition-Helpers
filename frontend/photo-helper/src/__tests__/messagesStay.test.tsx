// 2027-01-01: a click anywhere on the page closed a message, so a failed PDF or refused photos
// were often gone before anybody read why.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Snackbar } from '@mui/material';
import { unlessClickedAway } from '../utils/closeMessage';

// The sources as text: every message has to close this way, also one added later.
const sources = import.meta.glob<string>('../**/*.tsx', { query: '?raw', import: 'default', eager: true });

describe('a message at the bottom', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { cleanup(); vi.useRealTimers(); });

  it('stays after a click elsewhere, and closes with Escape and with time', () => {
    const close = vi.fn();
    render(<><button>elsewhere</button><Snackbar open message="failed" autoHideDuration={8000} onClose={unlessClickedAway(close)} /></>);
    act(() => { vi.advanceTimersByTime(1000); });
    fireEvent.click(screen.getByText('elsewhere'));
    expect(close).not.toHaveBeenCalled();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(close).toHaveBeenCalledTimes(1);
    act(() => { vi.advanceTimersByTime(8000); });
    expect(close).toHaveBeenCalledTimes(2);
  });

  it('closes this way everywhere in the editor', () => {
    const tags = Object.entries(sources).filter(([file]) => !file.includes('__tests__'))
      .flatMap(([file, text]) => [...text.matchAll(/<Snackbar\b(?:=>|[^>])*>/g)].map(([tag]) => ({ file, tag })));
    expect(tags.length).toBeGreaterThanOrEqual(6);
    for (const { file, tag } of tags) if (tag.includes('onClose=')) expect(tag, file).toContain('unlessClickedAway(');
  });
});
