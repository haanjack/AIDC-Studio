// @vitest-environment happy-dom
import { afterEach, expect, it } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { analyzeProject, createGpuExampleProject, findCatalogItem } from '@aidc/core';
import { SchedulePanel } from '../src/panels/SchedulePanel.tsx';
import { useApp } from '../src/store/appStore.ts';

const initial = useApp.getState();
afterEach(() => {
  cleanup();
  useApp.setState(initial, true);
});

it('matches wave dates exactly and uses the same equipment assignment as the capacity ramp', () => {
  const project = createGpuExampleProject('mi355x', 256);
  const racks = project.equipment.filter(e => findCatalogItem(e.catalogId)?.category === 'gpu-rack');
  project.schedule.waves = [
    { id: 'wave-10', name: 'First', podIds: [racks[0].podId!] },
    { id: 'wave-1', name: 'Next', podIds: [] },
  ];
  // Move one rack independently of the rest of the SU.
  racks[0].waveId = 'wave-1';
  const analysis = analyzeProject(project);
  useApp.setState({ project, analysis, uiLocale: 'en', bootStatus: 'ready' });
  const { container } = render(<SchedulePanel />);
  const names = container.querySelectorAll<HTMLInputElement>('table input[type=text]');
  expect(names).toHaveLength(2);
  const ramp = analysis.schedule.capacityRamp;
  expect(ramp).toHaveLength(3);
  expect(ramp[2].gpus).toBe(256);
  expect(ramp[1].date).not.toBe(ramp[2].date);
  names.forEach((input, i) => {
    const row = input.closest('tr')!;
    expect(row.cells[1].textContent).not.toBe('—');
    expect(row.cells[2].textContent).toBe(String(ramp[i+1].gpus - ramp[i].gpus));
    expect(row.cells[row.cells.length-1].textContent).toBe(ramp[i+1].date);
    expect(row.querySelector('input[type=date]')?.getAttribute('aria-label')).toContain(input.value);
  });
  names[0].value = '   ';
  fireEvent.blur(names[0]);
  expect(names[0].value).toBe('First');
});
