// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import webPkg from '../package.json';
import { SettingsDialog } from '../src/ui/SettingsDialog.tsx';
import { useSettings } from '../src/app/settings.ts';
import { SHORTCUT_STORAGE_KEY, shortcutKeys, useShortcuts } from '../src/app/shortcuts.ts';
import { useApp } from '../src/store/appStore.ts';
import { useCollab } from '../src/app/collab.ts';
import { GRAPHICS_PRESETS, GRAPHICS_STORAGE_KEY, graphicsDpr, parseGraphics, useGraphics } from '../src/app/graphics.ts';
import { viewerStatus } from '../src/viewer/status.ts';

beforeEach(() => {
  localStorage.clear();
  useShortcuts.setState({ overrides: {} });
  useApp.setState({ uiLocale: 'en', serverOnline: false, theme: 'dark', projectLock: null });
  useCollab.setState({ lock: null, mine: false });
  useSettings.setState({ open: true, tab: 'keyboard' });
  useGraphics.setState({ options: { ...GRAPHICS_PRESETS.balanced } });
  viewerStatus.active = false;
});

describe('3D graphics preferences', () => {
  it('reports the actual running view and reduced effects instead of silently claiming full quality', () => {
    Object.assign(viewerStatus, { active: true, fps: 42, dpr: 1.5, fxLevel: 1, renderer: 'Test GPU' });
    useSettings.setState({ tab: 'graphics' });
    const { container } = render(<SettingsDialog />);
    expect(container.querySelector('[data-graphics-runtime]')!.textContent).toContain('42 FPS');
    expect(container.querySelector('[data-graphics-runtime]')!.textContent).toContain('150%');
    expect(container.querySelector('[data-graphics-fallback]')!.textContent).toContain('compatibility');
    viewerStatus.active = false; viewerStatus.fxLevel = 0;
  });
  it('persists a fixed high-quality choice without modifying the design or undo history', () => {
    useSettings.setState({ tab: 'graphics' });
    const { project, past } = useApp.getState();
    const { container } = render(<SettingsDialog />);
    fireEvent.change(container.querySelector('[data-graphics-preset]')!, { target: { value: 'presentation' } });
    expect(useGraphics.getState().options).toEqual(GRAPHICS_PRESETS.presentation);
    expect(useGraphics.getState().options.adaptive).toBe(false);
    fireEvent.change(container.querySelector('[data-graphics-option="resolution"]')!, { target: { value: '2' } });
    expect(parseGraphics(localStorage.getItem(GRAPHICS_STORAGE_KEY)).resolution).toBe(2);
    expect(useApp.getState().project).toBe(project); expect(useApp.getState().past).toBe(past);
  });

  it('rejects invalid saved settings and caps supersampling at the requested device limit', () => {
    expect(parseGraphics('{broken')).toEqual(GRAPHICS_PRESETS.balanced);
    expect(parseGraphics('{"preset":"__proto__"}')).toEqual(GRAPHICS_PRESETS.balanced);
    expect(parseGraphics('{"preset":"presentation","resolution":999,"shadows":8192}')).toEqual(GRAPHICS_PRESETS.presentation);
    expect(graphicsDpr(GRAPHICS_PRESETS.presentation, 1)).toBe(1.5);
    expect(graphicsDpr(GRAPHICS_PRESETS.presentation, 3)).toBe(3);
  });

  it('applies and saves the OpenUSD rack limit from the preset or the manually selected count', () => {
    useSettings.setState({ tab: 'graphics' });
    const { container } = render(<SettingsDialog />);
    const preset = container.querySelector('[data-graphics-preset]')!;
    const limit = container.querySelector<HTMLSelectElement>('[data-graphics-option="openUsdRackLimit"]')!;
    expect(limit.value).toBe('4');
    fireEvent.change(preset, { target: { value: 'presentation' } });
    expect(limit.value).toBe('8');
    fireEvent.change(limit, { target: { value: '3' } });
    expect(parseGraphics(localStorage.getItem(GRAPHICS_STORAGE_KEY)).openUsdRackLimit).toBe(3);
    fireEvent.change(limit, { target: { value: '0' } });
    expect(parseGraphics(localStorage.getItem(GRAPHICS_STORAGE_KEY)).openUsdRackLimit).toBe(0);
    fireEvent.change(preset, { target: { value: 'performance' } });
    expect(limit.value).toBe('1');
    expect(parseGraphics('{"preset":"performance"}').openUsdRackLimit).toBe(1);
    expect(parseGraphics('{"preset":"balanced","openUsdRackLimit":99}').openUsdRackLimit).toBe(4);
  });

  it('opens settings inside the native analysis dialog top layer', () => {
    const host = document.createElement('dialog');
    host.setAttribute('data-analysis-window', ''); host.setAttribute('open', '');
    const workspace = document.createElement('div');
    workspace.setAttribute('data-analysis-workspace', ''); host.append(workspace); document.body.append(host);
    useSettings.setState({ tab: 'graphics' });
    const view = render(<SettingsDialog />);
    expect(host.querySelector('[data-analysis-workspace] [data-graphics-settings]')).not.toBeNull();
    view.unmount(); host.remove();
  });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); useSettings.setState({ open: false }); useShortcuts.setState({ overrides: {} }); });

