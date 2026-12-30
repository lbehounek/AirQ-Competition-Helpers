/** One competition in two tabs: what each of them shows (STO-09, 2026-12-29). */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { TabGate, shellText, type TabGateSource } from '../src/index';
import type { ShellTextKey } from '../src/texts';

let host: HTMLElement;
let root: Root;
beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
beforeEach(() => {
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

type State = ReturnType<TabGateSource['getState']>;

/** Render the gate over a tab whose state the test sets. */
async function show(first: State) {
  let state = first;
  let notify = () => {};
  const calls = { takeOver: vi.fn(async () => {}), takeOverByForce: vi.fn(async () => {}), reopenHere: vi.fn(), onGoHome: vi.fn() };
  const { onGoHome, ...actions } = calls;
  const tab: TabGateSource = {
    getState: () => state,
    subscribe: (onChange) => { notify = onChange; return () => {}; },
    ...actions,
  };
  await act(async () => root.render(<TabGate tab={tab} locale="cz" onGoHome={onGoHome}><p>APP</p></TabGate>));
  return { calls, become: (next: State) => act(async () => { state = next; notify(); }) };
}
const text = () => document.body.textContent ?? '';
const cz = (key: ShellTextKey) => shellText('cz', key);
const button = (label: string) =>
  [...document.querySelectorAll('button')].find((b) => b.textContent === label);

describe('TabGate', () => {
  it('shows the app only in the tab that has the competition', async () => {
    const { become } = await show({ phase: 'opening' });
    expect(text()).not.toContain('APP');
    await become({ phase: 'open' });
    expect(text()).toBe('APP');
    await become({ phase: 'handing-over' });
    expect(text()).toContain('APP'); // still mounted, it is saving
    expect(text()).toContain(cz('tabHandingOver'));
    // 2026-12-30: nobody takes it over then, and the user can still get it back.
    await become({ phase: 'handing-over', deleting: true });
    expect(text()).toContain('APP');
    expect(text()).toContain(cz('tabDeletionWaits'));
    expect(text()).not.toContain(cz('tabHandingOver'));
    await become({ phase: 'moved', reason: 'take-over', saved: true });
    expect(text()).not.toContain('APP');
    expect(text()).toContain(cz('tabMovedBody'));
  });

  it('offers to continue here, and says what it waits for', async () => {
    const { calls, become } = await show({ phase: 'elsewhere', asking: null, refused: false });
    await act(async () => button(cz('tabContinueHere'))!.click());
    expect(calls.takeOver).toHaveBeenCalledOnce();
    await become({ phase: 'elsewhere', asking: 'saving', refused: false });
    expect(text()).toContain(cz('tabSaving'));
    expect(button(cz('tabContinueHere'))!.disabled).toBe(true);
    expect(button(cz('tabForce'))).toBeUndefined();
    await become({ phase: 'elsewhere', asking: null, refused: true });
    expect(text()).toContain(cz('tabRefused'));
    expect(button(cz('tabContinueHere'))!.disabled).toBe(false);
  });

  it.each([['silent', 'tabSilent'], ['slow', 'tabSlow']] as const)(
    'goes on without a %s tab only after a warning', async (asking, warning) => {
      const { calls } = await show({ phase: 'elsewhere', asking, refused: false });
      expect(text()).toContain(cz(warning));
      await act(async () => button(cz('tabForce'))!.click());
      expect(calls.takeOverByForce).toHaveBeenCalledOnce();
    });

  // After a deletion the user was asked to save the competition again, which was gone.
  it.each([
    ['take-over', true, 'tabFileLost', 'tabFileLostDeleted'],
    ['take-over', false, 'tabFileLost', 'tabFileLostDeleted'],
    ['delete', false, 'tabFileLostDeleted', 'tabFileLost'],
  ] as const)(
    'names a file that was not finished, and asks to save it again only if that is possible (%s, saved: %s, 2026-12-30)',
    async (reason, saved, right, wrong) => {
      const { become } = await show({ phase: 'moved', reason, saved, fileLost: true });
      expect(text()).toContain(cz(right));
      expect(text()).not.toContain(cz(wrong));
      expect(/uložte ho prosím znovu/.test(text())).toBe(reason === 'take-over');
      await become({ phase: 'moved', reason, saved });
      expect(text()).not.toContain(cz(right));
    });

  it('does not claim that everything is saved after the use of force', async () => {
    const { calls } = await show({ phase: 'moved', reason: 'take-over', saved: false });
    expect(text()).toContain(cz('tabMovedUnsaved'));
    expect(text()).not.toContain(cz('tabMovedBody'));
    await act(async () => button(cz('tabReopen'))!.click());
    expect(calls.reopenHere).toHaveBeenCalledOnce();
  });

  it('after a deletion only leads to the start page', async () => {
    const { calls } = await show({ phase: 'moved', reason: 'delete', saved: true });
    expect(document.querySelectorAll('button')).toHaveLength(1);
    await act(async () => button(cz('tabHome'))!.click());
    expect(calls.onGoHome).toHaveBeenCalledOnce();
  });

  it('has an icon on every button', async () => {
    const { become } = await show({ phase: 'elsewhere', asking: null, refused: false });
    const states: State[] = [
      { phase: 'elsewhere', asking: 'silent', refused: false },
      { phase: 'moved', reason: 'take-over', saved: true },
      { phase: 'moved', reason: 'delete', saved: true },
    ];
    for (const state of states) {
      await become(state);
      for (const b of document.querySelectorAll('button')) expect(b.querySelector('svg')).not.toBeNull();
    }
  });
});
