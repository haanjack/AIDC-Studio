// @vitest-environment happy-dom
// The shell under imperfect conditions: the document's language follows the interface, focus survives closing things,
// and an open that takes too long can be called off.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { applyDocumentLanguage } from '../src/i18n/index.ts';
import { useApp } from '../src/store/appStore.ts';
import { useHelp, HelpButton, HelpDrawer } from '../src/ui/HelpDrawer.tsx';
import { HomeScreen } from '../src/ui/HomeScreen.tsx';
import { ProjectDialogs, useProjectDialog } from '../src/ui/ProjectMenu.tsx';

const initialState = useApp.getState();
const nextFrame = () => new Promise<void>((resolve) => setTimeout(resolve, 40));

beforeEach(() => {
  useApp.setState({ ...initialState, project: { ...initialState.project, id: 'existing-project', name: 'Existing project' }, projects: [], uiLocale: 'en', serverOnline: true, atHome: true, dataDirSettings: null });
  useProjectDialog.setState({ dialog: null });
  useHelp.setState({ open: false, tab: 'page', termId: null });
});
afterEach(() => {
  cleanup();
  useApp.setState(initialState);
  useProjectDialog.setState({ dialog: null });
  useHelp.setState({ open: false, tab: 'page', termId: null });
});

describe('shell hardening', () => {
  it('the document says which language the interface is in', () => {
    document.documentElement.lang = 'ko';
    applyDocumentLanguage('en');
    expect(document.documentElement.lang).toBe('en');
  });

  it('a dialog closed by a pointer on its backdrop gives the focus back to what opened it', async () => {
    const { container } = render(<><HomeScreen /><ProjectDialogs /></>);
    const card = container.querySelector<HTMLButtonElement>('[data-home-card="empty"]')!;
    card.focus();
    fireEvent.click(card);
    const dialog = container.querySelector('[data-project-dialog="new"]')!;
    expect(container.querySelector('.modal-backdrop')).not.toBeNull();
    fireEvent.mouseDown(container.querySelector('.modal-backdrop')!);
    expect(container.querySelector('[data-project-dialog="new"]')).toBeNull();
    expect(container.contains(dialog)).toBe(false);
    await nextFrame();
    expect(document.activeElement).toBe(card);
  });

  it('the help drawer takes the focus when it opens and hands it back when it is closed by its button', async () => {
    const { container } = render(<><HelpButton /><HelpDrawer page="overview" /></>);
    const button = container.querySelector<HTMLButtonElement>('[data-help-button]')!;
    fireEvent.click(button);
    const drawer = container.querySelector<HTMLElement>('[data-help-drawer]')!;
    expect(drawer.contains(document.activeElement)).toBe(true);
    expect(document.activeElement?.getAttribute('role')).toBe('tab');
    fireEvent.click(drawer.querySelector<HTMLButtonElement>('button[aria-label]')!);
    expect(container.querySelector('[data-help-drawer]')).toBeNull();
    await nextFrame();
    expect(document.activeElement).toBe(button);
  });

  it('closing the help drawer leaves the focus where the user put it meanwhile', async () => {
    const { container } = render(<><HelpButton /><HelpDrawer page="overview" /></>);
    fireEvent.click(container.querySelector('[data-help-button]')!);
    useHelp.getState().close();
    const elsewhere = document.createElement('button');
    document.body.appendChild(elsewhere);
    elsewhere.focus();
    await nextFrame();
    expect(document.activeElement).toBe(elsewhere);
    elsewhere.remove();
  });
});
