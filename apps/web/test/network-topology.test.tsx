// @vitest-environment happy-dom
import {afterEach,expect,it} from 'vitest';
import {cleanup,fireEvent,render,screen} from '@testing-library/react';
import {
  defaultTrainingWorkload,analyzeProject,autoSizeHall,buildCableSchedule,buildExperimentGraph,buildSwitchUnits,
  createGpuExampleProject,saveScalableUnit,scalableUnitDraft,scalableUnitLayout,tagScalableUnits,
} from '@aidc/core';
import {ConnectivityStudy} from '../src/panels/ConnectivityStudy.tsx';
import {useApp} from '../src/store/appStore.ts';

const initial=useApp.getState();
afterEach(()=>{cleanup();useApp.setState(initial);});

function mi355xStudy(count:number) {
  const project=createGpuExampleProject('mi355x',512);
  const hallId=project.halls[0].id;
  const unit={...scalableUnitDraft(project,hallId),count};
  const layout=scalableUnitLayout(project,unit);
  saveScalableUnit(project,unit);
  const result=autoSizeHall(project,hallId,{
    ...layout,templateId:unit.templateId,autoSize:true,rightSize:true,budgets:'fit',marginM:1,podsPerWave:2,
    crahStrategy:'perimeter',crahWalls:'auto',crahCatalogId:project.cooling.crahCatalogId,servicesZone:'row-ends',
    reserveServicePositions:false,grid:{auto:false,orientation:'x',columns:Math.ceil(Math.sqrt(count))},
  });
  expect(result.ok).toBe(true);
  tagScalableUnits(project,hallId);
  const analysis=analyzeProject(project);
  const graph=buildExperimentGraph(buildCableSchedule(project,analysis).filter(l=>l.fabricKey==='scale-out'),
    buildSwitchUnits(project,analysis),project.equipment);
  return {project,analysis,hallId,graph};
}

