// @vitest-environment happy-dom
import {afterEach,beforeAll,beforeEach,expect,it,vi} from 'vitest';
import {act,cleanup,fireEvent,render} from '@testing-library/react';
import {analyzeProject,createReferenceProject,type Project,type ProjectAnalysis} from '../../../packages/core/src/index.ts';
import {CableSizingPanel} from '../src/panels/CableSizingPanel.tsx';
import {useApp,storeHooks} from '../src/store/appStore.ts';
import {useCollab} from '../src/app/collab.ts';
let original:Project,analysis:ProjectAnalysis;
beforeAll(()=>{original=createReferenceProject({pods:1,racksPerRow:1,calibrate:false}).project;analysis=analyzeProject(original);});
beforeEach(()=>{
  vi.useFakeTimers();storeHooks.beforeEdit=undefined;
  useApp.setState({project:structuredClone(original),hallId:original.halls[0].id,analysis,past:[],future:[],dirty:false,uiLocale:'en',serverOnline:false,previewProject:null});
  useCollab.setState({lock:null,mine:false});
});
afterEach(()=>{cleanup();vi.clearAllTimers();vi.useRealTimers();storeHooks.beforeEdit=undefined;});
function Host(){const project=useApp(s=>s.project);return <CableSizingPanel project={project} analysis={analysis}/>;}
const query=(container:HTMLElement,selector:string)=>container.querySelector(selector) as HTMLInputElement;

it('previews capacity without editing the project, saves one undoable setting, survives JSON reload and restores defaults',()=>{
  const {container}=render(<Host/>),before=useApp.getState().project;
  const cell=[...container.querySelectorAll<HTMLElement>('[data-sizing-fill]')].find(e=>Number(e.dataset.value)>0)!;
  const id=cell.dataset.sizingFill!,initial=Number(cell.dataset.value),field=query(container,'[data-sizing-field="trayDepthMm"]');
  fireEvent.change(field,{target:{value:'100'}});
  expect(Number(query(container,`[data-sizing-fill="${id}"]`).dataset.value)).toBeCloseTo(initial/2,8);
  expect(useApp.getState().project).toBe(before);expect(useApp.getState().past).toHaveLength(0);
  fireEvent.click(query(container,'[data-sizing-apply]'));
  expect(useApp.getState().project.cablePlanning?.trayDepthMm).toBe(100);expect(useApp.getState().past).toHaveLength(1);
  expect(useApp.getState().project.trays).toEqual(before.trays);
  act(()=>useApp.getState().undo());expect(field.value).toBe('50');expect(useApp.getState().project.cablePlanning).toBeUndefined();
  fireEvent.change(field,{target:{value:'100'}});fireEvent.click(query(container,'[data-sizing-apply]'));
  const saved=JSON.parse(JSON.stringify(useApp.getState().project));
  act(()=>useApp.setState({project:saved,past:[],future:[]}));expect(field.value).toBe('100');
  fireEvent.click(query(container,'[data-sizing-reset]'));
  expect(useApp.getState().project.cablePlanning).toBeUndefined();expect(field.value).toBe('50');
});

it('retains invalid diameter controls so the user can correct them, and respects read-only collaboration',()=>{
  const {container}=render(<Host/>),input=query(container,'[data-sizing-diameter]'),type=input.dataset.sizingDiameter!;
  fireEvent.change(input,{target:{value:'0'}});
  expect(query(container,'[data-sizing-apply]').disabled).toBe(true);expect(container.querySelector('[role="alert"]')).not.toBeNull();
  const retained=query(container,`[data-sizing-diameter="${type}"]`);expect(retained).not.toBeNull();
  fireEvent.change(retained,{target:{value:'3.2'}});
  expect(query(container,'[data-sizing-apply]').disabled).toBe(false);
  act(()=>{useApp.setState({serverOnline:true});useCollab.setState({mine:false,lock:{holder:'other'} as never});});
  expect((container.querySelector('[data-sizing-settings]') as HTMLFieldSetElement).disabled).toBe(true);
  expect(useApp.getState().project.cablePlanning).toBeUndefined();
});

it('stores a tray-specific section separately from nominal tray geometry',()=>{
  const {container}=render(<Host/>),before=useApp.getState().project;
  const cell=[...container.querySelectorAll<HTMLElement>('[data-sizing-fill]')].find(e=>Number(e.dataset.value)>0)!;
  const id=cell.dataset.sizingFill!,initial=Number(cell.dataset.value),nominal=before.trays!.find(t=>t.id===id)!.widthM*1000;
  fireEvent.change(query(container,`[data-sizing-tray="${id}"][data-sizing-dimension="innerWidthMm"]`),{target:{value:'600'}});
  expect(Number(query(container,`[data-sizing-fill="${id}"]`).dataset.value)).toBeCloseTo(initial*(nominal-10)/600,8);
  fireEvent.click(query(container,'[data-sizing-apply]'));
  expect(useApp.getState().project.cablePlanning?.trayOverrides?.[id].innerWidthMm).toBe(600);
  expect(useApp.getState().project.trays).toEqual(before.trays);
});

it('imports the physical map into this project, preserves the last valid map on failure and supports undo', async () => {
  useApp.setState({bootStatus: 'ready', projectLoading: null});
  const {container} = render(<Host/>);
  const details = container.querySelector<HTMLDetailsElement>('[data-physical-map]')!;
  act(() => { details.open = true; fireEvent(details, new Event('toggle')); });
  const input = query(container, '[data-physical-map] input[type="file"]');
  const saved = {schema: 'aidc.cable-physical-map/1', positions: [], breakouts: []};
  const upload = async (value: unknown) => {
    const file = new File([JSON.stringify(value)], 'map.json', {type: 'application/json'});
    await act(async () => {fireEvent.change(input, {target: {files: [file]}}); await file.text();});
  };
  await upload({...saved, forProject: original.id, candidates: {positions: [{}]}});
  expect(useApp.getState().project.cablePhysicalMap).toEqual(saved);
  await upload({...saved, forProject: 'another-project'});
  expect(details.querySelector('[role="alert"]')).not.toBeNull();
  await upload({...saved, breakouts: [{source: ''}]});
  expect(useApp.getState().past).toHaveLength(1);
  act(() => useApp.getState().undo());
  expect(useApp.getState().project.cablePhysicalMap).toBeUndefined();
});
