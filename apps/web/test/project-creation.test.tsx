// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { useApp } from '../src/store/appStore.ts';
import { HomeScreen } from '../src/ui/HomeScreen.tsx';
import { ProjectDialogs, useProjectDialog } from '../src/ui/ProjectMenu.tsx';

const initialState = useApp.getState();
const newProject = vi.fn().mockResolvedValue({ ok: true, id: 'created-project' });

beforeEach(() => {
  newProject.mockClear();
  useApp.setState({
    project: { ...initialState.project, id: 'existing-project', name: 'Existing project' },
    projects: [],
    uiLocale: 'en',
    serverOnline: true,
    atHome: true,
    dataDirSettings: null,
    newProject,
  });
  useProjectDialog.setState({ dialog: null });
});

afterEach(() => {
  cleanup();
  useApp.setState(initialState);
  useProjectDialog.setState({ dialog: null });
});

describe('project starting points', () => {
  it('offers an empty site, vendor examples and a copy on Home, and defaults a new project to empty', async () => {
    useProjectDialog.getState().open({ kind: 'new' });
    const { container } = render(<><HomeScreen /><ProjectDialogs /></>);
    expect([...container.querySelectorAll('[data-home-card]')].map((card) => card.getAttribute('data-home-card'))).toEqual(['empty', 'example']);
    expect(container.querySelector('[data-start=copy]')).toBeNull();
    expect(container.querySelector<HTMLInputElement>('[data-start="empty"] input')!.checked).toBe(true);
    expect(container.querySelector('[data-project-example]')).toBeNull();
    fireEvent.click(container.querySelector('[data-project-confirm]')!);
    await waitFor(() => expect(newProject).toHaveBeenCalledWith(expect.objectContaining({ template: 'empty' })));
  });

  it.each([
    ['gb300-nvl72', 72, 'NVIDIA GB300 NVL72 · 72 GPU'],
    ['dgx-b300', 8, 'NVIDIA DGX B300 · 8 GPU'],
    ['mi355x', 8, 'AMD Instinct MI355X · 8 GPU'],
    ['helios-mi455x', 72, 'AMD Helios MI455X · 72 GPU'],
  ])('creates the selected %s example through Home', async (gpuExampleId, gpuCount, name) => {
    const { container } = render(<><HomeScreen /><ProjectDialogs /></>);
    fireEvent.click(container.querySelector('[data-home-card="example"]')!);
    const select = container.querySelector<HTMLSelectElement>('[data-project-example] select')!;
    expect([...select.options].map((option) => option.value)).toEqual(expect.arrayContaining(['gb300-nvl72','dgx-b300','mi355x','helios-mi455x','dgx-b200-superpod','tenstorrent-galaxy-torus']));
    expect([...select.options].some(option=>/gaudi|atom-max|furiosa/i.test(option.value))).toBe(false);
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
    expect([...quantity.options].map((option) => option.value)).toEqual(['8', '128', '256', '512', '1024', '2048', '4096', '8192']);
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

  it('creates the 8K AMD example with 1,024 eight-GPU servers', async () => {
    useProjectDialog.getState().open({ kind: 'newWith', start: 'example' });
    const { container } = render(<ProjectDialogs />);
    fireEvent.change(container.querySelector('[data-project-example] select')!, { target: { value: 'mi355x' } });
    fireEvent.change(container.querySelector('[data-project-gpu-count] select')!, { target: { value: '8192' } });
    expect(container.querySelector<HTMLInputElement>('[data-project-name]')!.value).toBe('AMD Instinct MI355X · 8,192 GPU');
    expect(container.querySelector('.project-gpu-example')!.textContent).toContain('1,024 servers');
    expect(container.querySelector('.project-gpu-example')!.textContent).toContain('128 compute racks');
    fireEvent.click(container.querySelector('[data-project-confirm]')!);
    await waitFor(() => expect(newProject).toHaveBeenCalledWith(expect.objectContaining({
      template: 'gpu-example', gpuExampleId: 'mi355x', gpuCount: 8192,
    })));
  });

  it.each([[864, 5, 12], [3456, 20, 48]])('labels Helios %i GPUs by supply capacity and rack count', async (gpuCount, mw, racks) => {
    useProjectDialog.getState().open({ kind: 'newWith', start: 'example' });
    const { container } = render(<ProjectDialogs />);
    fireEvent.change(container.querySelector('#project-new-example')!, {target: {value: 'helios-mi455x'}});
    fireEvent.change(container.querySelector('#project-new-gpu-count')!, {target: {value: String(gpuCount)}});
    const option = container.querySelector<HTMLOptionElement>(`#project-new-gpu-count option[value="${gpuCount}"]`)!;
    expect(option.textContent).toContain(`${mw}MW`);
    expect(option.textContent).toContain(`${racks} compute racks`);
    expect(container.querySelector('[data-project-supply-hint]')!.textContent).toContain('planned power supply capacity');
    expect(container.querySelector<HTMLInputElement>('[data-project-name]')!.value).toContain(`${mw}MW`);
    fireEvent.click(container.querySelector('[data-project-confirm]')!);
    await waitFor(() => expect(newProject).toHaveBeenCalledWith(expect.objectContaining({template:'gpu-example', gpuExampleId:'helios-mi455x', gpuCount})));
  });
});
