// @vitest-environment happy-dom
import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {useApp} from '../src/store/appStore.ts';
import {api} from '../src/app/api.ts';
import {listBrowserCopies, readOfflineProject, readProjectDraft, writeProjectDraft} from '../src/app/projectDrafts.ts';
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
 useApp.getState().replaceProject(original);
 useApp.setState({ project: edited, serverOnline: true, dirty: true });
 const save = vi.spyOn(api, 'saveProject').mockRejectedValueOnce(new Error('503 temporary failure')).mockResolvedValueOnce(remote);
 await useApp.getState().save();
 expect(useApp.getState()).toMatchObject({ serverOnline: true, dirty: true, saveStatus: 'browser' });
 const draft = await readProjectDraft(original.id);
 expect(draft?.project.name).toBe(edited.name);
 useApp.getState().replaceProject(remote, { draft });
 expect(useApp.getState()).toMatchObject({ project: { name: edited.name }, dirty: true, saveStatus: 'browser' });
 await useApp.getState().save();
 expect(save.mock.calls.map(([, revision]) => revision)).toEqual([original.updatedAt, original.updatedAt]);
 expect(useApp.getState().dirty).toBe(false);
 expect(await readProjectDraft(original.id)).toBeUndefined();
});

it('keeps the open project when its latest edits cannot be saved before deletion', async () => {
  const original = project('delete-with-unsaved-edit');
  const edited = { ...original, client: 'Latest edit' };
  const fallback = project('remaining-after-delete');
  useApp.getState().replaceProject(original);
  useApp.setState({ project: edited, serverOnline: true, projectAdmin: true, dirty: true });
  vi.spyOn(api, 'saveProject').mockRejectedValueOnce(new Error('500 No space left on device'))
    .mockResolvedValueOnce({ ...edited, updatedAt: '2026-11-27T03:01:00.000Z' });
  const deletion = vi.spyOn(api, 'deleteProject').mockResolvedValue(undefined);
  vi.spyOn(api, 'listProjects').mockResolvedValue([{ id: fallback.id, name: fallback.name, updatedAt: fallback.updatedAt }]);
  vi.spyOn(api, 'listTrash').mockResolvedValue([]);
  vi.spyOn(api, 'getProject').mockResolvedValue(fallback);

  expect(await useApp.getState().deleteProject(original.id)).toMatchObject({ ok: false });
  expect(deletion).not.toHaveBeenCalled();
  expect(useApp.getState()).toMatchObject({ project: { id: original.id, client: 'Latest edit' }, dirty: true });
  expect((await readProjectDraft(original.id))?.project.client).toBe('Latest edit');

  expect(await useApp.getState().deleteProject(original.id)).toMatchObject({ ok: true });
  expect(deletion).toHaveBeenCalledExactlyOnceWith(original.id);
  expect(useApp.getState().project.id).toBe(fallback.id);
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
 await useApp.getState().save('manual');
 const receipt = save.mock.calls[0][3];
 expect(receipt).toEqual(expect.any(String));
 expect(save.mock.calls).toEqual([[draft, null, true, receipt], [renamed, null, true, receipt]]);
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
  await useApp.getState().save('manual');
  expect(inspect).toHaveBeenCalledWith(draft.id);
  expect(await readProjectDraft(draft.id)).toBeUndefined();
  expect(useApp.getState()).toMatchObject({ dirty: false, browserCopies: [] });
});

it('keeps the opened revision and retains a newer draft from another tab as a recovery copy', async () => {
  const original = { ...project('shared-design'), updatedAt: '2026-11-27T01:00:00.000Z' };
  const newer = { ...original, name: 'Other tab edits', updatedAt: '2026-11-27T02:00:00.000Z' };
  useApp.getState().replaceProject(original);
  useApp.setState({ serverOnline: true });
  await writeProjectDraft(newer, newer.updatedAt, { recoveryLabel: 'recovery copy' });
  useApp.getState().update(draft => { draft.name = 'Stale tab edits'; });
  const save = vi.spyOn(api, 'saveProject').mockRejectedValue(new Error('412 Precondition Failed'));
  await useApp.getState().save();

  expect(save).toHaveBeenCalledWith(expect.objectContaining({ name: 'Stale tab edits' }), original.updatedAt, false, expect.any(String));
  expect((await readProjectDraft(original.id))?.baseRevision).toBe(original.updatedAt);
  const recovery = (await listBrowserCopies()).find(copy => copy.id !== original.id);
  expect(recovery?.name).toContain(newer.name);
  expect((await readProjectDraft(recovery!.id))?.pendingCreation).toBe(true);
});

