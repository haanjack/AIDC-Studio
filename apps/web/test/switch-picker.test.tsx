// @vitest-environment happy-dom
import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {cleanup, fireEvent, render, screen} from '@testing-library/react';
import {createGpuExampleProject, scalableUnitDraft, scalableUnitFabric} from '@aidc/core';
import {scaleOutModels, selectLeaf, SpinePicker, SwitchPicker} from '../src/panels/SwitchPicker.tsx';
import {useApp} from '../src/store/appStore.ts';

const initial=useApp.getState();
beforeEach(()=>{useApp.setState({uiLocale:'en'});});
afterEach(()=>{cleanup();useApp.setState(initial);});

it('distinguishes the two 51.2T profiles, preserves the selection and excludes non-leaf equipment',()=>{
  const change=vi.fn();
  render(<SwitchPicker label="Leaf" amd value="generic-roce-400" onChange={change} models={scaleOutModels('leaf')}/>);
  const picker=screen.getByLabelText('Leaf') as HTMLSelectElement;
  const options=()=>Array.from(picker.options,o=>o.value);
  const mode=screen.getByLabelText('Leaf · Logical ports');
  expect(options()).not.toContain('arista-7816lr4-576x800');
  expect(options()).not.toContain('switch-oob-1g-48');
  expect(options()).not.toContain('nvidia-sn5600');
  fireEvent.change(mode,{target:{value:'64 × 800 Gb/s · 51.2 Tb/s'}});
  expect(options()).toContain('arista-7060x6-64pe');
  expect(options()).not.toContain('broadcom-th5-64x800');
  expect(picker.value).toBe('generic-roce-400');
  fireEvent.change(mode,{target:{value:'128 × 400 Gb/s · 51.2 Tb/s'}});
  expect(options()).not.toContain('arista-7060x6-64pe');
  expect(options()).toContain('broadcom-th5-64x800');
  expect(change).not.toHaveBeenCalled();
  fireEvent.change(picker,{target:{value:'broadcom-th5-64x800'}});
  expect(change).toHaveBeenCalledWith('broadcom-th5-64x800');
});

it('retains a saved NVIDIA switch in an AMD hall until the operator changes it',()=>{
  render(<SwitchPicker label="Leaf" amd value="nvidia-sn5600" onChange={vi.fn()} models={scaleOutModels('leaf')}/>);
  expect((screen.getByLabelText('Leaf') as HTMLSelectElement).value).toBe('nvidia-sn5600');
  expect(document.querySelector('option[value="nvidia-sn6600"]')).toBeNull();
  fireEvent.click(screen.getByLabelText('Include NVIDIA switches'));
  expect(document.querySelector('option[value="nvidia-sn6600"]')).toBeTruthy();
});

it('uses the scheduled fabric peer instead of reusing a leaf as a spine',()=>{
  const so=createGpuExampleProject('mi355x',512).network.scaleOut;
  const network={...so,fabric:'drivenets-fse' as const,switchCatalogId:'drivenets-5300r',spineSwitchCatalogId:undefined};
  expect(scaleOutModels('leaf',network.fabric).map(c=>c.id)).toEqual(['drivenets-5300r']);
  expect(scaleOutModels('spine',network.fabric).map(c=>c.id)).toEqual(['drivenets-9300f']);
  render(<SpinePicker network={network} onChange={vi.fn()}/>);
  expect(screen.getByRole('combobox').textContent).toContain('9300F');
  expect(document.querySelector('[data-switch-profile]')?.textContent).toContain('Ramon3');
  expect(scaleOutModels('spine','roce-generic-800').some(c=>c.switch!.fabricPorts)).toBe(false);
});

it('retains RoCE on a dual-profile TH5 and clears a stale 200G spine after a rate change',()=>{
  const project=createGpuExampleProject('mi355x',512);
  const unit=scalableUnitDraft(project,project.halls[0].id);
  unit.network.switchCatalogId='broadcom-th5-64x800';
  expect(scaleOutModels('leaf','roce-generic-400').some(c=>c.id===unit.network.switchCatalogId)).toBe(true);
  expect(scalableUnitFabric(project,unit).fabric).toBe('roce-generic-400');
  const network={...project.network.scaleOut,fabric:'roce-generic-800' as const,
    switchCatalogId:'generic-th6-512x200',spineSwitchCatalogId:'generic-ai-spine-2304x200'};
  expect(selectLeaf(network,'generic-roce-800').spineSwitchCatalogId).toBeUndefined();
  expect(selectLeaf(network,network.switchCatalogId).spineSwitchCatalogId).toBe(network.spineSwitchCatalogId);
});
