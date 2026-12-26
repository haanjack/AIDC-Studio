// @vitest-environment happy-dom
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import { act } from '@testing-library/react';
import {useApp} from '../src/store/appStore.ts';
import {useHydraulics} from '../src/app/hydraulics.ts';
import {duplicateHall} from '@aidc/core';
const initial=useApp.getState();
class FakeWorker {
 static tasks:FakeWorker[]=[];onmessage:((event:{data:any})=>void)|null=null;onerror=null;message:any;terminate=vi.fn();
 constructor(){FakeWorker.tasks.push(this);}postMessage(message:unknown){this.message=message;}
}
beforeEach(()=>{vi.stubGlobal('Worker',FakeWorker);FakeWorker.tasks=[];useApp.setState({...initial,bootStatus:'ready',serverOnline:false,dirty:false});useHydraulics.getState().cancel();});
afterEach(()=>{useHydraulics.getState().cancel();useApp.setState(initial);vi.unstubAllGlobals();vi.restoreAllMocks();});
it('ignores a completed worker from an earlier design and hides its overlay',()=>{
 useHydraulics.getState().run();const worker=FakeWorker.tasks.at(-1)!;
 expect(worker.message.project).toBe(initial.project);
 useApp.setState({project:{...initial.project,name:'changed'}});
 expect(worker.terminate).toHaveBeenCalled();expect(useHydraulics.getState().status).toBe('stale');
 worker.onmessage?.({data:{result:{old:true},elapsedMs:10}});expect(useHydraulics.getState().result).toBeNull();expect(useHydraulics.getState().overlay).toBe(false);
});
it('only displays a current result and invalidates it on library changes',()=>{
 const open=vi.fn();useApp.setState({openAnalysis3D:open});useHydraulics.getState().run();const worker=FakeWorker.tasks.at(-1)!;
 worker.onmessage?.({data:{result:{hallId:initial.hallId},elapsedMs:10}});
 expect(useHydraulics.getState().status).toBe('done');useHydraulics.getState().show('pressure');
 expect(open).toHaveBeenCalled();expect(useHydraulics.getState().overlay).toBe(true);expect(useHydraulics.getState().colorMode).toBe('pressure');
 expect(useApp.getState().overlays).toMatchObject({airflow:false,cables:false,powerPaths:false,thermal:{mode:'off'}});
 useApp.setState({libraryVersion:initial.libraryVersion+1});expect(useHydraulics.getState().status).toBe('stale');expect(useHydraulics.getState().overlay).toBe(false);
});
it('cancels superseded work and prevents a cancelled job from returning',()=>{
 useHydraulics.getState().run();const old=FakeWorker.tasks.at(-1)!;useHydraulics.getState().run();const fresh=FakeWorker.tasks.at(-1)!;
 expect(old.terminate).toHaveBeenCalled();old.onmessage?.({data:{result:{old:true}}});expect(useHydraulics.getState().status).toBe('running');
 useHydraulics.getState().cancel();fresh.onmessage?.({data:{result:{old:true}}});expect(useHydraulics.getState().status).toBe('idle');expect(useHydraulics.getState().result).toBeNull();
});
it('keeps a finished study and its overlay when a CFD snapshot is stored into the project',()=>{
 const open=vi.fn();useApp.setState({openAnalysis3D:open});useHydraulics.getState().run();const worker=FakeWorker.tasks.at(-1)!;
 worker.onmessage?.({data:{result:{hallId:initial.hallId},elapsedMs:10}});useHydraulics.getState().show('pressure');
 expect(useHydraulics.getState().overlay).toBe(true);
 useApp.getState().update((d)=>{d.thermalSnapshots=[...(d.thermalSnapshots??[]),{hallId:initial.hallId} as never];},{history:false});
 expect(useHydraulics.getState().status).toBe('done');expect(useHydraulics.getState().overlay).toBe(true);expect(useHydraulics.getState().result).toEqual({hallId:initial.hallId});
 useHydraulics.getState().hide();useHydraulics.getState().show();expect(open).toHaveBeenCalledTimes(2);
 // an in-flight study is not cancelled either, and a design edit still ends the finished one
 useHydraulics.getState().run();const running=FakeWorker.tasks.at(-1)!;
 useApp.getState().update((d)=>{d.locale='ko';},{history:false});
 expect(running.terminate).not.toHaveBeenCalled();expect(useHydraulics.getState().status).toBe('running');
 // … and its result is still taken when it arrives
 running.onmessage?.({data:{result:{hallId:initial.hallId},elapsedMs:10}});expect(useHydraulics.getState().status).toBe('done');
 // a design edit ends a running study
 useHydraulics.getState().run();const last=FakeWorker.tasks.at(-1)!;
 useApp.setState({project:{...useApp.getState().project,name:'edited after the study'}});
 expect(last.terminate).toHaveBeenCalled();expect(useHydraulics.getState().status).toBe('stale');
});
function shownStudy(){
 const open=vi.fn();useApp.setState({openAnalysis3D:open,overlays:{...initial.overlays,labels:true,cables:true,airflow:true,trays:true,containment:true,ceiling:false,thermal:{...initial.overlays.thermal,mode:'slice' as const}}});
 useHydraulics.getState().run();const worker=FakeWorker.tasks.at(-1)!;worker.onmessage?.({data:{result:{hallId:initial.hallId},elapsedMs:10}});
 useHydraulics.getState().show('pressure');
 expect(useApp.getState().overlays).toMatchObject({labels:false,cables:false,airflow:false,trays:false,containment:false,thermal:{mode:'off'}});
 return worker;
}
it('hiding the pipe results gives back the layers the overlay had turned off',()=>{
 shownStudy();
 useHydraulics.getState().show('flow'); // shown again while it is already shown: the layers from before the first time
 useHydraulics.getState().hide();
 expect(useApp.getState().overlays).toMatchObject({labels:true,cables:true,airflow:true,trays:true,containment:true,ceiling:false,thermal:{mode:'slice'}});
 expect(useHydraulics.getState().overlay).toBe(false);
 // a layer the user changed while the results were shown stays as the user left it
 shownStudy();
 // … and one the overlay had left alone is turned on, to a state different from the one before
 useApp.setState({overlays:{...useApp.getState().overlays,cables:true,ceiling:true,thermal:{...useApp.getState().overlays.thermal,mode:'volume' as const}}});
 useHydraulics.getState().show('temperature');
 useHydraulics.getState().hide();
 expect(useApp.getState().overlays).toMatchObject({labels:true,airflow:true,trays:true,cables:true,ceiling:true,thermal:{mode:'volume'}});
});
it('the layers come back as well when the overlay closes because the study was cancelled, went stale, or the hall changed',()=>{
 shownStudy();useHydraulics.getState().cancel();
 expect(useApp.getState().overlays).toMatchObject({labels:true,cables:true,airflow:true,trays:true,thermal:{mode:'slice'}});
 shownStudy();useApp.setState({libraryVersion:useApp.getState().libraryVersion+1});
 expect(useHydraulics.getState().status).toBe('stale');expect(useApp.getState().overlays).toMatchObject({labels:true,cables:true,trays:true});
 shownStudy();useApp.setState({project:{...useApp.getState().project,name:'edited'}});
 expect(useHydraulics.getState().status).toBe('stale');expect(useApp.getState().overlays).toMatchObject({labels:true,cables:true,trays:true});
 shownStudy();
 const two=duplicateHall(useApp.getState().project,useApp.getState().hallId).project;
 useApp.setState({project:two});act(()=>useApp.getState().setHall(two.halls[1].id));
 expect(useApp.getState().overlays).toMatchObject({labels:true,cables:true,trays:true});
 // another project
 shownStudy();
 useApp.setState({project:{...useApp.getState().project,id:'another-project'}});
 expect(useHydraulics.getState().status).toBe('idle');expect(useApp.getState().overlays).toMatchObject({labels:true,cables:true,trays:true,thermal:{mode:'slice'}});
});