it('drills into a 2 SU cable schedule, removes a spine or a port, and restores the plan',()=>{
  useApp.setState({uiLocale:'en'});
  const {project,analysis,graph,hallId}=mi355xStudy(2);
  expect(graph.nodes).toHaveLength(170);
  expect(graph.links).toHaveLength(2240);
  const before=JSON.stringify(project);
  render(<ConnectivityStudy project={project} analysis={analysis} hallId={hallId} graph={graph} fabric="scale-out"
    setFabric={()=>{}} canInspect={false}/>);
  const click=(selector:string)=>fireEvent.click(document.querySelector(selector)!);
  const status=()=>screen.getByRole('status').textContent;
  click('[data-network-expand]');
  expect(screen.queryByText('Fail device')).toBeNull();
  expect(screen.getByText('Pod 01 · SU 1 · Hosts',{selector:'b'})).toBeTruthy();
  expect(document.querySelectorAll('[data-net-rail]')).toHaveLength(9);
  for(let rail=0;rail<8;rail++){
    click('[data-net-rail="'+rail+'"]');
    const balanced=[...document.querySelectorAll('.net-distribution strong')].map(el=>el.textContent);
    expect(balanced).toEqual(['32 · 32','32 · 32']);
    expect(document.querySelectorAll('.net-ports .net-peer')).toHaveLength(1);
  }
  click('[data-net-rail="0"]');
  expect(document.querySelector('.net-layers')?.textContent).toContain('60.8 Tb/s');
  click('.net-peer');
  expect([...document.querySelectorAll('.net-member-count')].map(el=>el.textContent)).toEqual(['32 hosts','32 hosts']);
  click('[data-net-ports="hosts"]');
  expect(document.querySelectorAll('.net-peer')).toHaveLength(32);
  click('[data-net-ports="uplinks"]');
  expect(document.querySelectorAll('.net-peer')).toHaveLength(38);
  click('[data-net-ports="uplinks"]');
  expect(document.querySelectorAll('.net-peer')).toHaveLength(70);
  click('[data-net-mode="workload"]');
  expect(document.querySelector('[data-net-sample]')).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Simulation time'),{target:{value:'42'}});
  click('[data-net-swap]');
  const model=screen.getByLabelText('Replacement switch');
  expect(model.querySelector('[value="drivenets-2500s"]')).toBeNull();
  expect(model.querySelector('[value="nvidia-qm9700"]')).toBeNull();
  fireEvent.change(model,{target:{value:'broadcom-th5-64x800'}});
  expect(document.querySelector('[data-switch-profile]')?.textContent).toContain('64 cages × 2 logical ports');
  expect(document.querySelector('[data-net-stage]')).toBeTruthy();
  fireEvent.change(model,{target:{value:'switch-eth-13t-32x400'}});
  expect(document.querySelector('[data-net-stage]')).toBeNull();
  expect(model.querySelector('[value="nvidia-sn5600-128x400"]')).toBeNull();
  fireEvent.click(screen.getByLabelText('Include NVIDIA switches'));
  fireEvent.change(model,{target:{value:'nvidia-sn5600-128x400'}});
  click('[data-net-stage]');
  expect(document.querySelector('.net-layers')?.textContent).toContain('45.6 Tb/s');
  expect(document.querySelector('[data-net-rail="0"]')?.textContent).toContain('114 / 152');
  expect(document.querySelector('[data-net-rail="0"]')?.textContent).toContain('96 / 128');
  expect(document.querySelector('[data-net-ports="hosts"] b')?.textContent).toBe('0 / 32');
  expect(document.querySelector('[data-net-ports="uplinks"] b')?.textContent).toBe('0 / 38');
  for(let rail=1;rail<8;rail++){
    expect(document.querySelector('[data-net-rail="'+rail+'"]')?.textContent).toContain('128 / 128 · 152 / 152');
  }
  click('[data-net-rail="all"]');
  expect(document.querySelector('.net-layers')?.textContent).toContain('471.2 Tb/s');
  click('[data-net-rail="0"]');
  expect(document.querySelector('[data-net-sample]')?.getAttribute('data-net-sample')).toBe('42');
  click('[data-net-stage]');
  expect(document.querySelector('.net-layers')?.textContent).toContain('60.8 Tb/s');
  expect(document.querySelector('.net-spec')?.textContent).toContain('SN5600');
  expect(document.querySelector('[data-net-ports="hosts"] b')?.textContent).toBe('32 / 32');
  click('[data-net-rail="all"]');
  fireEvent.click(screen.getByRole('button',{name:'Path test'}));
  expect(screen.getByRole('dialog')).toBeTruthy();
  expect(document.querySelectorAll('[data-network-group="endpoint"]')).toHaveLength(2);
  expect(status()).toContain('486.4 Tb/s');
  click('[data-network-fail]');
  expect(status()).toContain('Alternate path');
  expect(status()).toContain('437.6 Tb/s');
  fireEvent.change(screen.getByLabelText('Group by'),{target:{value:'rack'}});
  expect(document.querySelector('[data-network-focus]')?.getAttribute('aria-pressed')).toBe('true');
  expect(status()).toContain('437.6 Tb/s');
  click('[data-network-restore]');
  click('.net-ports .net-active [data-network-fail-link]');
  expect(status()).toContain('486 Tb/s');
  click('[data-network-restore]');
  click('[data-network-group="endpoint"]');
  click('[data-network-fail]');
  expect(status()).toContain('Disconnected');
  click('[data-network-restore]');
  expect(status()).toContain('Connected');
  expect(JSON.stringify(project)).toBe(before);
});


it('preserves the selected SU and isolates an existing device or cable fault across rail filters',()=>{
  useApp.setState({uiLocale:'en'});
  render(<ConnectivityStudy {...mi355xStudy(2)} fabric="scale-out" setFabric={()=>{}} canInspect={false}/>);
  const click=(selector:string)=>fireEvent.click(document.querySelector(selector)!);
  const areas=screen.getByLabelText('Pod and SU') as HTMLSelectElement;
  const rail0=()=>document.querySelector('[data-net-rail="0"]')?.textContent;
  const status=()=>screen.getByRole('status').textContent;
  fireEvent.change(areas,{target:{value:areas.options[2].value}});
  click('[data-net-rail="0"]');
  click('.net-node[data-network-group="leaf"]');
  click('[data-net-rail="7"]');
  expect(areas.selectedIndex).toBe(2);
  expect(document.querySelectorAll('[data-network-group="endpoint"]')).toHaveLength(1);
  expect(document.querySelector('.net-device')?.textContent).toContain('SU02-');
  expect(document.querySelector('.net-spec')?.textContent).toContain('Rail 7');
  fireEvent.change(areas,{target:{value:''}});
  click('[data-net-rail="0"]');
  click('[data-net-mode="test"]');
  click('.net-node[data-network-group="leaf"]');
  click('[data-network-fail]');
  expect(status()).toContain('45.6 Tb/s');
  click('[data-net-rail="1"]');
  expect(rail0()).toContain('96 / 128 · 114 / 152');
  expect(status()).toContain('60.8 Tb/s');
  expect(status()).toContain('Path unchanged');
  click('[data-net-rail="0"]');
  expect(status()).toContain('45.6 Tb/s');
  click('[data-network-restore]');
  click('[data-network-fail-link]');
  const duringCut=rail0();
  click('[data-net-rail="1"]');
  expect(rail0()).toBe(duringCut);
  expect(status()).toContain('Path unchanged');
  click('[data-net-rail="0"]');
  expect(document.querySelector('.net-failures')?.textContent).toContain('Links offline · 1');
  click('[data-network-restore]');
  expect(rail0()).toContain('128 / 128 · 152 / 152');
});

