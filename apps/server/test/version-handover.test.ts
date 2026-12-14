import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createReferenceProject, type Project } from '../../../packages/core/src/index.ts';
import { buildServer } from '../src/app.ts';
import { lockManagerFor } from '../src/locks.ts';
import type { StoredVersion } from '../src/versions.ts';

// Consecutive autosaves by the same person within 10 minutes replace the previous autosave snapshot (versions.ts
// AUTOSAVE_COALESCE_MS): 50 versions would else cover a few minutes of work. "The same person" was read from the display name — and
// two people who chose no name read as one, as did two who chose the same name. Measured before this was seen to: Alice (no name)
// edits, autosaves and leaves; Bob (no name) takes the lock and makes his first save within 10 minutes — Alice's last state, till
// then the head and the only copy of her work, was dropped from the history and its file deleted.
let app: FastifyInstance;
let dir: string;
const clock = lockManagerFor;

const acquire = async (id: string, clientId: string) => {
  const res = await app.inject({ method: 'POST', url: `/api/projects/${id}/lock`, payload: { clientId } });
  expect(res.statusCode).toBe(200);
  return (res.json() as { token: string }).token;
};
const release = async (id: string, token: string) => {
  const res = await app.inject({ method: 'DELETE', url: `/api/projects/${id}/lock`, headers: { 'x-aidc-lock': token } });
  expect(res.statusCode).toBe(204);
};
/** an autosave that changes the project (its description), as the web store makes it: If-Match with the base revision, the lock token */
const autosave = async (project: Project, headers: Record<string, string>, note: string) => {
  const res = await app.inject({ method: 'PUT', url: `/api/projects/${project.id}`, headers: { 'if-match': `"${project.updatedAt}"`, ...headers }, payload: { ...project, description: note } });
  expect(res.statusCode, note).toBe(200);
  return res.json() as Project;
};
const versions = async (id: string) => ((await app.inject({ method: 'GET', url: `/api/projects/${id}/versions` })).json() as StoredVersion[]).reverse();
const snapshot = async (id: string, versionId: string) => (await app.inject({ method: 'GET', url: `/api/projects/${id}/versions/${versionId}` })).json() as Project;
/** the descriptions of every version, oldest first */
const descriptions = async (id: string) => {
  const out: string[] = [];
  for (const v of await versions(id)) out.push((await snapshot(id, v.id)).description);
  return out;
};
const files = async (id: string) => (await readdir(join(dir, 'projects', `${id}.versions`))).filter((n) => n.endsWith('.json')).sort();

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'aidc-handover-'));
  app = await buildServer({ dataDir: join(dir, 'projects'), catalogDir: join(dir, 'catalog'), webDist: join(dir, 'no-dist'), logger: false, seed: false });
});
afterAll(async () => {
  clock(app).now = () => Date.now();
  await app.close();
  await rm(dir, { recursive: true, force: true });
});

/**
 * The first save of a project. It is made before anyone can hold the project's lock (the lock is for a project that exists), so it is
 * a version of no session: the project as it was first saved, which no later autosave replaces.
 */
async function newProject(id: string, name = id): Promise<Project> {
  const project = { ...structuredClone(createReferenceProject({ pods: 1 }).project), id, name };
  const res = await app.inject({ method: 'PUT', url: `/api/projects/${project.id}`, payload: project });
  expect(res.statusCode).toBe(201);
  return res.json() as Project;
}

