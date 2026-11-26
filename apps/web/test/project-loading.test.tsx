// @vitest-environment happy-dom
import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {useApp} from '../src/store/appStore.ts';
import {api} from '../src/app/api.ts';
import {listBrowserCopies, readProjectDraft} from '../src/app/projectDrafts.ts';
import {recordRev} from '../src/app/session.ts';
const initial=useApp.getState();
const project=(id:string)=>({...structuredClone(initial.project),id,name:id,equipment:[]});
const deferred=<T,>()=>{let resolve!:(value:T)=>void;const promise=new Promise<T>(r=>resolve=r);return {promise,resolve};};
beforeEach(()=>useApp.setState({...initial,bootStatus:'ready',serverOnline:false,dirty:false}));
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();localStorage.clear();useApp.setState(initial);});
it('keeps the last selection when an earlier response arrives late, even if cancellation is ignored',async()=>{
 const a=deferred<ReturnType<typeof project>>(),b=deferred<ReturnType<typeof project>>();
 const get=vi.spyOn(api,'getProject').mockImplementation(id=>id==='a'?a.promise:b.promise);
 const first=useApp.getState().openProject('a');
 expect(useApp.getState().projectLoading?.id).toBe('a');
 expect(useApp.getState().update(p=>{p.name='unwanted edit';})).toBe(false);
 await vi.waitFor(() => expect(get).toHaveBeenCalledTimes(1));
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
 const draft = await readProjectDraft(original.id);
 expect(draft?.project.name).toBe(edited.name);
 recordRev(remote);
 useApp.getState().replaceProject(remote, { draft });
 expect(useApp.getState()).toMatchObject({ project: { name: edited.name }, dirty: true, saveStatus: 'browser' });
 await useApp.getState().save();
 expect(save.mock.calls.map(([, revision]) => revision)).toEqual([original.updatedAt, original.updatedAt]);
 expect(useApp.getState().dirty).toBe(false);
 expect(await readProjectDraft(original.id)).toBeUndefined();
});

it('publishes an offline file copy under its own ID and keeps the server’s suggested name on a collision', async () => {
 const source = project('original-file');
 expect(await useApp.getState().importProject(source, { name: source.name })).toMatchObject({ ok: true });
 const draft = useApp.getState().project;
 expect(draft.id).not.toBe(source.id);
 expect((await readProjectDraft(draft.id))?.pendingCreation).toBe(true);

 const conflict = Object.assign(new Error('409 Conflict'), { body: { code: 'name-taken', suggestion: 'original-file (2)' } });
 const renamed = { ...draft, name: 'original-file (2)' };
 const save = vi.spyOn(api, 'saveProject').mockRejectedValueOnce(conflict).mockResolvedValueOnce(renamed);
  vi.spyOn(api, 'listProjects').mockResolvedValue([renamed]);
 useApp.setState({ serverOnline: true });
 await useApp.getState().save();
 expect(save.mock.calls).toEqual([[draft, null], [renamed, null]]);
 expect(useApp.getState()).toMatchObject({ project: { id: draft.id, name: renamed.name }, dirty: false });
 expect(await readProjectDraft(draft.id)).toBeUndefined();
});

it('lists and opens earlier file copies directly from browser storage', async () => {
  vi.spyOn(api, 'health').mockResolvedValue(false);
  const get = vi.spyOn(api, 'getProject');
  const fromFile = project('file-to-copy');
  await useApp.getState().importProject(fromFile, { name: 'First browser copy' });
  const first = useApp.getState().project;
  await useApp.getState().importProject(fromFile, { name: 'Second browser copy' });
  const second = useApp.getState().project;

  expect(await listBrowserCopies()).toEqual(expect.arrayContaining([
    expect.objectContaining({ id: first.id, name: first.name }),
    expect.objectContaining({ id: second.id, name: second.name }),
  ]));
  await useApp.getState().openProject(first.id);
  expect(get).not.toHaveBeenCalled();
  expect(useApp.getState()).toMatchObject({ project: { id: first.id, name: first.name }, saveStatus: 'browser' });
  expect((await readProjectDraft(second.id))?.pendingCreation).toBe(true);
});

it('settles an offline copy after a lost response to an already completed server save', async () => {
  await useApp.getState().importProject(project('file-source'), { name: 'Browser copy already synced' });
  const draft = useApp.getState().project;
  const published = { ...draft, updatedAt: '2026-11-27T02:00:00.000Z' };
  vi.spyOn(api, 'saveProject').mockRejectedValue(Object.assign(new Error('428 Precondition Required'), { body: { code: 'if-match-required' } }));
  const inspect = vi.spyOn(api, 'inspectProject').mockResolvedValue(published);
  vi.spyOn(api, 'listProjects').mockResolvedValue([published]);
  useApp.setState({ serverOnline: true });
  await useApp.getState().save();
  expect(inspect).toHaveBeenCalledWith(draft.id);
  expect(await readProjectDraft(draft.id)).toBeUndefined();
  expect(useApp.getState()).toMatchObject({ dirty: false, browserCopies: [] });
});
