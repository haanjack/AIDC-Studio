// @vitest-environment happy-dom
import { afterEach, expect, it } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { analyzeHydraulics, analyzeProject, createGpuExampleProject } from '@aidc/core';
import { fmtDesignPue, fmtPower } from '../src/app/format.ts';
import { hydraulicOutcome, useHydraulics } from '../src/app/hydraulics.ts';
import { HydraulicsPanel } from '../src/panels/HydraulicsPanel.tsx';
import { PowerPanel } from '../src/panels/PowerPanel.tsx';
import { useApp } from '../src/store/appStore.ts';

const initial = useApp.getState();
const initialStudy = useHydraulics.getState();
afterEach(() => {
  cleanup();
  useHydraulics.setState(initialStudy);
  useApp.setState(initial);
});

function install() {
  const project = createGpuExampleProject('mi355x', 512);
  const hallId = project.halls[0].id;
  const analysis = analyzeProject(project);
  useApp.setState({ project, hallId, analysis, uiLocale: 'en', atHome: false });
  return { project, hallId, power: analysis.power };
}

it('uses the design PUE and counts network load once in the facility power chart', () => {
  const { power } = install();
  const { facilityKW, itDesignKW } = power;
  const pue = (facilityKW / itDesignKW).toFixed(2);
  expect(power.networkKW).toBeGreaterThan(0);
  expect(pue).not.toBe(power.pue.toFixed(2));
  expect(fmtDesignPue({ facilityKW, itDesignKW })).toBe(pue);
  expect(fmtDesignPue(power, true)).toBe('Unavailable');
  expect(fmtDesignPue({ facilityKW: 0, itDesignKW: 0 })).toBe('Unavailable');
  const { container } = render(<PowerPanel />);
  expect(container.querySelector('.power-load-summary')?.textContent).toContain('PUE ' + pue);
  expect(container.querySelector('.value-label')?.textContent).toBe(fmtPower(facilityKW));
});

it('reports low flow even when heat balances and retains results only for the same design', () => {
  const { project, hallId } = install();
  const run = (pumpSpeedPct: number) => analyzeHydraulics(project, hallId, { ...project.cooling.hydraulics, pumpSpeedPct });
  const normal = run(46);
  const low = run(25);
  const stopped = run(0);
  expect(normal.totalFlowLpm).toBeGreaterThan(low.totalFlowLpm);
  expect(low.loops.reduce((sum, l) => sum + l.uncooledHeatKW, 0)).toBeCloseTo(0);
  expect(low.racks.filter(r => r.status === 'low-flow')).toHaveLength(8);
  expect(hydraulicOutcome(normal, 0)).toBe('hydraulics.heatCovered');
  expect(hydraulicOutcome(stopped, stopped.heatKW)).toBe('hydraulics.noCirculation');
  expect(hydraulicOutcome(low, 5)).toBe('hydraulics.coolingShortfall');
  useHydraulics.setState({ status: 'done', source: project, sourceHallId: hallId,
    sourceLibrary: useApp.getState().libraryVersion, result: low });
  const { container } = render(<HydraulicsPanel />);
  const status = () => container.querySelector('[data-hydraulic-outcome]')?.textContent;
  expect(status()).toBe('Rack flow below target');
  act(() => { useApp.getState().update(d => { d.locale = d.locale === 'en' ? 'ko' : 'en'; }, { history: false }); });
  expect(useApp.getState().project).not.toBe(project);
  expect(status()).toBe('Rack flow below target');
  act(() => { useApp.getState().update(d => { d.cooling.hydraulics = { ...d.cooling.hydraulics, pumpSpeedPct: 0 }; }); });
  expect(status()).toBeUndefined();
  expect(container.querySelector('[data-hydraulics-stale]')).toBeTruthy();
});