describe('settings keyboard editor', () => {
  it('captures physical keys, retires old alternatives and persists the actual command map', () => {
    const { container } = render(<SettingsDialog />);
    const button = container.querySelector('[data-shortcut-record="redo"]')!;
    fireEvent.click(button);
    fireEvent.keyDown(button, { code: 'KeyU', key: 'ㅕ', ctrlKey: true });
    expect(shortcutKeys('redo')).toEqual(['Mod+KeyU']);
    expect(button.textContent).toBe('Ctrl+U');
    expect(JSON.parse(localStorage.getItem(SHORTCUT_STORAGE_KEY)!)).toEqual({ redo: ['Mod+KeyU'] });
    expect(container.querySelector('[data-settings-feedback]')!.textContent).toContain('Ctrl+U');
  });

  it('rejects occupied keys without changing the binding, and Escape cancels before closing', () => {
    const { container } = render(<SettingsDialog />);
    const button = container.querySelector('[data-shortcut-record="redo"]')!;
    fireEvent.click(button);
    fireEvent.keyDown(button, { code: 'KeyS', key: 's', ctrlKey: true });
    expect(shortcutKeys('redo')).toEqual(['Mod+Shift+KeyZ', 'Mod+KeyY']);
    expect(container.querySelector('[data-settings-feedback]')!.textContent).toContain('Save project');
    fireEvent.keyDown(button, { code: 'Escape', key: 'Escape' });
    expect(useSettings.getState().open).toBe(true);
    expect(button.getAttribute('aria-pressed')).toBe('false');
    fireEvent.keyDown(button, { code: 'Escape', key: 'Escape' });
    expect(useSettings.getState().open).toBe(false);
  });

  it('unassigns a key and restores the default using the row controls', () => {
    const { container } = render(<SettingsDialog />);
    fireEvent.click(container.querySelector('[data-shortcut-clear="undo"]')!);
    expect(shortcutKeys('undo')).toEqual([]);
    fireEvent.click(container.querySelector('[data-shortcut-restore="undo"]')!);
    expect(shortcutKeys('undo')).toEqual(['Mod+KeyZ']);
  });

  it('does not capture composition events, and leaving a tab cancels recording', () => {
    const { container } = render(<SettingsDialog />);
    const button = container.querySelector('[data-shortcut-record="undo"]')!;
    fireEvent.click(button);
    fireEvent.keyDown(button, { code: 'KeyU', key: 'Process', isComposing: true, ctrlKey: true });
    expect(shortcutKeys('undo')).toEqual(['Mod+KeyZ']);
    fireEvent.click(container.querySelector('[data-settings-tab="general"]')!);
    fireEvent.keyDown(document, { code: 'KeyU', key: 'u', ctrlKey: true });
    expect(shortcutKeys('undo')).toEqual(['Mod+KeyZ']);
  });

  it('changes screen language and appearance without changing project language or history', () => {
    useSettings.setState({ tab: 'general' });
    const project = useApp.getState().project;
    const past = useApp.getState().past;
    const { container } = render(<SettingsDialog />);
    fireEvent.change(container.querySelector('[data-ui-locale-select]')!, { target: { value: 'ko' } });
    fireEvent.change(container.querySelector('[data-settings-theme]')!, { target: { value: 'light' } });
    expect(useApp.getState().project).toBe(project);
    expect(useApp.getState().past).toBe(past);
    expect(useApp.getState().uiLocale).toBe('ko');
    expect(useApp.getState().theme).toBe('light');
    expect(localStorage.getItem('aidc:uiLocale')).toBe('ko');
    expect(localStorage.getItem('aidc:theme')).toBe('light');
  });

  it('keeps browser settings available when project controls are locked', () => {
    useSettings.setState({ tab: 'project' });
    useApp.setState({ serverOnline: true });
    useCollab.setState({ lock: { holder: 'Another user' } as never, mine: false });
    const { container } = render(<SettingsDialog />);
    expect(container.querySelector('fieldset')!.disabled).toBe(true);
    act(() => useSettings.setState({ tab: 'general' }));
    expect((container.querySelector('[data-ui-locale-select]') as HTMLSelectElement).disabled).toBe(false);
  });
});


