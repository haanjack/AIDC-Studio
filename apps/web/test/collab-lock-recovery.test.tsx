// @vitest-environment happy-dom
// The edit lock and the save, between the tab and the server. Measured in a real browser (the cable-colour QA review, under
// software rendering): the first edit of a session asks for the lock, the server grants it at once — and the page is busy for
// longer than the request's 8 s timeout. When it comes back the request is aborted before its answer is read. That was taken as
// "no lock": the token was never stored, while the server kept the lock for its 120 s. The autosave then went out without the
// token, was refused with 423 by the tab's own lock, and the conflict handling did what it does for another person's lock: the
// edit was pushed into a conflict copy, the project was reloaded (the edit left the screen), and the tab was read-only, "locked
// by" its own user, until the lock expired.
//
// The server's rules are modelled here as they are in apps/server/src (locks.ts, projects.ts): a lock is granted to a client,
// answered again — with the same token — to the same client or token, and refused (423) to anyone else; a save carries the token.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createReferenceProject, type Project } from '@aidc/core';
import { LOCK_ACQUIRE_RETRY, startCollab, useCollab } from '../src/app/collab.ts';
import { setLockToken } from '../src/app/session.ts';
import { readProjectDraft } from '../src/app/projectDrafts.ts';
import { useApp } from '../src/store/appStore.ts';

const initial = useApp.getState();

function fakeServer(head: Project) {
  const server = {
    lock: null as null | { holder: string; clientId: string; token: string },
    head,
    puts: [] as { token?: string; status: number }[],
    conflictCopies: 0,
    lockPosts: 0,
    /** the next conflict copy waits for this (an edit made while a refusal is being handled) */
    copyGate: null as Promise<void> | null,
    /** the names of the projects posted as conflict copies, in order */
    copies: [] as string[],
    /** the server cannot be reached: every request to it fails */
    unreachable: false,
    /** a save's answer waits for this (a save in flight while the user goes on editing) */
    putGate: null as Promise<void> | null,
    /** the project cannot be fetched back */
    headGetsFail: false,
    projectGets: 0,
    /** the next grant is made, and its answer is lost on the way (the request times out in the page) */
    loseNextAnswer: false,
    /** every save is refused with 412: someone else's save moved the base revision (no lock involved) */
    revisionConflict: false,
  };
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  let issued = 0;
  vi.stubGlobal('fetch', vi.fn(async (path: string, init: RequestInit = {}) => {
    const headers = init.headers as Record<string, string>;
    const body = init.body ? JSON.parse(String(init.body)) as { holder?: string; clientId?: string; token?: string; force?: boolean } : undefined;
    const publicLock = server.lock ? { projectId: head.id, holder: server.lock.holder, acquiredAt: '2026-12-13T00:00:00.000Z', expiresAt: '2026-12-13T00:02:00.000Z' } : null;
    if (path.endsWith('/lock')) {
      if (init.method === 'POST') {
        server.lockPosts++;
        if (server.unreachable) throw new TypeError('Failed to fetch');
        const cur = server.lock;
        const own = !cur || (body?.token && body.token === cur.token) || cur.clientId === body?.clientId;
        // another person's lock: refused — unless the request forces it, as locks.ts does: the lock changes hands
        if (!own && body?.force !== true) return json(423, { error: `project is being edited by ${cur.holder}`, lock: publicLock });
        if (!own || !server.lock) server.lock = { holder: body!.holder ?? 'Guest', clientId: body!.clientId!, token: `T${++issued}` };
        if (server.loseNextAnswer) { server.loseNextAnswer = false; throw new DOMException('signal is aborted without reason', 'AbortError'); }
        return json(200, { lock: publicLock, token: server.lock.token });
      }
      return json(200, { lock: path.includes(`/${head.id}/`) ? publicLock : null, ttlSec: 120, heartbeatSec: 40 });
    }
    if (init.method === 'PUT' && path === `/api/projects/${head.id}`) {
      // received at once; answered once the gate lets it go (the lock may have changed hands by then)
      const token = headers['x-aidc-lock'];
      const answer = { token, status: 0 };
      server.puts.push(answer);
      if (server.putGate) await server.putGate;
      if (server.unreachable) throw new TypeError('Failed to fetch');
      const allowed = !server.lock || token === server.lock.token;
      answer.status = allowed ? 200 : 423;
      if (server.revisionConflict) { answer.status = 412; return json(412, { error: 'the project was changed since your base revision', rev: '2026-12-13T00:00:01.000Z' }); }
      if (!allowed) return json(423, { error: `project is being edited by ${server.lock.holder}`, lock: publicLock });
      return json(200, body);
    }
    if (path.includes('/versions')) {
      server.conflictCopies++;
      if (server.copyGate) await server.copyGate;
      server.copies.push((body as { project?: { name?: string } } | undefined)?.project?.name ?? '?');
      return json(201, { id: `v${server.conflictCopies}`, kind: 'conflict-copy' });
    }
    // a GET carries no method in RequestInit
    if ((init.method ?? 'GET') === 'GET' && path === `/api/projects/${head.id}`) {
      server.projectGets++;
      if (server.headGetsFail) throw new TypeError('Failed to fetch');
      return json(200, server.head);
    }
    return json(200, {});
  }));
  return server;
}

