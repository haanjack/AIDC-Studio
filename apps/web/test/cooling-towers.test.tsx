// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it } from 'vitest';
import { cleanup, render, within } from '@testing-library/react';
import { analyzeProject, createNvidiaReferenceProject, type Project } from '@aidc/core';
import { useApp } from '../src/store/appStore.ts';
import { CoolingPanel } from '../src/panels/CoolingPanel.tsx';

// A water-cooled chiller plant is sized with cooling towers (engines/cooling.ts); the cooling panel's balance lists them with
// the chillers — as it lists nothing of what rejects a water-cooled plant's heat without them.
const initial = useApp.getState();
const base = createNvidiaReferenceProject({ pods: 1 }).project;
const withMode = (heatRejection: Project['cooling']['heatRejection']) => { const p = structuredClone(base); p.cooling.heatRejection = heatRejection; return p; };
const open = (p: Project) => useApp.setState({ ...initial, project: p, analysis: analyzeProject(p), analysisPending: false, bootStatus: 'ready', serverOnline: false, dirty: false, uiLocale: 'en', hallId: p.halls[0].id } as typeof initial);
const rowOf = (view: HTMLElement, name: string) => within(view).queryByText(name)?.closest('tr');

beforeEach(() => { document.body.innerHTML = ''; });
afterEach(() => { cleanup(); useApp.setState(initial); });

it('a water-cooled plant lists its towers, sized for the condenser heat', () => {
  const p = withMode('water-cooled-chiller');
  open(p);
  const towers = useApp.getState().analysis!.cooling.towers!;
  expect(towers.units).toBeGreaterThan(0);
  const view = render(<CoolingPanel />);
  const row = rowOf(view.container, 'Cooling tower (condenser heat)');
  expect(row).not.toBeNull();
  const cells = [...row!.querySelectorAll('td')].map((td) => td.textContent);
  expect(cells[0]).toBe('Cooling tower (condenser heat)');
  expect(cells[1]).toBe(String(towers.units));
});

it.each(['air-cooled-chiller', 'dry-cooler', 'hybrid'] as const)('a %s plant lists none', (mode) => {
  open(withMode(mode));
  const view = render(<CoolingPanel />);
  expect(within(view.container).queryByText('Cooling tower (condenser heat)')).toBeNull();
});
