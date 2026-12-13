// @vitest-environment happy-dom
// Every autosave stores a browser draft. When a tab writes a project and finds a draft another tab stored in between, that draft
// is kept as a recovery copy — a full copy of the project under a new id. Two tabs that hold drafts of one project (the app open
// twice, or offline in two tabs) each found the other's draft on every write, so every 1.5 s autosave added a copy, until the
// storage quota failed and the drafts stopped being saved at all. Recovery copies of one project are now counted: the two newest
// stay, older ones are dropped.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createReferenceProject, type Project } from '@aidc/core';
import { listBrowserProjects, MAX_RECOVERY_COPIES, PROJECT_DRAFT_PREFIX, readProjectDraft, writeProjectDraft } from '../src/app/projectDrafts.ts';

/** An in-memory IndexedDB with what the draft store uses: key-path and out-of-line stores, get / getAll / put / add / delete,
 * requests that complete asynchronously, and a transaction that completes when its requests have and rolls back when aborted. */
function installIndexedDb() {
  const stores = new Map<string, { rows: Map<unknown, unknown>; keyPath: string | null }>();
  const pending = new Set<object>();
  const tick = () => new Promise<void>((resolve) => queueMicrotask(resolve));
  const db = {
    createObjectStore(name: string, options?: { keyPath?: string }) { stores.set(name, { rows: new Map(), keyPath: options?.keyPath ?? null }); },
    close() { /* nothing to release */ },
    onversionchange: null,
    transaction(names: string[], _mode: IDBTransactionMode): IDBTransaction {
      const tx = { oncomplete: null, onabort: null, error: null as unknown, aborted: false, finished: false } as unknown as IDBTransaction & { aborted: boolean; finished: boolean; error: unknown };
      const journal = new Map<string, Map<unknown, unknown>>();
      const touch = (name: string) => { if (!journal.has(name)) journal.set(name, new Map(stores.get(name)!.rows)); };
      const settle = () => { queueMicrotask(() => { if (pending.size || tx.finished) return; tx.finished = true; if (tx.aborted) tx.onabort?.(new Event('abort')); else tx.oncomplete?.(new Event('complete')); }); };
      function request<T>(name: string, op: () => T, write = false): IDBRequest<T> {
        const r = { result: undefined as unknown, error: null, onsuccess: null, onerror: null } as unknown as IDBRequest<T> & { onsuccess: ((event: { target: IDBRequest<T> }) => void) | null; onerror: ((event: { target: IDBRequest<T> }) => void) | null };
        pending.add(r);
        queueMicrotask(() => {
          try { if (write) touch(name); r.result = op(); r.onsuccess?.({ target: r }); }
          catch (error) { r.error = error; r.onerror?.({ target: r }); }
          finally { pending.delete(r); settle(); }
        });
        return r;
      };
      const keyOf = (name: string, value: unknown, key?: IDBValidKey) => stores.get(name)!.keyPath ? (value as Record<string, IDBValidKey>)[stores.get(name)!.keyPath] : key!;
      tx.abort = () => { tx.aborted = true; for (const [name, rows] of journal) stores.get(name)!.rows = rows; settle(); };
      tx.objectStore = (name: string) => {
        const rows = stores.get(name)!.rows;
        return {
          get: (key: IDBValidKey) => request(name, () => rows.get(key)),
          getAll: () => request(name, () => [...rows.values()]),
          put: (value: unknown, key?: IDBValidKey) => request(name, () => { rows.set(keyOf(name, value, key), value); return keyOf(name, value, key); }, true),
          add: (value: unknown, key?: IDBValidKey) => request(name, () => { const k = keyOf(name, value, key); if (rows.has(k)) throw new DOMException('ConstraintError', 'ConstraintError'); rows.set(k, value); return k; }, true),
          delete: (key: IDBValidKey) => request(name, () => { rows.delete(key); }, true),
        } as unknown as IDBObjectStore;
      };
      queueMicrotask(() => settle());
      return tx;
    },
  };
  vi.stubGlobal('indexedDB', {
    open: () => {
      const request = { result: undefined as unknown, onupgradeneeded: null as null | (() => void), onsuccess: null as null | (() => void), onerror: null, onblocked: null } as unknown as IDBOpenDBRequest;
      queueMicrotask(() => { request.result = db; request.onupgradeneeded?.(); request.onsuccess?.(); });
      return request;
    },
  });
  return { tick };
}

const base = createReferenceProject({ pods: 1 }).project;
let seq = 0;
/** the draft store keeps one connection for the module: every test works on a project of its own */
const newProject = () => ({ ...structuredClone(base), id: `drafts-${++seq}` });
const stamp = (project: Project, n: number): Project => ({ ...structuredClone(project), name: `Draft ${n}`, updatedAt: new Date(Date.UTC(2026, 11, 13, 9, 0, 0, n)).toISOString() });
const options = { recoveryLabel: 'recovered' };
const recoveries = async (sourceId: string) => (await listBrowserProjects()).filter((entry) => entry.kind === 'copy' && (entry as { recoveredFrom?: string }).recoveredFrom === sourceId);