let head: Project;
/** What the user is told, in order. */
const toasts: string[] = [];
const open = () => {
  toasts.length = 0;
  useApp.setState({ ...initial, notify: ((message: string) => { toasts.push(message); }) as typeof initial.notify, bootStatus: 'ready', serverOnline: true, atHome: false, page: 'layout', project: structuredClone(head), saveOrigin: { baseRevision: head.updatedAt }, saveStatus: 'idle', dirty: false });
};
/** Lets what was started finish, and then a little more. */
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 80));
const edit = (name: string) => useApp.getState().update((d) => { d.name = name; });

beforeEach(() => {
  head = structuredClone(createReferenceProject({ pods: 1 }).project);
  sessionStorage.clear();
  LOCK_ACQUIRE_RETRY.delayMs = 2;
  startCollab();
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); useApp.setState(initial); useCollab.setState({ lock: null, mine: false }); LOCK_ACQUIRE_RETRY.delayMs = 2_000; });

it('a lock the server granted whose answer was lost is asked for again, and the save waits for it', async () => {
  const server = fakeServer(head);
  open();
  server.loseNextAnswer = true;
  edit('first edit');
  await useApp.getState().save();
  // the save went out with the token of the lock the server had granted: refused by nothing, one request
  expect(server.puts).toEqual([{ token: 'T1', status: 200 }]);
  expect(server.conflictCopies).toBe(0);
  expect(useApp.getState().project.name).toBe('first edit');
  expect(useApp.getState().dirty).toBe(false);
  expect(useCollab.getState().mine).toBe(true);
});

it("a save refused by this tab's own lock — its token lost — takes the lock back and is saved: no conflict copy, nothing reloaded", async () => {
  const server = fakeServer(head);
  open();
  edit('first edit');
  await useApp.getState().save();
  expect(useCollab.getState().mine).toBe(true);
  // the token is lost while the server still holds this tab's lock: session storage cleared, a duplicated tab, an answer lost
  setLockToken(head.id, null);
  edit('second edit');
  await useApp.getState().save(); // without the token: 423 — from this tab's own lock
  const contended = [{ token: 'T1', status: 200 }, { token: undefined, status: 423 }, { token: 'T1', status: 200 }];
  await vi.waitFor(() => expect(server.puts).toEqual(contended));
  expect(server.conflictCopies).toBe(0);
  expect(useApp.getState().project.name).toBe('second edit');
  expect(useCollab.getState().mine).toBe(true);
  await vi.waitFor(() => expect(useApp.getState().dirty).toBe(false));
});

it("a save refused by someone else's lock keeps the conflict path: a conflict copy, the head reloaded, not mine", async () => {
  const server = fakeServer(head);
  open();
  edit('contended edit');
  // another client takes the lock between the edit and the save
  server.lock = { holder: 'Lee', clientId: 'someone-else', token: 'T9' };
  await useApp.getState().save();
  await vi.waitFor(() => expect(server.conflictCopies).toBe(1));
  expect(server.puts).toEqual([{ token: 'T1', status: 423 }]);
  await vi.waitFor(() => expect(useApp.getState().project.name).toBe(head.name));
  expect(useCollab.getState().mine).toBe(false);
  expect(useCollab.getState().lock?.holder).toBe('Lee');
});

it('a revision conflict (412, no lock involved) is the conflict path — it is not answered by saving again, which could never end', async () => {
  const server = fakeServer(head);
  open();
  edit('stale edit');
  server.revisionConflict = true;
  await useApp.getState().save();
  await vi.waitFor(() => expect(server.conflictCopies).toBe(1));
  // one save, with the lock this tab holds: taking the lock back cannot help a stale revision, and a retried save would
  // be refused the same way — for good
  await new Promise((resolve) => setTimeout(resolve, 150));
  expect(server.puts).toEqual([{ token: 'T1', status: 412 }]);
  await vi.waitFor(() => expect(useApp.getState().project.name).toBe(head.name));
});

it('a lock request that fails for the server being unreachable is not asked again, and does not hold the save', async () => {
  const server = fakeServer(head);
  open();
  server.unreachable = true;
  edit('offline edit');
  await useApp.getState().save();
  // asked for once: asked for six times with their waits, it held every save for 30 s
  expect(server.lockPosts).toBe(1);
  expect(useApp.getState().dirty).toBe(true);
});

it('the lock taken by another while a save is in flight: one conflict copy — of the edits as they are by then — one reload, one message', async () => {
  const server = fakeServer(head);
  open();
  edit('Edit 1');
  let letGo!: () => void;
  server.putGate = new Promise<void>((resolve) => { letGo = resolve; });
  const saving = useApp.getState().save();
  await vi.waitFor(() => expect(server.puts).toHaveLength(1));
  edit('Edit 2');
  server.lock = { holder: 'Alice', clientId: 'alice', token: 'T9' };   // Alice takes the lock by force
  server.putGate = null;
  letGo();
  await saving;
  await vi.waitFor(() => expect(server.copies).toEqual(['Edit 2']));
  await vi.waitFor(() => expect(server.projectGets).toBe(1));
  await vi.waitFor(() => expect(readProjectDraft(head.id)).resolves.toBeUndefined());   // the head is in place: the draft is let go
  await settle();
  // not the snapshot that was sent on top of a copy of the later edits; not said twice
  expect(server.copies).toEqual(['Edit 2']);
  expect(server.projectGets).toBe(1);
  expect(toasts).toHaveLength(1);
  expect(useApp.getState().project.name).toBe(head.name);
});