it('separates the eight Helios planes and follows a shared leaf to both physical pods',()=>{
  useApp.setState({uiLocale:'en'});
  const project=createGpuExampleProject('helios-mi455x',1008);
  const analysis=analyzeProject(project);
  const graph=buildExperimentGraph(buildCableSchedule(project,analysis).filter(l=>l.fabricKey==='scale-out'),
    buildSwitchUnits(project,analysis),project.equipment);
  render(<ConnectivityStudy project={project} analysis={analysis} hallId={project.halls[0].id}
    graph={graph} fabric="scale-out" setFabric={()=>{}} canInspect={false}/>);
  const click=(selector:string)=>fireEvent.click(document.querySelector(selector)!);
  expect(document.querySelectorAll('[data-net-plane]')).toHaveLength(9);
  expect(document.querySelectorAll('[data-net-rail]')).toHaveLength(0);
  for(const plane of [1,2,8]) {
    click('[data-net-plane="'+plane+'"]');
    expect(document.querySelectorAll('[data-net-rail]')).toHaveLength(5);
    expect(document.querySelector('.net-layers')?.textContent).toContain('204.8 Tb/s');
    click('[data-net-rail="0"]');
    expect(document.querySelectorAll('[data-network-group="endpoint"]')).toHaveLength(2);
    expect(document.querySelectorAll('[data-network-group="leaf"]')).toHaveLength(1);
    click('.net-node[data-network-group="leaf"]');
    expect(document.querySelector('.net-spec')?.textContent).toContain('Plane '+plane);
    expect(document.querySelector('[data-net-ports="hosts"] b')?.textContent).toBe('252 / 252');
    expect(document.querySelector('[data-net-ports="uplinks"] b')?.textContent).toBe('256 / 256');
    expect(document.querySelector('.net-layers')?.textContent).toContain('51.2 Tb/s');
  }
  click('[data-net-plane="all"]');
  expect(document.querySelectorAll('[data-net-rail]')).toHaveLength(0);
});

it('keeps the backbone and labels visible while paging through 16 SUs and focusing the last rack',()=>{
  useApp.setState({uiLocale:'en'});
  const {project,analysis,graph,hallId}=mi355xStudy(16);
  expect(graph.nodes.length).toBeGreaterThan(1500);
  render(<ConnectivityStudy project={project} analysis={analysis} hallId={hallId} graph={graph} fabric="scale-out"
    setFabric={()=>{}} canInspect={false}/>);
  const click=(selector:string)=>fireEvent.click(document.querySelector(selector)!);
  const visited=new Set<string>();
  for(let i=0;i<4;i++) {
    if(i)click('[data-net-forward]');
    expect(document.querySelectorAll('[data-network-group="core"]')).toHaveLength(1);
    expect(document.querySelectorAll('[data-network-group="spine"]')).toHaveLength(1);
    expect(document.querySelectorAll('.net-plot svg text')).toHaveLength(9);
    expect(document.querySelectorAll('[data-network-group="endpoint"]')).toHaveLength(4);
    document.querySelectorAll('[data-network-group="endpoint"] b').forEach(e=>visited.add(e.textContent!));
  }
  expect(visited.size).toBe(16);
  expect(document.querySelector('[data-net-forward]')?.hasAttribute('disabled')).toBe(true);
  click('[data-net-rail="7"]');
  expect(document.querySelector('.net-navigate [aria-current]')?.textContent).toContain('13–16');
  expect(document.querySelectorAll('.net-distribution strong')).toHaveLength(4);
  click('[data-net-back]');
  expect(document.querySelector('.net-navigate [aria-current]')?.textContent).toContain('9–12');
  click('[data-net-window="3"]');
  click('.net-node[data-network-group="leaf"]');
  click('[data-net-mode="workload"]');
  click('[data-net-swap]');
  click('[data-net-stage]');
  click('[data-net-window="0"]');
  expect(document.querySelector('.net-navigate [aria-current]')?.textContent).toBe('1–4');
  expect(document.querySelector('[data-net-window="3"]')?.textContent).toContain('!');
  expect(document.querySelector('[data-net-window="3"]')?.getAttribute('aria-label')).toContain('SU13-');
  click('[data-net-window="3"]');
  expect(document.querySelector('.net-device')?.textContent).toContain('SU13-');
  expect(document.querySelector('.net-attachments')?.textContent).toContain('0 / 32');
  click('[data-net-stage]');
  expect(document.querySelector('.net-navigate em')).toBeNull();
  click('[data-net-mode="browse"]');
  const areas=screen.getByLabelText('Pod and SU') as HTMLSelectElement;
  fireEvent.change(areas,{target:{value:areas.options[16].value}});
  expect(document.querySelector('.net-navigate')).toBeNull();
  expect(document.querySelector('.net-device')?.textContent).toContain('SU16-');
  expect(document.querySelector('.net-layers .net-summary')?.textContent).toContain('All pods');
  fireEvent.change(screen.getByLabelText('Group by'),{target:{value:'rack'}});
  click('[data-net-forward]');
  expect(document.querySelector('.net-navigate [aria-current]')?.textContent).toContain('5–8');
  expect(document.querySelectorAll('[data-network-group="spine"]')).toHaveLength(1);
});

