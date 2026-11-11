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
    expect([...container.querySelectorAll('[data-home-card]')].map((card) => card.getAttribute('data-home-card'))).toEqual(['empty', 'example', 'copy']);
    expect(container.querySelector<HTMLInputElement>('[data-start="empty"] input')!.checked).toBe(true);
    expect(container.querySelector('[data-project-example]')).toBeNull();
    fireEvent.click(container.querySelector('[data-project-confirm]')!);
    await waitFor(() => expect(newProject).toHaveBeenCalledWith(expect.objectContaining({ template: 'empty' })));
  });

  it.each([
    ['nvidia', 'nvidia-reference', 'GB300 NVL72 cluster'],
    ['amd', 'showcase', 'MI355X cluster'],
  ])('creates the selected %s example through Home', async (vendor, template, name) => {
    const { container } = render(<><HomeScreen /><ProjectDialogs /></>);
    fireEvent.click(container.querySelector('[data-home-card="example"]')!);
    const select = container.querySelector<HTMLSelectElement>('[data-project-example] select')!;
    expect([...select.options].map((option) => option.value)).toEqual(['nvidia', 'amd']);
    fireEvent.change(select, { target: { value: vendor } });
    expect(container.querySelector<HTMLInputElement>('[data-project-name]')!.value).toBe(name);
    fireEvent.click(container.querySelector('[data-project-confirm]')!);
    await waitFor(() => expect(newProject).toHaveBeenCalledWith(expect.objectContaining({ template, name })));
  });

  it('preserves names entered by the user when switching the example vendor', async () => {
    useProjectDialog.getState().open({ kind: 'newWith', start: 'example' });
    const { container } = render(<ProjectDialogs />);
    fireEvent.change(container.querySelector('[data-project-name]')!, { target: { value: 'Planning study' } });
    fireEvent.change(container.querySelector('[data-project-hall-name]')!, { target: { value: 'Study hall' } });
    fireEvent.change(container.querySelector('[data-project-example] select')!, { target: { value: 'amd' } });
    expect(container.querySelector<HTMLInputElement>('[data-project-name]')!.value).toBe('Planning study');
    expect(container.querySelector<HTMLInputElement>('[data-project-hall-name]')!.value).toBe('Study hall');
    fireEvent.click(container.querySelector('[data-project-confirm]')!);
    await waitFor(() => expect(newProject).toHaveBeenCalledWith({
      name: 'Planning study',
      hallName: 'Study hall',
      template: 'showcase',
    }));
  });
});
