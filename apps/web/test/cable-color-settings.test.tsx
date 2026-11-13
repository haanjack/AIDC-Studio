// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { createReferenceProject, resolveCableColorCodes } from '../../../packages/core/src/index.ts';
import { SettingsDialog } from '../src/ui/SettingsDialog.tsx';
import { useSettings } from '../src/app/settings.ts';
import { useApp, storeHooks } from '../src/store/appStore.ts';
import { useCollab } from '../src/app/collab.ts';

beforeEach(() => {
  vi.useFakeTimers(); storeHooks.beforeEdit = undefined;
  const project = createReferenceProject({ pods: 1, racksPerRow: 1, calibrate: false }).project;
  useApp.setState({ project, hallId: project.halls[0].id, past: [], future: [], uiLocale: 'en', serverOnline: false, previewProject: null });
  useCollab.setState({ lock: null, mine: false });
  useSettings.setState({ open: true, tab: 'colors' });
});
afterEach(() => { cleanup(); vi.clearAllTimers(); vi.useRealTimers(); storeHooks.beforeEdit = undefined; useSettings.setState({ open: false }); });

it('applies one undoable project change, supports hall overrides and restores inheritance', () => {
  const { container } = render(<SettingsDialog />), query = (selector: string) => container.querySelector(selector)!;
  fireEvent.change(query('[data-cable-color-scope]'), { target: { value: '' } });
  fireEvent.change(query('[data-cable-hex="oob"]'), { target: { value: '#22AACC' } });
  fireEvent.change(query('[data-cable-meaning="oob"]'), { target: { value: 'Management uplink' } });
  expect(useApp.getState().past).toHaveLength(0);
  fireEvent.click(query('[data-cable-apply="oob"]'));
  expect(useApp.getState().project.cableColorCodes?.oob).toEqual({ color: '#22aacc', meaning: 'Management uplink' });
  expect(useApp.getState().past).toHaveLength(1);
  const hallId = useApp.getState().hallId;
  fireEvent.change(query('[data-cable-color-scope]'), { target: { value: hallId } });
  expect((query('[data-cable-hex="oob"]') as HTMLInputElement).value).toBe('#22aacc');
  fireEvent.change(query('[data-cable-hex="oob"]'), { target: { value: '#123456' } });
  fireEvent.click(query('[data-cable-apply="oob"]'));
  expect(resolveCableColorCodes(useApp.getState().project, hallId).oob.color).toBe('#123456');
  act(() => useApp.getState().undo());
  expect((query('[data-cable-hex="oob"]') as HTMLInputElement).value).toBe('#22aacc');
  act(() => useApp.getState().redo());
  fireEvent.click(query('[data-cable-reset="oob"]'));
  expect(useApp.getState().project.halls[0].cableColorCodes).toBeUndefined();
  expect(query('[data-cable-color-preview]').textContent).toContain('Management uplink');
});

it('rejects invalid hex input and disables editing during read-only collaboration', () => {
  const { container } = render(<SettingsDialog />), before = useApp.getState().project;
  const input = container.querySelector('[data-cable-hex="roce"]')!;
  fireEvent.change(input, { target: { value: 'bad' } });
  expect(input.getAttribute('aria-invalid')).toBe('true');
  expect((container.querySelector('[data-cable-apply="roce"]') as HTMLButtonElement).disabled).toBe(true);
  act(() => { useApp.setState({ serverOnline: true }); useCollab.setState({ mine: false, lock: { holder: 'other' } as never }); });
  expect((container.querySelector('[data-cable-code="roce"]') as HTMLFieldSetElement).disabled).toBe(true);
  expect(useApp.getState().project).toBe(before);
});
