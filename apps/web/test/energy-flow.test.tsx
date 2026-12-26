// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, within } from '@testing-library/react';
import { analyzeEnergy, analyzeProject, createGpuExampleProject, createNvidiaReferenceProject, defaultEnergySettings } from '@aidc/core';
import { useApp } from '../src/store/appStore.ts';
import { useEnergy } from '../src/app/energy.ts';
import { useHydraulics } from '../src/app/hydraulics.ts';
import { CoolingPanel } from '../src/panels/CoolingPanel.tsx';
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

it('keeps hourly results across metadata updates and hides them on a load change', () => {
  const { container } = render(<EnergyWorkspace />);
  act(() => { useApp.getState().update(d => { d.locale = d.locale === 'en' ? 'ko' : 'en'; }, { history: false }); });
  expect(useApp.getState().project).not.toBe(project);
  expect(container.querySelector('[data-energy-results]')).toBeTruthy();
  act(() => { useApp.getState().update(d => { d.power.diversityFactor *= 0.9; }); });
  expect(container.querySelector('[data-energy-results]')).toBeNull();
  expect(container.querySelector('[data-energy-stale]')).toBeTruthy();
});

it('keeps hourly variations legible under a distant site limit and shows near limits in the chart', () => {
  const withLimit = (gridLimitKW: number) => ({ ...result, samples: result.samples.map(s => ({ ...s, gridLimitKW })) });
  useEnergy.setState({ result: withLimit(10 * result.summary.peakKW) });
  const view = render(<EnergyWorkspace />);
  const line = () => [...view.container.querySelectorAll('svg text')].some(e => e.textContent === 'Supply limit');
  expect(line()).toBe(false);
  expect(view.getByText(/Supply limit ·/).textContent).toContain('kW');
  fireEvent.click(view.getByText('Show full scale'));
  expect(line()).toBe(true);
  fireEvent.click(view.getByText('Zoom to variation'));
  expect(line()).toBe(false);
  view.unmount();
  useEnergy.setState({ result: withLimit(.9 * result.summary.peakKW) });
  const near = render(<EnergyWorkspace />);
  expect(near.queryByText('Show full scale')).toBeNull();
  expect(near.getByText('Supply limit').tagName.toLowerCase()).toBe('text');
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

it('explains a failed period while a cool hour is selected and recovers a legacy dry-only study after switching plants', () => {
  const dry = createGpuExampleProject('dgx-b300', 1152);
  dry.cooling.heatRejection = 'dry-cooler';
  dry.site.climate.designDryBulbC = 8;
  dry.power.energyStudy = {
    ...defaultEnergySettings(dry),
    points: [{ hour: 0, outdoorC: 8, loadPct: 100 }, { hour: 1, outdoorC: 33.5, loadPct: 100 }],
    primaryPumpDpKPa: 110,
  };
  const design = analyzeProject(dry);
  expect(design.cooling.dryChwTemperatureLimit).toBeUndefined();
  useApp.setState({ project: dry, hallId: dry.halls[0].id, analysis: design, page: 'simulation', uiLocale: 'ko' });
  const failed = analyzeEnergy(dry);
  useEnergy.setState({ status: 'done', source: dry, result: failed, index: 0 });

  const view = render(<EnergyWorkspace />);
  expect(failed.samples[0].pue).not.toBeNull();
  expect(view.getByText('산정 불가')).toBeTruthy();
  expect(view.getByRole('status').textContent).toContain('1시 외기 33.5°C');
  expect(view.getByRole('status').textContent).toContain('39.5°C');
  expect(view.getByRole('status').textContent).toContain('18°C');
  fireEvent.click(view.getByRole('button', { name: '열 방출 설정으로 이동' }));
  expect(useApp.getState().page).toBe('cooling');

  view.rerender(<CoolingPanel />);
  const heatRejection = view.container.querySelector('#cooling-heat-rejection select')!;
  expect(heatRejection.getAttribute('aria-invalid')).toBe('true');
  const message = document.getElementById(heatRejection.getAttribute('aria-describedby')!);
  expect(message?.textContent).toContain('시뮬레이션 1시(외기 33.5°C)');
  expect(message?.textContent).toContain('공랭 칠러');
  fireEvent.change(heatRejection, { target: { value: 'air-cooled-chiller' } });
  expect(heatRejection.hasAttribute('aria-invalid')).toBe(false);
  const cooled = useApp.getState().project;
  expect(cooled.power.energyStudy?.chillerUnits).toBeUndefined();
  expect(cooled.power.energyStudy?.points).toEqual(dry.power.energyStudy.points);
  expect(cooled.power.energyStudy?.primaryPumpDpKPa).toBe(110);
  const recovered = analyzeEnergy(cooled);
  expect(recovered.settings.chillerUnits).toBe(defaultEnergySettings(cooled).chillerUnits);
  expect(recovered.summary.pue).toBeGreaterThan(1);
  expect(recovered.summary.unremovedKWh).toBeLessThan(1e-4);
});

it('editing the weather keeps deliberate equipment overrides without copying automatic defaults into the project', () => {
  const custom = { ...project, power: { ...project.power, energyStudy: { chillerUnits: 0 } } };
  useApp.setState({ project: custom });
  const view = render(<EnergyWorkspace />);
  const outdoor = view.getAllByRole('spinbutton', { name: 'Outdoor temperature' })[0];
  fireEvent.change(outdoor, { target: { value: '33.5' } });
  fireEvent.blur(outdoor);
  const saved = useApp.getState().project.power.energyStudy;
  expect(saved?.points?.[0].outdoorC).toBe(33.5);
  expect(saved?.chillerUnits).toBe(0);
  expect(saved?.dryCoolerUnits).toBeUndefined();
});

it.each([
  { units: 0, offline: 0, field: '칠러 계획 대수', message: '계획 대수가 0대', corrected: '3' },
  { units: 3, offline: 3, field: '정지 칠러 수', message: '전체 3대에 정지 3대', corrected: '1' },
])('takes the user to $field when no chillers can run', ({ units, offline, field, message, corrected }) => {
  const p = createGpuExampleProject('dgx-b300', 1152);
  p.cooling.heatRejection = 'air-cooled-chiller';
  p.power.energyStudy = { chillerUnits: units, chillerOutageUnits: offline, durationHours: 1, points: [{ hour: 0, loadPct: 100, outdoorC: 33.5 }] };
  useApp.setState({ project: p, analysis: analyzeProject(p), uiLocale: 'ko' });
  useEnergy.setState({ status: 'done', source: p, result: analyzeEnergy(p), index: 0 });

  const view = render(<EnergyWorkspace />);
  const input = view.getByLabelText(field);
  const assumptions = view.container.querySelector('[data-energy-assumptions]')!;
  expect(assumptions.hasAttribute('open')).toBe(false);
  fireEvent.click(view.getByRole('button', { name: `${field}로 이동` }));
  expect(assumptions.hasAttribute('open')).toBe(true);
  expect(document.activeElement).toBe(input);
  expect(input.getAttribute('aria-invalid')).toBe('true');
  expect(document.getElementById(input.getAttribute('aria-describedby')!)?.textContent).toContain(message);

  fireEvent.change(input, { target: { value: corrected } });
  fireEvent.blur(input);
  expect(input.hasAttribute('aria-invalid')).toBe(false);
  expect(input.hasAttribute('aria-describedby')).toBe(false);
});