it('opens real SU wiring, keeps shared ports distinct and traces every rail without another SU leaking in',()=>{
  useApp.setState({uiLocale:'en'});
  const study=mi355xStudy(2);
  const before=JSON.stringify(study.project);
  render(<ConnectivityStudy {...study} fabric="scale-out" setFabric={()=>{}} canInspect={false}/>);
  const first=(selector:string)=>document.querySelector(selector)!;
  const click=(selector:string)=>fireEvent.click(first(selector));
  const count=(selector:string)=>document.querySelectorAll(selector).length;
  const wires=()=>[...document.querySelectorAll('[data-wire-tier]')].reduce((n,path)=>n+path.getAttribute('d')!.split('M').length-1,0);
  const hosts=()=>[...document.querySelectorAll('[data-wire-device="endpoint"]')];
  click('[data-network-expand]');
  const second=document.querySelectorAll('[data-network-group="endpoint"]')[1];
  fireEvent.click(second);
  expect(count('[data-net-wiring]')).toBe(0);
  fireEvent.dblClick(second);
  expect(first('.wire-heading').textContent).toContain('Pod 02 · SU 2');
  expect(wires()).toBe(1120);
  expect(hosts()).toHaveLength(64);
  expect(hosts().every(n=>n.getAttribute('title')!.startsWith('SU02-'))).toBe(true);
  expect(count('[data-wire-device="leaf"]')).toBe(16);
  expect(count('[data-wire-device="spine"]')).toBe(10);
  expect(first('.wire-bank b').textContent).toContain('SU01-A-SPN01 · Shared · Pod 01 · SU 1 / Pod 02 · SU 2');
  click('[data-wire-device="spine"]');
  expect(count('[data-wire-port]')).toBe(128);
  expect(count('[data-wire-port][data-state="outside"]')).toBeGreaterThan(0);
  expect(count('[data-wire-port][data-state="unused"]')).toBeGreaterThan(0);
  expect(count('.net-peer')).toBe(count('[data-wire-port][data-state="downstream"]'));
  expect(document.querySelector('.net-ports')?.textContent).not.toContain('SU01-A-NET');
  click('[data-wire-device="leaf"]');
  expect(count('[data-wire-port][data-state="downstream"]')).toBe(32);
  expect(count('[data-wire-port][data-state="upstream"]')).toBe(38);
  expect(count('[data-wire-port][data-state="unused"]')).toBe(58);
  click('[data-wire-port="P1"]');
  expect(first('.wire-links').textContent).toContain('P1 ↔ SU02-');
  expect(first('.wire-trace').getAttribute('d')!.split('M')).toHaveLength(2);
  expect(count('[data-peer="true"]')).toBe(1);
  click('.wire-links button');
  expect(first('[data-wire-device][aria-pressed=true]').getAttribute('data-wire-device')).toBe('endpoint');
  for(let i=0;i<8;i++){
    click('[data-net-rail="'+i+'"]');
    expect(count('[data-wire-device="leaf"]')).toBe(2);
    expect(wires()).toBe(140);
    expect(first('[data-wire-device="leaf"]').getAttribute('title')).toContain('Rail '+i);
    expect(hosts().every(n=>n.getAttribute('title')!.startsWith('SU02-'))).toBe(true);
  }
  click('[data-net-rail="all"]');
  expect(wires()).toBe(1120);
  fireEvent.keyDown(document,{key:'Escape'});
  expect(count('[data-net-wiring]')).toBe(0);
  expect(count('[data-network-group="endpoint"]')).toBe(2);
  expect(first('.net-device').textContent).toContain('SU02-');
  click('[data-net-drill]');
  click('[data-net-overview]');
  expect(JSON.stringify(study.project)).toBe(before);
});

