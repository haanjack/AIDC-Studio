// @vitest-environment happy-dom
import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {useApp} from '../src/store/appStore.ts';
import {api} from '../src/app/api.ts';
import {readProjectDraft} from '../src/app/projectDrafts.ts';
import {recordRev} from '../src/app/session.ts';
const initial=useApp.getState();
const project=(id:string)=>({...structuredClone(initial.project),id,name:id,equipment:[]});
const deferred=<T,>()=>{let resolve!:(value:T)=>void;const promise=new Promise<T>(r=>resolve=r);return {promise,resolve};};
beforeEach(()=>useApp.setState({...initial,bootStatus:'ready',serverOnline:false,dirty:false}));
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();useApp.setState(initial);});
it('keeps the last selection when an earlier response arrives late, even if cancellation is ignored',async()=>{
 const a=deferred<ReturnType<typeof project>>(),b=deferred<ReturnType<typeof project>>();
 const get=vi.spyOn(api,'getProject').mockImplementation(id=>id==='a'?a.promise:b.promise);
 const first=useApp.getState().openProject('a');
 expect(useApp.getState().projectLoading?.id).toBe('a');
 expect(useApp.getState().update(p=>{p.name='unwanted edit';})).toBe(false);
 const second=useApp.getState().openProject('b');
 expect(get.mock.calls[0][1]?.aborted).toBe(true);
 b.resolve(project('b'));await second;a.resolve(project('a'));await first;
 expect(useApp.getState().project.id).toBe('b');expect(useApp.getState().projectLoading).toBeNull();
});
it('selecting the current project cancels a pending switch',async()=>{
 const pending=deferred<ReturnType<typeof project>>();vi.spyOn(api,'getProject').mockReturnValue(pending.promise);
 const request=useApp.getState().openProject('a');await useApp.getState().openProject(initial.project.id);
 pending.resolve(project('a'));await request;expect(useApp.getState().project.id).toBe(initial.project.id);
});
it('runs large analyses in a worker and ignores results from a replaced project',()=>{
 class FakeWorker {static tasks:FakeWorker[]=[];onmessage:((event:{data:unknown})=>void)|null=null;onerror=null;message:any;terminate=vi.fn();constructor(){FakeWorker.tasks.push(this);}postMessage(message:unknown){this.message=message;}}
 vi.stubGlobal('Worker',FakeWorker);
 const large={...structuredClone(initial.project),id:'large'};
 large.equipment=Array.from({length:201},(_,i)=>({...initial.project.equipment[0],id:`rack-${i}`}));
 useApp.getState().replaceProject(large);const task=FakeWorker.tasks.at(-1)!;
 expect(useApp.getState().analysisPending).toBe(true);expect(task.message.project.id).toBe('large');
 useApp.getState().replaceProject(project('new'));
 task.onmessage?.({data:{projectId:'large',revision:task.message.revision,analysis:{stale:true}}});
 expect(task.terminate).toHaveBeenCalled();expect(useApp.getState().project.id).toBe('new');expect(useApp.getState().analysis).not.toHaveProperty('stale');
});

it('keeps unsaved edits open if saving before a switch fails',async()=>{
 vi.spyOn(api,'getProject').mockResolvedValue(project('other'));
 const save=vi.fn().mockResolvedValue(undefined);useApp.setState({dirty:true,save});
 const current=useApp.getState().project;await useApp.getState().openProject('other');
 expect(save).toHaveBeenCalled();expect(useApp.getState().project).toBe(current);
 expect(useApp.getState().dirty).toBe(true);expect(useApp.getState().projectLoading).toBeNull();
});

it('selecting the open project cancels a pending switch',async()=>{
 const pending=deferred<ReturnType<typeof project>>();vi.spyOn(api,'getProject').mockReturnValue(pending.promise);
 const original=useApp.getState().project;const request=useApp.getState().openProject('delayed');
 await useApp.getState().openProject(original.id);pending.resolve(project('delayed'));await request;
 expect(useApp.getState().project).toBe(original);expect(useApp.getState().projectLoading).toBeNull();
});
it('does not mark a later edit saved when an older save completes',async()=>{
 const pending=deferred<ReturnType<typeof project>>();vi.spyOn(api,'saveProject').mockReturnValue(pending.promise);
 useApp.setState({serverOnline:true,dirty:true});const original=useApp.getState().project;const save=useApp.getState().save();
 const edited={...original,name:'edited after save started'};useApp.setState({project:edited,dirty:true});
 pending.resolve(original);await save;expect(useApp.getState().dirty).toBe(true);expect(useApp.getState().project).toBe(edited);
});

it('restores a browser draft after a failed save and retries against its original server revision', async () => {
 const original = project('draft-retry');
 const edited = { ...original, name: 'Recovered from the browser', updatedAt: '2026-11-23T01:01:00Z' };
 const remote = { ...original, updatedAt: '2026-11-23T01:02:00Z' };
 recordRev(original);
 useApp.setState({ project: edited, serverOnline: true, dirty: true });
 const save = vi.spyOn(api, 'saveProject').mockRejectedValueOnce(new Error('503 temporary failure')).mockResolvedValueOnce(remote);
 await useApp.getState().save();
 expect(useApp.getState()).toMatchObject({ serverOnline: true, dirty: true, saveStatus: 'browser' });
 expect(readProjectDraft(original.id)?.project.name).toBe(edited.name);
 recordRev(remote);
 useApp.getState().replaceProject(remote, { restoreDraft: true });
 expect(useApp.getState()).toMatchObject({ project: { name: edited.name }, dirty: true, saveStatus: 'browser' });
 await useApp.getState().save();
 expect(save.mock.calls.map(([, revision]) => revision)).toEqual([original.updatedAt, original.updatedAt]);
 expect(useApp.getState().dirty).toBe(false);
 expect(readProjectDraft(original.id)).toBeUndefined();
});
