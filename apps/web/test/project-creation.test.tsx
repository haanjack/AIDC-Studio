// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { useApp } from '../src/store/appStore.ts';
import { HomeScreen } from '../src/ui/HomeScreen.tsx';
import { ProjectDialogs, ProjectTopbar, useProjectDialog } from '../src/ui/ProjectMenu.tsx';

const initialState = useApp.getState();
const newProject = vi.fn().mockResolvedValue({ ok: true, id: 'created-project' });
const saveAsNewProject = vi.fn().mockResolvedValue({ ok: true, id: 'saved-copy' });
const openProject = vi.fn().mockResolvedValue(undefined);

beforeEach(() => {
  newProject.mockClear();
  saveAsNewProject.mockClear();
  openProject.mockClear();
  useApp.setState({
    project: { ...initialState.project, id: 'existing-project', name: 'Existing project' },
    projects: [],
    uiLocale: 'en',
    serverOnline: true,
    atHome: true,
    dataDirSettings: null,
    newProject, saveAsNewProject, openProject, projectAdmin: true,
  });
  useProjectDialog.setState({ dialog: null });
});

afterEach(() => {
  cleanup();
  useApp.setState(initialState);
  useProjectDialog.setState({ dialog: null });
});

describe('project starting points', () => {
  it('keeps new-project choices separate from reopening a saved project', async () => {
    useProjectDialog.getState().open({ kind: 'new' });
    const { container } = render(<><HomeScreen /><ProjectDialogs /></>);
    expect([...container.querySelectorAll('[data-home-card]')].map((card) => card.getAttribute('data-home-card'))).toEqual(['empty', 'example']);
    expect([...container.querySelectorAll('[data-start]')].map((item) => item.getAttribute('data-start'))).toEqual(['empty', 'example']);
    expect(container.querySelector<HTMLInputElement>('[data-start="empty"] input')!.checked).toBe(true);
    expect(container.querySelector('[data-project-example]')).toBeNull();
    fireEvent.click(container.querySelector('[data-project-confirm]')!);
    await waitFor(() => expect(newProject).toHaveBeenCalledWith(expect.objectContaining({ template: 'empty' })));
  });

  it('opens the chosen recent project without creating or copying a project', async () => {
    useApp.setState({ projects: [{ id: 'chosen-source', name: 'Saved design', updatedAt: '2026-11-12T00:00:00Z' }] });
    const { container } = render(<HomeScreen />);
    fireEvent.click(container.querySelector('[data-home-recent="chosen-source"]')!);
    await waitFor(() => expect(openProject).toHaveBeenCalledWith('chosen-source'));
    expect(newProject).not.toHaveBeenCalled();
    expect(saveAsNewProject).not.toHaveBeenCalled();
  });

  it('saves the opened design under a new name through the project menu, with cancel leaving it untouched', async () => {
    useApp.setState({ atHome: false });
    const original = JSON.stringify(useApp.getState().project);
    const { container } = render(<><ProjectTopbar /><ProjectDialogs /></>);
    const menu = container.querySelector<HTMLSelectElement>('[data-project-select] select')!;
    fireEvent.change(menu, { target: { value: '__aidc:saveAs' } });
    expect(menu.value).toBe('existing-project');
    expect(container.querySelector('[data-project-dialog="saveAs"]')!.textContent).toContain('Original project: Existing project');
    expect(container.querySelector<HTMLDetailsElement>('.project-saveas-details')!.open).toBe(false);
    fireEvent.change(container.querySelector('[data-project-name]')!, { target: { value: 'Cancelled draft' } });
    fireEvent.click(container.querySelector('[data-project-cancel]')!);
    expect(saveAsNewProject).not.toHaveBeenCalled();
    expect(JSON.stringify(useApp.getState().project)).toBe(original);
    fireEvent.change(menu, { target: { value: '__aidc:saveAs' } });
    fireEvent.change(container.querySelector('[data-project-name]')!, { target: { value: 'Comparison design' } });
    fireEvent.click(container.querySelector('[data-project-confirm]')!);
    await waitFor(() => expect(saveAsNewProject).toHaveBeenCalledWith(expect.objectContaining({ name: 'Comparison design' })));
    expect(newProject).not.toHaveBeenCalled();
    expect(JSON.stringify(useApp.getState().project)).toBe(original);
  });

  it.each([
    ['gb300-nvl72', 72, 'NVIDIA GB300 NVL72 · 72 GPU'],
    ['dgx-b300', 8, 'NVIDIA DGX B300 · 8 GPU'],
    ['mi355x', 8, 'AMD Instinct MI355X · 8 GPU'],
  ])('creates the selected %s example through Home', async (gpuExampleId, gpuCount, name) => {
    const { container } = render(<><HomeScreen /><ProjectDialogs /></>);
    fireEvent.click(container.querySelector('[data-home-card="example"]')!);
    const select = container.querySelector<HTMLSelectElement>('[data-project-example] select')!;
    expect([...select.options].map((option) => option.value)).toEqual(['gb300-nvl72', 'dgx-b300', 'mi355x']);
    fireEvent.change(select, { target: { value: gpuExampleId } });
    expect(container.querySelector<HTMLInputElement>('[data-project-name]')!.value).toBe(name);
    fireEvent.click(container.querySelector('[data-project-confirm]')!);
    await waitFor(() => expect(newProject).toHaveBeenCalledWith(expect.objectContaining({ template: 'gpu-example', gpuExampleId, gpuCount, name })));
  });

  it('resets incompatible quantities when changing models and submits the new scale', async () => {
    useProjectDialog.getState().open({ kind: 'newWith', start: 'example' });
    const { container } = render(<ProjectDialogs />);
    const model = container.querySelector('[data-project-example] select')!;
    fireEvent.change(model, { target: { value: 'dgx-b300' } });
    const quantity = container.querySelector<HTMLSelectElement>('[data-project-gpu-count] select')!;
    fireEvent.change(quantity, { target: { value: '576' } });
    expect(container.querySelector('[data-project-example]')!.parentElement!.textContent).toContain('72 servers');
    fireEvent.change(model, { target: { value: 'mi355x' } });
    expect(quantity.value).toBe('8');
    expect([...quantity.options].map((option) => option.value)).toEqual(['8', '128', '256', '512', '1024', '2048']);
    fireEvent.change(quantity, { target: { value: '128' } });
    fireEvent.click(container.querySelector('[data-project-confirm]')!);
    await waitFor(() => expect(newProject).toHaveBeenCalledWith(expect.objectContaining({
      template: 'gpu-example', gpuExampleId: 'mi355x', gpuCount: 128,
    })));
  });

  it('preserves names entered by the user when switching the GPU model', async () => {
    useProjectDialog.getState().open({ kind: 'newWith', start: 'example' });
    const { container } = render(<ProjectDialogs />);
    fireEvent.change(container.querySelector('[data-project-name]')!, { target: { value: 'Planning study' } });
    fireEvent.change(container.querySelector('[data-project-hall-name]')!, { target: { value: 'Study hall' } });
    fireEvent.change(container.querySelector('[data-project-example] select')!, { target: { value: 'mi355x' } });
    expect(container.querySelector<HTMLInputElement>('[data-project-name]')!.value).toBe('Planning study');
    expect(container.querySelector<HTMLInputElement>('[data-project-hall-name]')!.value).toBe('Study hall');
    fireEvent.click(container.querySelector('[data-project-confirm]')!);
    await waitFor(() => expect(newProject).toHaveBeenCalledWith({
      name: 'Planning study',
      hallName: 'Study hall',
      template: 'gpu-example', gpuExampleId: 'mi355x', gpuCount: 8,
    }));
  });
});