it('recovers an interrupted import and publishes only on an explicit save', async () => {
  useApp.setState({ serverOnline: true });
  const fromFile = project('interrupted-import');
  const create = vi.spyOn(api, 'createProjectFile').mockRejectedValue(new TypeError('Failed to fetch'));
  const imported = await useApp.getState().importProject(fromFile, { name: 'Interrupted import' });
  const draft = useApp.getState().project;
  expect(imported).toEqual({ ok: true, id: draft.id });
  expect(create.mock.calls[0][0].id).toBe(draft.id);
  expect(useApp.getState()).toMatchObject({ serverOnline: false, saveStatus: 'browser' });

  const save = vi.spyOn(api, 'saveProject');
  vi.spyOn(api, 'listProjects').mockResolvedValue([]);
  useApp.setState({ serverOnline: true });
  useApp.getState().update(p => { p.client = 'New browser edit'; });
  await useApp.getState().save();
  expect(save).not.toHaveBeenCalled();
  expect((await readProjectDraft(draft.id))?.project.client).toBe('New browser edit');

  vi.spyOn(api, 'getProject').mockResolvedValue(project('other'));
  await useApp.getState().openProject('other');
  expect(save).not.toHaveBeenCalled();
  await useApp.getState().openProject(draft.id);
  const copy = useApp.getState().project;
  save.mockResolvedValue(copy);
  await useApp.getState().save('manual');
  expect(save.mock.calls).toEqual([[copy, null, true, expect.any(String)]]);
  expect(await readProjectDraft(draft.id)).toBeUndefined();
});

it('preserves an edit that has not reached autosave when the server project disappears', async () => {
  const original = project('removed-before-autosave');
  useApp.getState().replaceProject(original);
  useApp.setState({ serverOnline: true, projectAdmin: true });
  vi.spyOn(api, 'getProject').mockRejectedValue(new Error('404 Not Found'));
  vi.spyOn(api, 'listTrash').mockResolvedValue([]);
  useApp.getState().update(draft => { draft.client = 'Last unsaved edit'; });
  await useApp.getState().handleProjectGone(original.id);

  const state = useApp.getState();
  expect(state.project.id).not.toBe(original.id);
  expect(state.project.client).toBe('Last unsaved edit');
  expect(state.saveStatus).toBe('browser');
  expect(state.browserCopies).toContainEqual(expect.objectContaining({ id: state.project.id }));
  expect((await readProjectDraft(state.project.id))?.project.client).toBe('Last unsaved edit');
});

it('opens a browser recovery copy for a stored draft whose server project was deleted', async () => {
  const original = project('removed-offline-draft');
  await writeProjectDraft({ ...original, client: 'From offline' }, original.updatedAt, { recoveryLabel: 'recovery copy' });
  useApp.setState({ serverOnline: true });
  vi.spyOn(api, 'getProject').mockRejectedValue(new Error('404 Not Found'));
  vi.spyOn(api, 'listProjects').mockResolvedValue([]);
  await useApp.getState().openProject(original.id);

  const state = useApp.getState();
  expect(state.project.id).not.toBe(original.id);
  expect(state.project.client).toBe('From offline');
  expect((await readProjectDraft(state.project.id))?.pendingCreation).toBe(true);
  expect(await readProjectDraft(original.id)).toBeUndefined();
});

it('uses the confirmed import revision for edits after a lost response, including after reopening', async () => {
  const seed = project('file-source-after-response-loss');
  useApp.setState({ serverOnline: true });
  vi.spyOn(api, 'createProjectFile').mockRejectedValue(new TypeError('Failed to fetch'));
  await useApp.getState().importProject(seed, { name: 'Imported project with additional edits' });
  const imported = useApp.getState().project;
  useApp.getState().update(draft => { draft.client = 'Edit after interrupted import'; });
  await useApp.getState().save();
  const draft = await readProjectDraft(imported.id);
  expect(draft?.project.client).toBe('Edit after interrupted import');
  useApp.getState().replaceProject(imported, { draft });
  useApp.setState({ serverOnline: true });
  const revision = '2026-11-27T02:00:00.000Z';
  const save = vi.spyOn(api, 'saveProject')
    .mockRejectedValueOnce(Object.assign(new Error('428 Precondition Required'), { body: { code: 'if-match-required', importRevision: revision } }))
    .mockResolvedValueOnce({ ...draft!.project, updatedAt: '2026-11-27T02:01:00.000Z' });
  vi.spyOn(api, 'listProjects').mockResolvedValue([]);
  await useApp.getState().save('manual');
  expect(save).toHaveBeenNthCalledWith(2, expect.objectContaining({ client: 'Edit after interrupted import' }), revision, true, expect.any(String));
  expect(useApp.getState().dirty).toBe(false);
  expect(await readProjectDraft(imported.id)).toBeUndefined();
});

