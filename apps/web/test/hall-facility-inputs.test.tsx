// @vitest-environment happy-dom
// Three standards checks send the user to "the hall facility inputs": PW-02 (shelf airflow — the remedy for its connector
// finding), PW-06 (generator acceptance time) and CL-05 (rack manifold design pressure). Those inputs did not exist. The values
// live in `hall.facility`, which a new or sample hall seeds and nothing in the app could change — and the reference project's
// halls carry none, so every BBU rack in it reported PW-06 as not modelled — so the only way to follow a suggestion was to edit
// the project file. The hall settings now carry the three inputs.
import { afterEach, beforeEach, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createGpuExampleProject, createNvidiaReferenceProject, standardsCheckReport, standardsPreset, type EquipmentInstance, type Project } from '@aidc/core';
import { SitePanel } from '../src/panels/SitePanel.tsx';
import { useApp } from '../src/store/appStore.ts';

const RACK = 'ubb8-oam-air-orv3-4x'; // the 21-inch OU air rack: two 18 kW shelves on the 48 V busbar
const RACK_EQ = 'eq-air-rack';
const initial = useApp.getState();

/** the reference hall under the `orv3-air-dhx` profile, with one such rack placed (the fixture of the template's own test) */
const referenceWithAirRack = (): Project => {
  const p = structuredClone(createNvidiaReferenceProject().project);
  p.halls = [p.halls[0]];
  p.standards = { ...standardsPreset('orv3-air-dhx'), strictness: 'gate', inferred: false };
  p.busways = [];
  p.containments = [];
  p.power.distributionVoltageV = 415;
  p.power.deradingFactor = 1;
  p.power.mechanicalOnUps = true;
  p.equipment.push({ id: RACK_EQ, catalogId: RACK, hallId: p.halls[0].id, tag: 'ZZ-AIR-01', position: { x: 1, y: 1 }, rotationDeg: 0 } as EquipmentInstance);
  return p;
};

const hall = () => useApp.getState().project.halls[0];
/** the rows of one rule for the placed air rack */
const rows = (ruleId: string) => standardsCheckReport(useApp.getState().project).results.filter((r) => r.ruleId === ruleId && r.refs.includes(RACK_EQ));
const field = (label: string) => screen.getByLabelText(label) as HTMLInputElement;
const set = (label: string, value: string) => {
  fireEvent.change(field(label), { target: { value } });
  fireEvent.blur(field(label));
};
const open = (project: Project) => {
  useApp.setState({ ...initial, bootStatus: 'ready', uiLocale: 'en', serverOnline: false, atHome: false, page: 'site', project, hallId: project.halls[0].id });
  const view = render(<SitePanel />);
  fireEvent.click(view.container.querySelector('[role=tab]:first-child')!); // the settings tab holds the hall settings
};
afterEach(() => { cleanup(); useApp.setState(initial); });

it('shelf airflow: the remedy PW-02 suggests is an input, and the finding clears from 300 LFM', () => {
  open(referenceWithAirRack());
  expect(rows('PW-02')[0]).toMatchObject({ status: 'finding', limit: 360 });
  set('Airflow across the power shelves', '300');
  expect(hall().facility?.shelfAirflowLFM).toBe(300);
  expect(rows('PW-02')[0]).toMatchObject({ status: 'pass', limit: 500 });
  // zero is still air again, and leaves no empty object behind
  set('Airflow across the power shelves', '0');
  expect(hall().facility).toBeUndefined();
  expect(rows('PW-02')[0]).toMatchObject({ status: 'finding', limit: 360 });
});

it('generator acceptance time: PW-06 could not run for the reference hall, and runs once the time is entered', () => {
  open(referenceWithAirRack());
  // the reference hall declares no facility inputs at all
  expect(field('Generator load acceptance time').value).toBe('0');
  expect(rows('PW-06')[0]).toMatchObject({ status: 'not-modelled' });
  set('Generator load acceptance time', '40');
  expect(rows('PW-06')[0]).toMatchObject({ status: 'pass', limit: 50 }); // … the 40 s plus the 10 s transfer margin
  set('Rack manifold design pressure', '50');
  expect(hall().facility).toEqual({ generatorAcceptanceS: 40, tcsManifoldPsig: 50 });
  // zeroing one value leaves the other
  set('Generator load acceptance time', '0');
  expect(hall().facility).toEqual({ tcsManifoldPsig: 50 });
  expect(rows('PW-06')[0]).toMatchObject({ status: 'not-modelled' });
  // … and zeroing the last one removes the object again
  set('Rack manifold design pressure', '0');
  expect(hall().facility).toBeUndefined();
});

it('a hall that already declares facility inputs keeps everything but the value that is changed', () => {
  const p = createGpuExampleProject('mi355x', 2048); // its hall declares the reference values
  expect(p.halls[0].facility).toEqual({ generatorAcceptanceS: 15, tcsManifoldPsig: 45, rackBbuAllowed: true, containment: 'hot-aisle' });
  open(p);
  expect(field('Generator load acceptance time').value).toBe('15');
  expect(field('Rack manifold design pressure').value).toBe('45');
  set('Airflow across the power shelves', '300');
  expect(hall().facility).toEqual({ generatorAcceptanceS: 15, tcsManifoldPsig: 45, rackBbuAllowed: true, containment: 'hot-aisle', shelfAirflowLFM: 300 });
  set('Rack manifold design pressure', '0');
  expect(hall().facility).toEqual({ generatorAcceptanceS: 15, rackBbuAllowed: true, containment: 'hot-aisle', shelfAirflowLFM: 300 });
  // clearing the field is zero
  set('Generator load acceptance time', '');
  expect(hall().facility).toEqual({ rackBbuAllowed: true, containment: 'hot-aisle', shelfAirflowLFM: 300 });
});
