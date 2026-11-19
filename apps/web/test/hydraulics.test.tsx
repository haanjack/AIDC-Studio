// @vitest-environment happy-dom
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {useApp} from '../src/store/appStore.ts';
import {useHydraulics} from '../src/app/hydraulics.ts';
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