it('compares physical paths through the shared spine and keeps port failures in sync with the replay',()=>{
  useApp.setState({uiLocale:'en'});
  render(<ConnectivityStudy {...mi355xStudy(2)} fabric="scale-out" setFabric={()=>{}} canInspect={false}/>);
  const click=(selector:string)=>fireEvent.click(document.querySelector(selector)!);
  const count=(selector:string)=>document.querySelectorAll(selector).length;
  fireEvent.dblClick(document.querySelectorAll('[data-network-group="leaf"]')[1]);
  click('[data-net-rail="0"]');
  click('[data-net-mode="workload"]');
  fireEvent.change(screen.getByLabelText('Simulation time'),{target:{value:'42'}});
  click('[data-net-swap]');
  click('[data-net-stage]');
  expect(count('[data-wire-port][data-state="down"]')).toBe(70);
  expect(count('[data-wire-device="leaf"][data-down=true]')).toBe(1);
  click('[data-net-rail="1"]');
  expect(count('[data-wire-port][data-state="down"]')).toBe(0);
  click('[data-net-rail="0"]');
  expect(count('[data-net-sample="42"]')).toBe(1);
  click('[data-net-stage]');
  expect(count('[data-wire-port][data-state="down"]')).toBe(0);
  click('[data-net-mode="test"]');
  const src=screen.getByLabelText('From') as HTMLSelectElement;
  const dst=screen.getByLabelText('To') as HTMLSelectElement;
  expect(src.selectedOptions[0].textContent).toContain('SU 2');
  expect(dst.selectedOptions[0].textContent).toContain('SU 1');
  expect(count('[data-wire-device]')).toBe(5);
  expect(count('[data-wire-device="spine"]')).toBe(1);
  click('[data-network-fail]');
  expect(screen.getByRole('status').textContent).toContain('Alternate path');
  expect(count('[data-wire-device="spine"]')).toBe(2);
  expect(count('[data-wire-device="spine"][data-down=true]')).toBe(1);
  click('[data-network-restore]');
  click('[data-net-overview]');
  fireEvent.change(dst,{target:{value:src.value}});
  expect(screen.getByRole('status').textContent).toContain('Connected');
  fireEvent.change(src,{target:{value:src.options[0].value}});
  click('[data-net-trace]');
  expect(count('[data-wire-device="spine"]')).toBe(1);
  expect(count('[data-wire-device="leaf"]')).toBe(2);
});

it('replays overlapping cable and NIC outages without changing clock, other rails or saved workloads',()=>{
  useApp.setState({uiLocale:'en'});
  const study=mi355xStudy(2);
  study.project.workloads=[defaultTrainingWorkload('train')];
  study.analysis=analyzeProject(study.project);
  const before=JSON.stringify(study.project);
  render(<ConnectivityStudy {...study} fabric="scale-out" setFabric={()=>{}} canInspect={false}/>);
  const click=(selector:string)=>fireEvent.click(document.querySelector(selector)!);
  const text=(selector:string)=>document.querySelector(selector)!.textContent!;
  const estimate=()=>text('[data-net-estimate]');
  click('[data-net-mode="workload"]');
  const seek=(time:number)=>fireEvent.change(screen.getByLabelText('Simulation time'),{target:{value:String(time)}});
  const healthy=estimate();
  const r0='[data-net-rail="0"]',r1='[data-net-rail="1"]';
  expect(text(r0)).toContain('51.2 Tb/s');
  seek(40);
  click('[data-net-play]');
  click('[data-net-fault="cable"]');
  expect(screen.getByText('Pause')).toBeTruthy();
  expect(document.querySelector('[data-net-sample="40"]')).toBeTruthy();
  const degraded=estimate();
  expect(degraded).toContain('87.5%');
  expect(text(r0)).toContain('50.8 Tb/s');
  expect(text(r1)).toContain('51.2 Tb/s');
  seek(54);
  click('[data-net-fault="nic"]');
  expect(document.querySelectorAll('[data-net-repair]')).toHaveLength(2);
  expect(estimate()).toEqual(degraded);
  click(r1);
  seek(80);
  click('[data-net-repair]');
  expect(estimate()).toEqual(degraded);
  expect(text(r0)).toContain('127 / 128');
  click('[data-net-repair]');
  expect(text(r0)).toContain('128 / 128');
  expect(estimate()).toContain(healthy);
  seek(52);
  expect(estimate()).toEqual(degraded);
  click('[data-net-clear]');
  expect(estimate()).toEqual(healthy);
  expect(JSON.stringify(study.project)).toEqual(before);
});