it('stores the newer edit before an older server save completes, then advances its base', async () => {
  const original = project('overlapping-draft-save');
  useApp.getState().replaceProject(original);
  useApp.setState({ serverOnline: true });
  const response = deferred<ReturnType<typeof project>>();
  const revision = '2026-11-27T04:00:00.000Z';
  const save = vi.spyOn(api, 'saveProject').mockReturnValueOnce(response.promise)
    .mockImplementation(async p => ({ ...p, updatedAt: '2026-11-27T04:01:00.000Z' }));
  useApp.getState().update(p => { p.client = 'Edit sent to the server'; });
  const uploading = useApp.getState().save('manual');
  await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(1));
  const sent = save.mock.calls[0][0];
  const receipt = save.mock.calls[0][3];
  useApp.getState().update(p => { p.client = 'Newer edit during the upload'; });
  const waiting = useApp.getState().save();
  try {
    await vi.waitFor(async () => expect(await readProjectDraft(original.id)).toMatchObject({
      project: { client: 'Newer edit during the upload' }, baseRevision: original.updatedAt, saveReceipts: [receipt],
    }));
    expect(save).toHaveBeenCalledTimes(1);
  } finally { response.resolve({ ...sent, updatedAt: revision }); }
  await Promise.all([uploading, waiting]);
  expect(save).toHaveBeenNthCalledWith(2, expect.objectContaining({ client: 'Newer edit during the upload' }), revision, false, expect.any(String));
  expect(await readProjectDraft(original.id)).toBeUndefined();
});

it('uses a persisted save receipt after a lost offline publication response', async () => {
  await useApp.getState().importProject(project('offline-file'), { name: 'Offline publication receipt' });
  const id = useApp.getState().project.id;
  const list = vi.spyOn(api, 'listProjects').mockResolvedValue([]);
  const save = vi.spyOn(api, 'saveProject').mockRejectedValueOnce(new TypeError('Failed to fetch'));
  useApp.setState({ serverOnline: true });
  await useApp.getState().save('manual');
  const receipt = save.mock.calls[0][3];
  useApp.getState().update(p => { p.client = 'Later edit'; });
  await useApp.getState().save();
  const staged = await readProjectDraft(id);
  expect(staged?.saveReceipts).toEqual([receipt]);
  useApp.getState().replaceProject(staged!.project, { draft: staged });
  useApp.setState({ serverOnline: true });
  const revision = '2026-11-27T03:20:00.000Z';
  save.mockRejectedValueOnce(Object.assign(new Error('428 Precondition Required'), {
    body: { code: 'if-match-required', saveReceipt: receipt, rev: revision },
  })).mockResolvedValueOnce({ ...staged!.project, updatedAt: '2026-11-27T03:21:00.000Z' });
  await useApp.getState().save('manual');
  expect(save).toHaveBeenNthCalledWith(3, expect.objectContaining({ client: 'Later edit' }), revision, true, save.mock.calls[1][3]);
  expect(useApp.getState().dirty).toBe(false);
  expect(await readProjectDraft(id)).toBeUndefined();
  expect(list).toHaveBeenCalled();
});

it('preserves edits without borrowing another browser’s receipt', async () => {
  const original = project('unrelated-server-receipt');
  useApp.getState().replaceProject(original);
  useApp.setState({ serverOnline: true });
  useApp.getState().update(draft => { draft.client = 'Own draft'; });
  const save = vi.spyOn(api, 'saveProject').mockRejectedValue(Object.assign(new Error('412 Precondition Failed'), {
    body: { rev: '2026-11-27T03:20:00.000Z', saveReceipt: 'unrelated-client-receipt' },
  }));
  await useApp.getState().save('manual');
  expect(save).toHaveBeenCalledTimes(1);
  expect((await readProjectDraft(original.id))?.project.client).toBe('Own draft');
});

it('pins separate server projects, opens them offline and removes only the selected snapshot', async () => {
  const a = project('pin-a');
  const b = project('pin-b');
  useApp.setState({ serverOnline: true });
  const inspect = vi.spyOn(api, 'inspectProject').mockImplementation(async id => id === a.id ? a : b);
  await useApp.getState().pinBrowserProject(a.id);
  await useApp.getState().pinBrowserProject(b.id);
  useApp.setState({ serverOnline: false });
  const get = vi.spyOn(api, 'getProject');
  await useApp.getState().openProject(a.id);
  expect(useApp.getState().project.id).toBe(a.id);
  await useApp.getState().openProject(b.id);
  expect(useApp.getState().project.id).toBe(b.id);
  expect(get).not.toHaveBeenCalled();

  const selected = useApp.getState().browserProjects.find(entry => entry.id === a.id)!;
  await useApp.getState().removeBrowserProject(selected);
  expect(inspect).toHaveBeenCalledTimes(2);
  expect(await readOfflineProject(a.id)).toBeNull();
  expect((await readOfflineProject(b.id))?.id).toBe(b.id);
});
it('calling off an open keeps what was open, and the late result is dropped',async()=>{
 const pending=deferred<ReturnType<typeof project>>();const get=vi.spyOn(api,'getProject').mockReturnValue(pending.promise);
 const request=useApp.getState().openProject('a');
 expect(useApp.getState().projectLoading?.id).toBe('a');
 await vi.waitFor(()=>expect(get).toHaveBeenCalledTimes(1));
 useApp.getState().cancelProjectOpen();
 expect(useApp.getState().projectLoading).toBeNull();
 expect(get.mock.calls[0][1]?.aborted).toBe(true);
 pending.resolve(project('a'));await request;
 expect(useApp.getState().project.id).toBe(initial.project.id);
});