describe('autosaves of one editing session replace each other; another session never replaces them', () => {
  it('after a lock is released, the next editor (no display name either) does not take the previous one\'s last state out of the history', async () => {
    let p = await newProject('handover-release', 'Handover Release');
    const alice = await acquire(p.id, 'handover-alice-0001');
    p = await autosave(p, { 'x-aidc-lock': alice }, 'Alice 1');
    p = await autosave(p, { 'x-aidc-lock': alice }, 'Alice 2');
    // the project as first saved, and her own saves — minutes apart — as one version
    expect(await versions(p.id)).toHaveLength(2);
    await release(p.id, alice);

    const bob = await acquire(p.id, 'handover-bob-00001');
    p = await autosave(p, { 'x-aidc-lock': bob }, 'Bob 1');
    const list = await versions(p.id);
    expect(list.map((v) => v.kind)).toEqual(['autosave', 'autosave', 'autosave']);
    // her last state is still in the history
    expect((await descriptions(p.id)).slice(1)).toEqual(['Alice 2', 'Bob 1']);
    expect(await files(p.id)).toEqual(['index.json', ...list.map((v) => `${v.id}.json`)].sort());
    await release(p.id, bob);
  });

  it('after the lock ran out, the next editor does not take the previous one\'s last state out of the history', async () => {
    let p = await newProject('handover-expiry', 'Handover Expiry');
    const real = Date.now();
    const alice = await acquire(p.id, 'handover-alice-0002');
    p = await autosave(p, { 'x-aidc-lock': alice }, 'Alice 1');
    // her heartbeats stop: the lock runs out
    clock(app).now = () => real + 10 * 60_000;
    const bob = await acquire(p.id, 'handover-bob-00002');
    expect(bob).toBeTruthy();
    clock(app).now = () => Date.now();
    p = await autosave(p, { 'x-aidc-lock': bob }, 'Bob 1');
    expect((await descriptions(p.id)).slice(1)).toEqual(['Alice 1', 'Bob 1']);
    await release(p.id, bob);
  });

  it('two people who chose the same display name are two people', async () => {
    let p = await newProject('handover-same-name', 'Handover Same Name');
    const alice = await acquire(p.id, 'handover-alice-0003');
    p = await autosave(p, { 'x-aidc-lock': alice, 'x-aidc-user': 'Kim' }, 'Kim A');
    await release(p.id, alice);
    const bob = await acquire(p.id, 'handover-bob-00003');
    p = await autosave(p, { 'x-aidc-lock': bob, 'x-aidc-user': 'Kim' }, 'Kim B');
    expect((await descriptions(p.id)).slice(1)).toEqual(['Kim A', 'Kim B']);
    await release(p.id, bob);
  });

  it('one editor coming back to the same lock keeps replacing their own autosave', async () => {
    let p = await newProject('handover-same-editor', 'Handover Same Editor');
    const alice = await acquire(p.id, 'handover-alice-0004');
    p = await autosave(p, { 'x-aidc-lock': alice, 'x-aidc-user': 'Alice' }, 'Alice 1');
    p = await autosave(p, { 'x-aidc-lock': alice, 'x-aidc-user': 'Alice' }, 'Alice 2');
    p = await autosave(p, { 'x-aidc-lock': alice }, 'Alice 3');
    expect(await versions(p.id)).toHaveLength(2);
    expect((await descriptions(p.id)).slice(1)).toEqual(['Alice 3']);
    await release(p.id, alice);
  });

  it('saves made without a lock — a script — still replace each other within the window', async () => {
    let p = await newProject('handover-no-lock', 'Handover No Lock');
    p = await autosave(p, {}, 'script 1');
    p = await autosave(p, {}, 'script 2');
    expect(await versions(p.id)).toHaveLength(1);
    expect(await descriptions(p.id)).toEqual(['script 2']);
  });

  it('the history told to clients does not carry the session', async () => {
    const p = await newProject('handover-listing', 'Handover Listing');
    const alice = await acquire(p.id, 'handover-alice-0005');
    await autosave(p, { 'x-aidc-lock': alice }, 'Alice 1');
    const list = (await app.inject({ method: 'GET', url: `/api/projects/${p.id}/versions` })).json() as Record<string, unknown>[];
    expect(list).toHaveLength(2);
    expect(list[0]).not.toHaveProperty('session');
    await release(p.id, alice);
  });
});
