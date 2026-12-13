// @vitest-environment happy-dom
// Registering a catalog item to the server library (Layout › Configure › "Register a catalog item to this template") saves the
// library through the server. When the server rejects that save, the panel must not report the registration as done.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { LayoutPanel } from '../src/panels/LayoutPanel.tsx';
import { useApp } from '../src/store/appStore.ts';
import { api } from '../src/app/api.ts';

const initial = useApp.getState();
beforeEach(() => { useApp.setState({ ...initial, bootStatus: 'ready', uiLocale: 'en', serverOnline: true, atHome: false, page: 'layout', toast: null }); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); useApp.setState(initial); });

const button = (scope: ParentNode, text: string) => [...scope.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)!;

it('does not report a registration to the library when the server rejects the library save', async () => {
  const put = vi.spyOn(api, 'putCatalogLibrary').mockRejectedValue(new Error('423 Locked: another user is editing this project'));
  const view = render(<LayoutPanel />);
  fireEvent.click(view.container.querySelector('[role=tab]:nth-child(2)')!); // Configure
  const section = view.container.querySelector('[data-register-platform]') as HTMLDetailsElement;
  expect(section, 'the register section is on the Configure tab').toBeTruthy();
  fireEvent.click(button(section, 'Server library'));
  const register = button(section, 'Register');
  expect(register.disabled, section.textContent ?? '').toBe(false);
  fireEvent.click(register);
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });

  expect(put).toHaveBeenCalledTimes(1);
  expect(useApp.getState().toast).toMatchObject({ kind: 'error' });
  expect(useApp.getState().toast?.text).toContain('nothing was saved');
  expect(useApp.getState().toast?.text).not.toMatch(/^Registered /);
});