it('two saves in flight, both refused for the revision: the conflict copy holds the later edits, and the head is loaded', async () => {
  const server = fakeServer(head);
  open();
  server.revisionConflict = true;
  edit('Edit 1');
  let letGo!: () => void;
  server.putGate = new Promise<void>((resolve) => { letGo = resolve; });
  const first = useApp.getState().save();
  await vi.waitFor(() => expect(server.puts).toHaveLength(1));
  edit('Edit 2');
  const second = useApp.getState().save();
  server.putGate = null;
  letGo();
  await Promise.all([first, second]);
  await vi.waitFor(() => expect(server.copies).toEqual(['Edit 2']));
  await vi.waitFor(() => expect(useApp.getState().project.name).toBe(head.name));
  await settle();
  expect(server.copies).toEqual(['Edit 2']);
  expect(toasts).toHaveLength(1);
});

it("a refusal for a project that is no longer open: its edits are copied, and nothing is done to the project that is", async () => {
  const server = fakeServer(head);
  open();
  edit('Edit 1');
  let letGo!: () => void;
  server.putGate = new Promise<void>((resolve) => { letGo = resolve; });
  const saving = useApp.getState().save();
  await vi.waitFor(() => expect(server.puts).toHaveLength(1));
  server.lock = { holder: 'Alice', clientId: 'alice', token: 'T9' };
  // the user opens another project meanwhile
  const other = structuredClone(head);
  other.id = 'proj-b';
  other.name = 'B';
  useApp.setState({ project: other, saveOrigin: { baseRevision: other.updatedAt }, dirty: false, saveStatus: 'idle' });
  server.putGate = null;
  letGo();
  await saving;
  await vi.waitFor(() => expect(server.copies).toEqual(['Edit 1']));
  await settle();
  // the other project's lock was never asked for, and it is not said to be lost
  expect(server.lockPosts).toBe(1);
  expect(useApp.getState().project.name).toBe('B');
});

it('when the head cannot be loaded after the conflict copy was made, the edit stays in the browser, and that is what is said', async () => {
  const server = fakeServer(head);
  open();
  server.revisionConflict = true;
  server.headGetsFail = true;
  edit('Local edit');
  await useApp.getState().save();
  await vi.waitFor(() => expect(server.copies).toEqual(['Local edit']));
  await vi.waitFor(() => expect(toasts).toHaveLength(1));
  await settle();
  // in the copy and in the browser: not said to be replaced by the head
  expect(toasts).toHaveLength(1);
  expect(useApp.getState().project.name).toBe('Local edit');
  expect(useApp.getState().saveStatus).toBe('browser');
  expect(await readProjectDraft(head.id)).toBeDefined();            // the draft is kept: it is all there is of the edit
});

it('an edit made while a refusal is being handled: copied and the head loaded once the first handling is done', async () => {
  const server = fakeServer(head);
  open();
  server.revisionConflict = true;
  edit('Edit 1');
  let letGo!: () => void;
  server.putGate = new Promise<void>((resolve) => { letGo = resolve; });
  const first = useApp.getState().save();
  await vi.waitFor(() => expect(server.puts).toHaveLength(1));
  // the first refusal is handled, and its copy waits, when the user edits again and that save is refused too
  let letCopy!: () => void;
  server.copyGate = new Promise<void>((resolve) => { letCopy = resolve; });
  server.putGate = null;
  letGo();
  await vi.waitFor(() => expect(server.conflictCopies).toBe(1));
  edit('Edit 2');
  const second = useApp.getState().save();
  await vi.waitFor(() => expect(server.puts).toHaveLength(2));
  await settle();
  // the later edit is not replaced by the head from under the user, nor said to be a loading that failed
  expect(useApp.getState().project.name).toBe('Edit 2');
  expect(toasts).toHaveLength(0);
  server.copyGate = null;
  letCopy();
  await Promise.all([first, second]);
  await vi.waitFor(() => expect(server.copies).toEqual(['Edit 1', 'Edit 2']));
  await vi.waitFor(() => expect(useApp.getState().project.name).toBe(head.name));
  await settle();
  expect(server.copies).toEqual(['Edit 1', 'Edit 2']);
  expect(toasts).toHaveLength(1);
});

it('a clean project saved by hand and refused: there is nothing to copy', async () => {
  const server = fakeServer(head);
  open();
  server.revisionConflict = true;
  await useApp.getState().save('manual');
  await settle();
  expect(server.puts).toHaveLength(1);
  expect(server.copies).toEqual([]);
  expect(toasts).toHaveLength(0);
});
