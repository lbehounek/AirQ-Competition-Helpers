// The texts shown in place of a picture were in English in the Czech app (found on real
// Windows, 2026-12-30: "Failed to load image" on both sheets).
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

const picture = { image: null as unknown, isLoading: false, error: null as unknown };
vi.mock('../utils/imageCache', async (original) => ({ ...await original<object>(), useCachedImage: () => picture }));

import { PhotoEditorApi } from '../components/PhotoEditorApi';
import { AspectRatioProvider } from '../contexts/AspectRatioContext';
import { I18nProvider } from '../contexts/I18nContext';
import type { ApiPhoto } from '../types/api';
import cs from '../locales/cs.json';
import en from '../locales/en.json';
import { makeCanvasState } from './support/testHelpers';

const photo: ApiPhoto = { id: 'a', sessionId: 's', url: 'blob:a', filename: 'a.jpg', label: 'A', canvasState: makeCanvasState() };
const show = (locale: string) => {
  localStorage.setItem('app-locale', locale);
  render(<I18nProvider><AspectRatioProvider><PhotoEditorApi photo={photo} label="A" onUpdate={() => {}} size="grid" /></AspectRatioProvider></I18nProvider>);
};
afterEach(() => { cleanup(); localStorage.clear(); picture.error = null; });

describe('texts in place of a picture', () => {
  it.each([['cs', cs], ['en', en]] as const)('are in the language of the app (%s)', (locale, texts) => {
    show(locale);
    expect(screen.getByText(texts.photoStatus.loading)).toBeInTheDocument();
    cleanup();
    picture.error = new Error('broken');
    show(locale);
    expect(screen.getByText(texts.photoStatus.failed)).toBeInTheDocument();
  });
});
