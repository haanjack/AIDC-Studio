// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it } from 'vitest';
import { cleanup, render, within } from '@testing-library/react';
import { analyzeEnergy, analyzeProject, createNvidiaReferenceProject } from '@aidc/core';
import { useApp } from '../src/store/appStore.ts';
import { useEnergy } from '../src/app/energy.ts';
import { useHydraulics } from '../src/app/hydraulics.ts';
import { EnergyWorkspace } from '../src/panels/EnergyWorkspace.tsx';

// Where heat goes, on the GB300 reference at hour 13 (full load): the hall's air is the IT air heat, the distribution losses and
// the auxiliary load; the UPS and transformer losses are the electrical rooms', taken out by the rooms' cooling.
const initial = useApp.getState();
const project = createNvidiaReferenceProject().project;
const analysis = analyzeProject(project);
const result = analyzeEnergy(project);
const HOUR = 13;
const sample = result.samples[HOUR];
/** as the flow writes a whole number of kW in English */
const kw = (value: number) => `${Math.round(value).toLocaleString('en-US')} kW`;
/** as the ledger and the roles write one decimal */
const kw1 = (value: number) => `${value.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} kW`;

beforeEach(() => {
  useApp.setState({ ...initial, project, analysis, analysisPending: false, bootStatus: 'ready', serverOnline: false, dirty: false, uiLocale: 'en' } as typeof initial);
  useEnergy.setState({ status: 'done', result, source: project, sourceLibrary: useApp.getState().libraryVersion, index: HOUR, selecting: false, error: null });
});
afterEach(() => { cleanup(); useEnergy.getState().cancel(); useHydraulics.getState().cancel(); useApp.setState(initial); });

it('the study of the reference hall has a PUE at that hour', () => {
  expect(sample.loadPct).toBe(100);
  expect(sample.unremovedKW).toBeLessThan(1e-4);
  expect(sample.pue).not.toBeNull();
});

it('the flow shows the hall\'s air without the electrical rooms\' losses, and those on a line of their own', () => {
  const view = render(<EnergyWorkspace />);
  const flow = view.container.querySelector('[data-energy-flow]')!;
  const rows = [...flow.querySelectorAll('.energy-flow-row')].map((row) => row.textContent);
  const hall = sample.airITKW + sample.distributionLossKW + sample.auxiliaryKW + Math.max(0, sample.tcsPumpKW - sample.tcsHydraulicKW);
  const rooms = sample.upsLossKW + sample.transformerLossKW;
  expect(rooms).toBeGreaterThan(500);
  expect(rows[1]).toContain(`Air heat / indoor losses${kw(hall)}`);
  expect(rows[1]).not.toContain(kw(hall + rooms));
  const electrical = within(flow.querySelector('[data-energy-electrical-rooms]') as HTMLElement);
  expect(electrical.getByText(/Electrical rooms/).textContent).toBe(`Electrical rooms · UPS and transformer heat${kw(rooms)}`);
  expect(electrical.getByText("Rooms' cooling").textContent).toBe(`Rooms' cooling${kw(sample.electricalRoomCoolingKW)}`);
  expect(electrical.getByText('Outdoors').textContent).toBe(`Outdoors${kw(rooms + sample.electricalRoomCoolingKW)}`);
  // the rooms' cooling is among the cooling equipment, in the ledger and in the roles
  const ledger = view.container.querySelector('[data-energy-results]')!;
  expect(within(ledger).getAllByText('Electrical-room cooling').length).toBeGreaterThan(0);
  const roles = within(view.container.querySelector('[data-energy-roles]') as HTMLElement);
  const row = roles.getByText('Electrical-room cooling').closest('tr')!;
  expect(row.textContent).toContain(kw1(sample.electricalRoomCoolingKW));
  // the rooms' cooling COP is an input of its own, at the design's figure
  const cop = within(view.container).getByLabelText('Electrical-room cooling COP') as HTMLInputElement;
  expect(Number(cop.value)).toBeCloseTo(1 / 0.3, 12);
  // and the PUE of the period is a number
  expect(view.container.querySelector('.energy-summary')!.textContent).not.toContain('—');
});
