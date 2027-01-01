/** How the tests of the whole editor use the PDF button and the question before it. */
import { expect } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import cs from '../../locales/cs.json';
import en from '../../locales/en.json';
import type { PdfContents } from '../../utils/pdfContents';

/** The PDF button. Its text says what it prints, so it is not looked up by it. */
export const pdfButton = () => document.querySelector<HTMLButtonElement>('button[data-tour="export"]')!;
/**
 * Ask for a PDF: with one kind of photos the button makes it, with both it opens a menu.
 * Without `contents` the sheets on screen are chosen.
 */
export function clickPdf(contents?: PdfContents): void {
  fireEvent.click(pdfButton());
  if (!screen.queryByTestId('pdf-choice-all')) return;
  const shown = document.querySelector('[data-tour="mode"] [aria-pressed="true"]')?.textContent ?? '';
  const onScreen = [cs, en].some(l => shown === l.mode.track.name) ? 'track' : 'turningpoint';
  fireEvent.click(screen.getByTestId(`pdf-choice-${contents ?? onScreen}`));
}
/** What the question offers instead of a PDF: to add what is missing, or to correct it. */
export const TO_FIX = new RegExp(`^(${cs.pdfCheck.fix}|${cs.pdfCheck.correct})$`);

/** The question before the PDF, once it says each of these texts. */
export async function pdfQuestion(...texts: string[]): Promise<HTMLElement> {
  const dialog = await screen.findByRole('dialog', { name: cs.pdfCheck.title });
  await waitFor(() => { for (const text of texts) expect(dialog).toHaveTextContent(text); });
  return dialog;
}
/** Answer the question that is open: make the PDF as it is. */
export const exportAnyway = async () =>
  fireEvent.click(within(await pdfQuestion()).getByRole('button', { name: cs.pdfCheck.exportAnyway }));
/** Answer it by going back to the sheets. */
export async function goBackToFix() {
  fireEvent.click(within(await pdfQuestion()).getByRole('button', { name: TO_FIX }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
}