it('keeps the traffic paths mounted between quiet and busy samples in the overview and SU wiring',()=>{
  useApp.setState({uiLocale:'en'});
  const study=mi355xStudy(2);
  const trace=study.analysis.network.traffic!.trafficTrace!;
  for(const [t,value] of [[0,0],[40,120]]) {
    trace[t]={...trace[t],leafGBps:value,spineGBps:value};
  }
  render(<ConnectivityStudy {...study} fabric="scale-out" setFabric={()=>{}} canInspect={false}/>);
  const click=(selector:string)=>fireEvent.click(document.querySelector(selector)!);
  const seek=(value:number)=>fireEvent.change(screen.getByLabelText('Simulation time'),{target:{value:String(value)}});
  click('[data-net-mode="workload"]');
  fireEvent.change(screen.getByLabelText('Playback speed'),{target:{value:'30'}});
  const paths=()=>Array.from(document.querySelectorAll<SVGPathElement>('.net-flow'));
  for(const detail of [false,true]){
    if(detail)fireEvent.dblClick(document.querySelector('[data-network-group="endpoint"]')!);
    seek(0);
    const idle=paths();
    expect(idle.length).toBeGreaterThan(0);
    expect(idle.every(p=>p.style.opacity==='0')).toBe(true);
    seek(40);
    expect(paths().length).toBe(idle.length);
    expect(paths().every((p,i)=>p===idle[i]&&Number(p.style.opacity)>0)).toBe(true);
    click('[data-net-play]');
    expect(document.querySelector('.net-demand')!.textContent).toContain('30 s avg');
    click('[data-net-play]');
    expect(document.querySelector('.net-demand')!.textContent).not.toContain('avg');
  }
});

it('stalls a running job for one server and preserves an overlapping NIC fault after repair',()=>{
  useApp.setState({uiLocale:'en'});
  const study=mi355xStudy(2);
  study.project.workloads=[defaultTrainingWorkload('train')];
  study.analysis=analyzeProject(study.project);
  const before=JSON.stringify(study.project);
  render(<ConnectivityStudy {...study} fabric="scale-out" setFabric={()=>{}} canInspect={false}/>);
  const click=(selector:string)=>fireEvent.click(document.querySelector(selector)!);
  const text=(selector:string)=>document.querySelector(selector)!.textContent!;
  const seek=(time:number)=>fireEvent.change(screen.getByLabelText('Simulation time'),{target:{value:String(time)}});
  click('[data-net-mode="workload"]');
  const server='[data-net-fault="server"]';
  const baseline=text('[data-net-available]');
  seek(20);
  click('[data-net-play]');
  click(server);
  expect(screen.getByText('Pause')).toBeTruthy();
  expect(text('[data-net-estimate]')).toContain('Stalled');
  expect(text('[data-net-available]')).not.toEqual(baseline);
  for(let i=0;i<8;i++)expect(text('[data-net-rail="'+i+'"]')).toContain('127 / 128');
  seek(30);
  click('[data-net-fault="nic"]');
  seek(40);
  click(server);
  expect(text('[data-net-estimate]')).toContain('87.5%');
  expect(text('[data-net-available]')).toEqual(baseline);
  seek(50);
  click('[data-net-repair]');
  expect(text('[data-net-estimate]')).not.toContain('87.5%');
  seek(29);
  expect(text('[data-net-estimate]')).toContain('Stalled');
  seek(19);
  expect(text('[data-net-available]')).toEqual(baseline);
  expect(JSON.stringify(study.project)).toBe(before);
});
