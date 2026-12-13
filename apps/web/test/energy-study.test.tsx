// @vitest-environment happy-dom
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {analyzeProject,type EnergyResult} from '@aidc/core';
import {useApp} from '../src/store/appStore.ts';
import {useEnergy} from '../src/app/energy.ts';
import {useHydraulics} from '../src/app/hydraulics.ts';
const initial=useApp.getState(),analysis=analyzeProject(initial.project);
class FakeWorker {static tasks:FakeWorker[]=[];onmessage:((e:{data:any})=>void)|null=null;onerror=null;message:any;terminate=vi.fn();constructor(){FakeWorker.tasks.push(this);}postMessage(message:unknown){this.message=message;}}
const result=()=>({sourceProjectId:initial.project.id,selected:{index:0,hydraulics:[{hallId:initial.hallId}]},samples:Array.from({length:24},(_,hour)=>({hour,loadPct:80,outdoorC:30}))}) as unknown as EnergyResult;
beforeEach(()=>{vi.stubGlobal('Worker',FakeWorker);FakeWorker.tasks=[];useApp.setState({...initial,analysis,analysisPending:false,bootStatus:'ready',serverOnline:false,dirty:false});useEnergy.getState().cancel();useHydraulics.getState().cancel();});
afterEach(()=>{useEnergy.getState().cancel();useHydraulics.getState().cancel();useApp.setState(initial);vi.unstubAllGlobals();vi.restoreAllMocks();});
it('sends compact network demand and rejects late completion after design changes',()=>{
 useEnergy.getState().run();const worker=FakeWorker.tasks.at(-1)!;expect(worker.message.network).toHaveProperty('kwByHall');expect(worker.message).not.toHaveProperty('analysis');
 worker.onmessage?.({data:{kind:'progress',completed:6,total:24}});expect(useEnergy.getState().progress).toBe(.25);
 useApp.setState({project:{...initial.project,name:'updated'}});expect(worker.terminate).toHaveBeenCalled();expect(useEnergy.getState().status).toBe('stale');
 worker.onmessage?.({data:{kind:'done',result:result(),elapsedMs:1}});expect(useEnergy.getState().result).toBeNull();
});
it('keeps the latest hour when old selections finish late, including a return to a cached hour',()=>{
 useEnergy.getState().run();const worker=FakeWorker.tasks.at(-1)!;worker.onmessage?.({data:{kind:'done',result:result(),elapsedMs:1}});
 useEnergy.getState().select(13);const first={...worker.message};useEnergy.getState().select(18);const second={...worker.message};
 worker.onmessage?.({data:{kind:'selected',index:13,request:first.request,hydraulics:[]}});expect(useEnergy.getState().index).toBe(18);expect(useEnergy.getState().selecting).toBe(true);
 useEnergy.getState().select(0);worker.onmessage?.({data:{kind:'selected',index:18,request:second.request,hydraulics:[]}});
 expect(useEnergy.getState().index).toBe(0);expect(useEnergy.getState().result!.selected.index).toBe(0);expect(useEnergy.getState().selecting).toBe(false);
});
it('invalidates a completed result on library changes and prevents cancelled progress from returning',()=>{
 useEnergy.getState().run();const worker=FakeWorker.tasks.at(-1)!;worker.onmessage?.({data:{kind:'done',result:result(),elapsedMs:1}});
 useApp.setState({libraryVersion:initial.libraryVersion+1});expect(useEnergy.getState().status).toBe('stale');
 useEnergy.getState().cancel();worker.onmessage?.({data:{kind:'progress',completed:20,total:24}});expect(useEnergy.getState().status).toBe('idle');expect(useEnergy.getState().result).toBeNull();
});
it('adopts the selected energy result for 3D and cancels a conflicting standalone hydraulic job',()=>{
 const open=vi.fn();useApp.setState({openAnalysis3D:open});useHydraulics.getState().run();const old=FakeWorker.tasks.at(-1)!;
 useEnergy.getState().run();const worker=FakeWorker.tasks.at(-1)!;worker.onmessage?.({data:{kind:'done',result:result(),elapsedMs:1}});useEnergy.getState().show3D();
 expect(old.terminate).toHaveBeenCalled();expect(open).toHaveBeenCalled();expect(useHydraulics.getState().origin).toEqual({hour:0,loadPct:80,outdoorC:30});
 old.onmessage?.({data:{result:{wrong:true},elapsedMs:1}});expect(useHydraulics.getState().result).not.toHaveProperty('wrong');
});
it('a CFD snapshot or the document language stored into the project keeps the study; a design edit still ends it',()=>{
 useEnergy.getState().run();const running=FakeWorker.tasks.at(-1)!;expect(useEnergy.getState().status).toBe('running');
 // a study in flight survives the records
 useApp.getState().update((d)=>{d.thermalSnapshots=[...(d.thermalSnapshots??[]),{hallId:initial.hallId} as never];},{history:false});
 expect(running.terminate).not.toHaveBeenCalled();expect(useEnergy.getState().status).toBe('running');
 useApp.getState().update((d)=>{d.locale='ko';},{history:false});
 expect(running.terminate).not.toHaveBeenCalled();expect(useEnergy.getState().status).toBe('running');
 // … and so does its result
 running.onmessage?.({data:{kind:'done',result:result(),elapsedMs:1}});expect(useEnergy.getState().status).toBe('done');
 const open=vi.fn();useApp.setState({openAnalysis3D:open});
 useApp.getState().update((d)=>{d.thermalSnapshots=[...(d.thermalSnapshots??[]),{hallId:initial.hallId} as never];},{history:false});
 expect(useEnergy.getState().status).toBe('done');
 useEnergy.getState().show3D();expect(open).toHaveBeenCalledTimes(1);
 useApp.getState().update((d)=>{d.name='edited after the study';});
 expect(useEnergy.getState().status).toBe('stale');
});
