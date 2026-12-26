// @vitest-environment happy-dom
// The shell under imperfect conditions: the document's language follows the interface, focus survives closing things,
// and an open that takes too long can be called off.
import { useRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { api } from '../src/app/api.ts';
import { applyDocumentLanguage } from '../src/i18n/index.ts';
import { useApp } from '../src/store/appStore.ts';
import { HallMenu } from '../src/ui/HallMenu.tsx';
import { useHelp, HelpButton, HelpDrawer } from '../src/ui/HelpDrawer.tsx';
import { HomeScreen } from '../src/ui/HomeScreen.tsx';
import { ProjectDialogs, useProjectDialog } from '../src/ui/ProjectMenu.tsx';
import { useModal } from '../src/ui/useModal.ts';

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
  vi.restoreAllMocks();
  localStorage.clear();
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

describe('start-up and the start screen', () => {
  it('the page help has no tab on the start screen, and a drawer opened on it shows the manual there', () => {
    useApp.setState({ atHome: false });
    useHelp.setState({ open: true, tab: 'page' });
    const { container, unmount } = render(<HelpDrawer page="overview" />);
    const tabsOf = (root: HTMLElement) => [...root.querySelectorAll('.help-head [role="tab"]')].map((tab) => tab.textContent);
    expect(tabsOf(container)).toEqual(['Tutorial', 'User manual', 'This page', 'Glossary (173)']);
    expect(container.querySelector('[data-help-drawer]')?.getAttribute('data-help-tab')).toBe('page');
    unmount();

    useApp.setState({ atHome: true });
    const home = render(<HelpDrawer page="overview" />);
    expect(tabsOf(home.container)).toEqual(['Tutorial', 'User manual', 'Glossary (173)']);
    expect(home.container.querySelector('[data-help-drawer]')?.getAttribute('data-help-tab')).toBe('manual');
    expect(home.container.querySelector('[role="tab"][aria-selected="true"]')?.textContent).toBe('User manual');
  });

  it('start-up waits for the first project list before the start screen comes up, but not past its bound', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    // start-up's own 15-second check is not this test's business
    vi.spyOn(window, 'setInterval').mockReturnValue(0 as unknown as ReturnType<typeof window.setInterval>);
    let release!: (list: unknown[]) => void;
    vi.spyOn(api, 'health').mockResolvedValue(true);
    vi.spyOn(api, 'features').mockResolvedValue([]);
    vi.spyOn(api, 'syncInferenceXBaseline').mockResolvedValue({ revision: 'r1', baseline: null } as never);
    vi.spyOn(api, 'listProjects').mockImplementation(() => new Promise((resolve) => { release = resolve; }) as never);
    vi.spyOn(api, 'getCatalogLibrary').mockRejectedValue(new Error('no server in this test'));
    const state = () => useApp.getState();
    const boot = state().init(null, false);
    await vi.advanceTimersByTimeAsync(3999);
    // the list is still on its way: a returning user must not see a first run that rearranges when it lands
    expect(state().bootStatus).toBe('loading');
    await vi.advanceTimersByTimeAsync(1);
    await boot;
    expect(state().bootStatus).toBe('ready');
    expect(state().projects).toEqual([]);
    release([{ id: 'p1', name: 'P1', updatedAt: '2026-12-01T00:00:00.000Z' }]);
    await vi.advanceTimersByTimeAsync(0);
    expect(state().projects).toHaveLength(1);
    vi.useRealTimers();
  });

  it('dismisses the hall menu when keyboard focus moves to another control', () => {
    const hallId = useApp.getState().project.halls[0].id;
    const { container, getByRole } = render(<><HallMenu hallId={hallId} /><button>Outside</button></>);
    const toggle = container.querySelector<HTMLButtonElement>('[data-hall-menu-toggle]')!;
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    fireEvent.focusIn(getByRole('button', { name: 'Outside' }));
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
  });

  it('removes HallMenu capture keydown listener on close and routes stacked modal Escape to the topmost dialog only', () => {
    const hallId = useApp.getState().project.halls[0].id;
    const { container, unmount } = render(<HallMenu hallId={hallId} />);
    const toggle = container.querySelector<HTMLButtonElement>('[data-hall-menu-toggle]')!;
    fireEvent.click(toggle);
    fireEvent.keyDown(document, { key: 'Escape' });
    // After closing HallMenu, ArrowDown elsewhere must NOT be cancelled by a leaked capture listener.
    const arrowEv = new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true });
    document.dispatchEvent(arrowEv);
    expect(arrowEv.defaultPrevented).toBe(false);
    unmount();

    const closeOuter = vi.fn();
    const closeInner = vi.fn();
    function Inner() {
      const ref = useRef<HTMLDivElement>(null);
      useModal(ref, closeInner);
      return <div ref={ref}><button>inner</button></div>;
    }
    function Outer() {
      const ref = useRef<HTMLDivElement>(null);
      useModal(ref, closeOuter);
      return <div ref={ref}><button>outer</button><Inner /></div>;
    }
    render(<Outer />);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(closeInner).toHaveBeenCalledTimes(1);
    expect(closeOuter).not.toHaveBeenCalled();
  });
});