describe('application information in settings', () => {
  it('reports the running edition and offers only the matching release files', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.endsWith('/api/health')) return Response.json({ version: webPkg.version, releaseRuntime: { edition: 'desktop', platform: 'win32', arch: 'x64' } });
      if (url.endsWith('/api/release/latest')) return Response.json({ release: { tag: 'v0.1.7', version: '0.1.7', assets: [
        'aidc-studio-0.1.7-desktop-win64-setup.exe', 'aidc-studio-0.1.7-server-win64-setup.exe',
      ] } });
      return Response.json({ assets: [] });
    }));
    useSettings.setState({ tab: 'about' });
    const view = render(<SettingsDialog />);
    await view.findByText('Desktop · Windows · x64');
    fireEvent.click(view.getByRole('button', { name: 'Check for updates' }));
    const download = await view.findByRole('link', { name: 'aidc-studio-0.1.7-desktop-win64-setup.exe' });
    expect(download.getAttribute('href')).toBe('https://github.com/haanjack/AIDC-Studio/releases/download/v0.1.7/aidc-studio-0.1.7-desktop-win64-setup.exe');
    expect(download.getAttribute('target')).toBe('_blank');
    expect(view.queryByRole('link', { name: 'aidc-studio-0.1.7-server-win64-setup.exe' })).toBeNull();
  });

  it('uses the existing settings dialog and shows bundled notice text verbatim', async () => {
    const notice = 'Copyright <Example>\nLicense line 2';
    vi.stubGlobal('fetch', vi.fn(async (url: string) => new Response(url.endsWith('CREDITS.json') ? JSON.stringify({ assets: [] }) : notice, { status: 200 })));
    useSettings.setState({ tab: 'about' });
    const { container } = render(<SettingsDialog />);
    expect(container.querySelectorAll('[role="dialog"]').length).toBe(1);
    expect(container.querySelector('[data-about-content]')!.textContent).toContain('AIDC Studio');
    expect(container.querySelector('[data-about-section="license"]')!.textContent).toContain('Apache');
    expect(container.querySelector('.settings-footer')!.textContent).toBe('Done');
    const download = container.querySelector('[data-about-notices-download]')!;
    expect(download.getAttribute('href')).toBe('/THIRD_PARTY_NOTICES.txt');
    expect(download.getAttribute('download')).toBe('THIRD_PARTY_NOTICES.txt');
    const details = container.querySelector('[data-about-notices]') as HTMLDetailsElement;
    details.open = true;
    fireEvent(details, new Event('toggle'));
    await waitFor(() => expect(container.querySelector('[data-about-notices-text]')?.textContent).toBe(notice));
    expect(container.querySelector('[data-about-notices-text]')!.children.length).toBe(0);
  });

  it('keeps the notice download available when reading the bundled text fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 503 })));
    useSettings.setState({ tab: 'about' });
    const { container } = render(<SettingsDialog />);
    const details = container.querySelector('[data-about-notices]') as HTMLDetailsElement;
    details.open = true;
    fireEvent(details, new Event('toggle'));
    await waitFor(() => expect(container.querySelector('[role="alert"]')?.textContent).toContain('could not be loaded'));
    expect(container.querySelector('[data-about-notices-download]')).not.toBeNull();
  });
});