beforeEach(() => { localStorage.clear(); installIndexedDb(); });
afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); });

it('two tabs autosaving one project keep only the newest recovery copies', async () => {
  const project = newProject();
  // each tab hands over the attempt of its own previous write (two writes ago); the draft store holds the other tab's last one
  const last: Record<'a' | 'b', Awaited<ReturnType<typeof writeProjectDraft>>> = { a: undefined, b: undefined };
  for (let n = 1; n <= 32; n++) {
    const writer = n % 2 ? 'a' : 'b';
    last[writer] = await writeProjectDraft(stamp(project, n), 'r', { ...options, previousAttempt: last[writer]?.draft.savedAttempt });
  }
  const copies = await recoveries(project.id);
  expect(copies).toHaveLength(MAX_RECOVERY_COPIES);
  // … and they are the newest: the drafts the other tab had stored before the last two writes
  const stored = await Promise.all(copies.map((copy) => readProjectDraft(copy.id)));
  expect(stored.map((d) => d!.project.name.replace(/ \(recovered\)$/, '')).sort()).toEqual(['Draft 30', 'Draft 31']);
  // the project's own draft is the last write
  expect(await readProjectDraft(project.id)).toMatchObject({ project: { name: 'Draft 32' } });
  // nothing else was left behind: a dropped copy is gone with its summary
  expect((await listBrowserProjects()).filter((entry) => entry.kind === 'draft' && entry.id === project.id)).toHaveLength(1);
  expect((await listBrowserProjects()).filter((entry) => entry.recoveredFrom === project.id)).toHaveLength(MAX_RECOVERY_COPIES);
});

it('one tab alone never creates a recovery copy', async () => {
  const project = newProject();
  let previous: string | undefined;
  for (let n = 1; n <= 10; n++) previous = (await writeProjectDraft(stamp(project, n), 'r', { ...options, previousAttempt: previous }))!.draft.savedAttempt;
  expect(await recoveries(project.id)).toEqual([]);
  expect(await readProjectDraft(project.id)).toMatchObject({ project: { name: 'Draft 10' } });
});

it('a recovery copy the user has worked in is not a recovery copy any more', async () => {
  const project = newProject();
  await writeProjectDraft(stamp(project, 1), 'r', { ...options, previousAttempt: 'seen-elsewhere' });
  await writeProjectDraft(stamp(project, 2), 'r', { ...options, previousAttempt: 'seen-elsewhere-2' });
  const [copy] = await recoveries(project.id);
  // the user opens the copy and edits it: it is written like any other pending project
  const opened = (await readProjectDraft(copy.id))!;
  await writeProjectDraft({ ...opened.project, name: 'My copy', updatedAt: stamp(project, 50).updatedAt }, null, { ...options, pendingCreation: true, previousAttempt: opened.savedAttempt });
  for (let n = 3; n <= 8; n++) await writeProjectDraft(stamp(project, n), 'r', { ...options, previousAttempt: `seen-elsewhere-${n}` });
  expect(await readProjectDraft(copy.id)).toMatchObject({ project: { name: 'My copy' } });
  expect((await listBrowserProjects()).map((entry) => entry.name)).toContain('My copy');
  expect(await recoveries(project.id)).toHaveLength(MAX_RECOVERY_COPIES);
});

it('counting is per project: copies kept for another project are not touched', async () => {
  const x = newProject(), y = newProject();
  // two tabs on each, interleaved
  const last: Record<string, Record<'a' | 'b', Awaited<ReturnType<typeof writeProjectDraft>>>> = { [x.id]: { a: undefined, b: undefined }, [y.id]: { a: undefined, b: undefined } };
  for (let n = 1; n <= 10; n++) for (const project of [x, y]) {
    const writer = n % 2 ? 'a' : 'b';
    last[project.id][writer] = await writeProjectDraft(stamp(project, n), 'r', { ...options, previousAttempt: last[project.id][writer]?.draft.savedAttempt });
  }
  expect(await recoveries(x.id)).toHaveLength(MAX_RECOVERY_COPIES);
  expect(await recoveries(y.id)).toHaveLength(MAX_RECOVERY_COPIES);
  // a single-tab write that keeps a copy for a third project leaves both alone
  const z = newProject();
  await writeProjectDraft(stamp(z, 1), 'r', { ...options });
  await writeProjectDraft(stamp(z, 2), 'r', { ...options, previousAttempt: 'never-stored' });
  expect(await recoveries(z.id)).toHaveLength(1);
  expect(await recoveries(x.id)).toHaveLength(MAX_RECOVERY_COPIES);
  expect(await recoveries(y.id)).toHaveLength(MAX_RECOVERY_COPIES);
});
