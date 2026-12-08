// v2-2 project management (docs/research/project-management-v2-2.md): create from templates / a body, name + id rules,
// recoverable delete → trash → restore, lock-held 409, last-project 400, rename rule on the save path, no resurrection by
// autosave, shared secret on every write route. Temp data dirs only.
import { existsSync, readdirSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createGpuExampleProject, findCatalogItem, PROJECT_NAME_MAX, type Project } from '../../../packages/core/src/index.ts';
import { buildServer } from '../src/app.ts';
import { ProjectStore } from '../src/storage.ts';

let app: FastifyInstance;
let dir: string;
const dataDir = () => join(dir, 'projects');
const trashDir = () => join(dir, 'trash');

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'aidc-projmgmt-'));
  app = await buildServer({ dataDir: dataDir(), webDist: join(dir, 'no-dist'), logger: false, seed: false });
});

afterAll(async () => {
  await app.close();
  await rm(dir, { recursive: true, force: true });
});

const USER = { 'x-aidc-user': encodeURIComponent('Consultant Kim') };
const create = (payload: Record<string, unknown> | Project, headers: Record<string, string> = USER) => app.inject({ method: 'POST', url: '/api/projects', payload, headers });
const list = async () => (await app.inject({ method: 'GET', url: '/api/projects' })).json() as { id: string; name: string; versions: number; savedBy?: string; gpus: number; halls: number; racks: number; client?: string; site?: string; itBudgetKW?: number }[];
const trash = async () => (await app.inject({ method: 'GET', url: '/api/projects/trash' })).json() as { entry: string; id: string; name: string; deletedBy: string | null; versions: number; gpus: number }[];
const del = (id: string, headers: Record<string, string> = USER) => app.inject({ method: 'DELETE', url: `/api/projects/${id}`, headers });

it('finishes a disconnected save before comparing the next write with the stored revision', async () => {
  const fixture = await mkdtemp(join(tmpdir(), 'aidc-aborted-save-'));
  const server = await buildServer({ dataDir: join(fixture, 'projects'), webDist: join(fixture, 'no-dist'), seed: false });
  try {
    const original = (await server.inject({ method: 'POST', url: '/api/projects', payload: { template: 'empty', name: 'Concurrent test save' } })).json<Project>();
    const address = await server.listen({ host: '127.0.0.1', port: 0 });
    const url = `/api/projects/${original.id}`;
    let enterWrite!: () => void;
    let releaseWrite!: () => void;
    const writing = new Promise<void>(resolve => { enterWrite = resolve; });
    const resume = new Promise<void>(resolve => { releaseWrite = resolve; });
    const store = ProjectStore.prototype.put;
    const held = vi.spyOn(ProjectStore.prototype, 'put').mockImplementation(async function (this: ProjectStore, project, receipt) {
      if (project.id === original.id && project.author === 'First write') {
        enterWrite();
        await resume;
      }
      return store.call(this, project, receipt);
    });
    const headers = { 'content-type': 'application/json', 'if-match': `"${original.updatedAt}"` };
    const controller = new AbortController();
    const first = fetch(address + url, { method: 'PUT', headers: { ...headers, 'x-aidc-save-receipt': 'first-request-receipt' },
      body: JSON.stringify({ ...original, author: 'First write' }), signal: controller.signal });
    let second: Promise<unknown> | undefined;
    try {
      await Promise.race([writing, first.then(response => { throw new Error(`The save reached an unexpected response (${response.status}) before the held write`); })]);
      controller.abort();
      await expect(first).rejects.toMatchObject({ name: 'AbortError' });
      const next = server.inject({ method: 'PUT', url, headers, payload: { ...original, author: 'Stale second write' } });
      second = next;
      const finishedWhileHeld = await Promise.race([next.then(() => true), delay(100, false)]);
      releaseWrite();
      const stale = await next;
      expect(finishedWhileHeld).toBe(false);
      expect(stale.statusCode).toBe(412);
      expect(stale.json()).toMatchObject({ saveReceipt: 'first-request-receipt' });
      expect((await server.inject(url)).json()).toMatchObject({ author: 'First write', updatedAt: stale.json().rev });
    } finally {
      releaseWrite();
      if (second) await second.catch(() => undefined);
      held.mockRestore();
    }
  } finally {
    server.server.closeAllConnections?.();
    await server.close();
    await rm(fixture, { recursive: true, force: true });
  }
});

it('preserves one active project when the final two projects are deleted concurrently', async () => {
  const fixture = await mkdtemp(join(tmpdir(), 'aidc-concurrent-delete-'));
  const server = await buildServer({ dataDir: join(fixture, 'projects'), webDist: join(fixture, 'no-dist'), seed: false });
  try {
    const projects = await Promise.all(['Final A', 'Final B'].map(async name => (
      await server.inject({ method: 'POST', url: '/api/projects', payload: { template: 'empty', name } })
    ).json<Project>()));
    const responses = await Promise.all(projects.map(project => server.inject({ method: 'DELETE', url: `/api/projects/${project.id}` })));
    expect(responses.map(response => response.statusCode).sort()).toEqual([200, 400]);
    expect(responses.find(response => response.statusCode === 400)!.json()).toMatchObject({ code: 'last-project' });
    expect((await server.inject('/api/projects')).json()).toHaveLength(1);
    expect((await server.inject('/api/projects/trash')).json()).toHaveLength(1);
  } finally {
    await server.close();
    await rm(fixture, { recursive: true, force: true });
  }
});

it('cleans up the temporary copy of a large project when the final write fails', async () => {
  const project = (await create({ template: 'empty', name: 'Large save fixture' })).json<Project>();
  const fixture = await mkdtemp(join(tmpdir(), 'aidc-failed-write-'));
  const target = `${project.id}.json`;
  try {
    await mkdir(join(fixture, target));
    const store = new ProjectStore(fixture);
    await expect(store.put({ ...project, description: 'A'.repeat(6 * 1024 * 1024) })).rejects.toThrow();
    expect(readdirSync(fixture)).toEqual([target]);
  } finally {
    await rm(fixture, { recursive: true, force: true });
  }
});

describe('create', () => {
  it('reference template: slug id + suffix, fresh timestamps, no history until the first save; list carries versions / savedBy', async () => {
    const res = await create({ template: 'reference', pods: 1, name: '  Seoul  Campus — Phase 1 ' });
    expect(res.statusCode).toBe(201);
    const p = res.json() as Project;
    expect(p.name).toBe('Seoul Campus — Phase 1');
    expect(p.id).toMatch(/^seoul-campus-phase-1-[a-z0-9]{6}$/);
    expect(p.equipment.length).toBeGreaterThan(24);
    expect(existsSync(join(dataDir(), `${p.id}.json`))).toBe(true);
    expect((await list()).find((x) => x.id === p.id)).toMatchObject({ versions: 0, halls: 2 });
    const moved = structuredClone(p);
    moved.equipment[0].position.x += 1;
    expect((await app.inject({ method: 'PUT', url: `/api/projects/${p.id}`, payload: moved, headers: { ...USER, 'if-match': '*' } })).statusCode).toBe(200);
    expect((await list()).find((x) => x.id === p.id)).toMatchObject({ versions: 1, savedBy: 'Consultant Kim' });
  });

  it('accepts an explicit first hall name, trims it and persists it without changing hall ids', async () => {
    const res = await create({ template: 'empty', name: 'Named hall project', hallName: '  Seoul West Inference  ' });
    expect(res.statusCode).toBe(201);
    const p = res.json() as Project;
    expect(p.halls[0].name).toBe('Seoul West Inference');
    expect(p.halls[0].id).toBe('hall-a');
    const stored = JSON.parse(await readFile(join(dataDir(), `${p.id}.json`), 'utf8')) as Project;
    expect(stored.halls[0]).toEqual(p.halls[0]);
  });

  it('validates explicit hall names and keeps example naming explicit', async () => {
    for (const hallName of ['', '  ', null, 42, 'x'.repeat(161)]) {
      const res = await create({ template: 'empty', hallName });
      expect(res.statusCode).toBe(400);
      expect(res.json().code).toBe('invalid-hall-name');
    }
    const ref = (await create({ template: 'reference', pods: 1, dryRun: true })).json() as Project;
    expect(ref.halls.map(h => h.name)).toEqual(['Example Hall 1', 'Example Hall 2 (Expansion)']);
    expect((await create({ template: 'reference', pods: 1, hallName: 'example hall 2 (expansion)' })).statusCode).toBe(400);
    const custom = (await create({ template: 'reference', pods: 1, dryRun: true, hallName: 'Custom Reference Hall' })).json() as Project;
    expect(custom.halls[0].name).toBe('Custom Reference Hall');
  });

  it('empty template: one empty data hall with the reference hall defaults; default names are made unique', async () => {
    const a = (await create({ template: 'empty' })).json() as Project;
    const b = (await create({ template: 'empty' })).json() as Project;
    expect(a.halls).toHaveLength(1);
    expect(a.halls[0].name).toBe('Hall 1');
    expect(a.halls[0].width).toBeGreaterThan(10);
    expect(a.equipment).toEqual([]);
    expect(a.schedule.waves).toEqual([]);
    expect(b.name).not.toBe(a.name);
    expect(b.name.toLowerCase()).toBe(`${a.name.toLowerCase()} (2)`);
    expect(a.id).not.toBe(b.id);
  });

  it('the list carries what a start-screen row shows next to the counts: client, site and the IT power limit', async () => {
    const created = (await create({ template: 'empty', name: 'Row summary test' })).json<Project>();
    const entry = (await list()).find((p) => p.id === created.id)!;
    expect(entry.racks).toBe(0);
    expect(entry.itBudgetKW).toBe(created.halls.reduce((sum, hall) => sum + hall.itPowerBudgetKW, 0));
    expect(entry.client).toBe(created.client?.trim());
    expect(entry.site).toBe(created.site.name.trim());
  });

  it('unknown template → 400; empty / too-long names → 400; case-insensitive duplicate → 409 with a suggestion', async () => {
    expect((await create({ template: 'pod' })).statusCode).toBe(400);
    expect((await create({ template: 'empty', name: '   ' })).json()).toMatchObject({ code: 'name-empty' });
    expect((await create({ template: 'empty', name: 'x'.repeat(PROJECT_NAME_MAX + 1) })).json()).toMatchObject({ code: 'name-too-long' });
    expect((await create({ template: 'empty', name: 'x'.repeat(PROJECT_NAME_MAX) })).statusCode).toBe(201);
    expect((await create({ template: 'empty', name: 'Unique Name' })).statusCode).toBe(201);
    const dup = await create({ template: 'empty', name: 'UNIQUE name ' });
    expect(dup.statusCode).toBe(409);
    expect(dup.json()).toMatchObject({ code: 'name-taken', suggestion: 'UNIQUE name (2)' });
  });

  it('a full Project body gets a NEW id, fresh createdAt, no versions / lock carried over; the source is untouched', async () => {
    const src = (await create({ template: 'reference', pods: 1, name: 'Copy Source' })).json() as Project;
    const lock = (await app.inject({ method: 'POST', url: `/api/projects/${src.id}/lock`, payload: { holder: 'Alice', clientId: 'client-alice-0001' } })).json() as { token: string };
    const edited = { ...structuredClone(src), name: 'Copy Target', client: 'New Client', createdAt: '2001-01-01T00:00:00.000Z' };
    const res = await create(edited);
    expect(res.statusCode).toBe(201);
    const copy = res.json() as Project;
    expect(copy.id).not.toBe(src.id);
    expect(copy.id).toMatch(/^copy-target-/);
    expect(copy.createdAt).not.toBe('2001-01-01T00:00:00.000Z');
    expect(copy.client).toBe('New Client');
    expect(copy.equipment.length).toBe(src.equipment.length);
    expect((await app.inject({ method: 'GET', url: `/api/projects/${copy.id}/versions` })).json()).toEqual([]);
    expect(((await app.inject({ method: 'GET', url: `/api/projects/${copy.id}/lock` })).json() as { lock: unknown }).lock).toBeNull();
    const again = (await app.inject({ method: 'GET', url: `/api/projects/${src.id}` })).json() as Project;
    expect(again.name).toBe('Copy Source');
    expect(again.client).toBe(src.client);
    // same name as an existing project → 409, nothing written
    const before = readdirSync(dataDir()).length;
    expect((await create({ ...structuredClone(src), name: 'copy source' })).statusCode).toBe(409);
    expect(readdirSync(dataDir()).length).toBe(before);
    await app.inject({ method: 'DELETE', url: `/api/projects/${src.id}/lock?token=${lock.token}` });
  });

  it('dryRun returns a template without storing it', async () => {
    const before = (await list()).length;
    const res = await create({ template: 'reference', pods: 1, dryRun: true });
    expect(res.statusCode).toBe(200);
    expect((await list()).length).toBe(before);
  });
});

describe('import a project file', () => {
  it('keeps the original and rejects broken files through both create routes', async () => {
    const original = (await create({ template: 'empty', name: 'Import file source', hallName: 'Imported hall' })).json<Project>();
    const copy = { ...original, name: 'Imported file copy' };
    const invalid = { ...copy, planning: { mode: 'unknown-mode' } };
    const before = await list();
    for (const url of ['/api/projects', '/api/projects/import']) {
      const res = await app.inject({ method: 'POST', url, payload: invalid });
      expect(res.statusCode).toBe(400);
      expect(res.json()).toMatchObject({ code: 'invalid-import', field: 'planning' });
    }
    const missing = await app.inject({ method: 'POST', url: '/api/projects/import', payload: { name: copy.name } });
    expect(missing.statusCode).toBe(400);
    expect(await list()).toEqual(before);

    const imported = await app.inject({ method: 'POST', url: '/api/projects/import', payload: copy });
    expect(imported.statusCode).toBe(201);
    expect(imported.json()).toMatchObject({ schemaVersion: 1, name: copy.name, halls: original.halls, equipment: [] });
    expect(imported.json<Project>().id).not.toBe(original.id);
    expect((await app.inject({ method: 'GET', url: `/api/projects/${original.id}` })).json()).toMatchObject(original);
  });

  it('uses the client copy ID only for an explicit file import and refuses to reuse it', async () => {
    const source = (await create({ template: 'empty', name: 'Retry import source' })).json<Project>();
    const copy = { ...source, id: 'import-retry-unique', name: 'Retry import copy', createdAt: '2026-11-27T00:00:00.000Z' };
    const url = '/api/projects/import';
    const headers = { 'x-aidc-import-id': copy.id };
    const imported = await app.inject({ method: 'POST', url, payload: copy, headers });
    expect(imported.statusCode).toBe(201);
    expect(imported.json()).toMatchObject({ id: copy.id, name: copy.name, createdAt: copy.createdAt });
    const retry = await app.inject({ method: 'POST', url, payload: { ...copy, name: 'Different data' }, headers });
    expect(retry.statusCode).toBe(409);
    expect(retry.json()).toMatchObject({ code: 'import-id-taken' });
    expect((await app.inject({ method: 'GET', url: `/api/projects/${copy.id}` })).json()).toMatchObject({ name: copy.name });
  });

  it('offers the verified initial import revision after acknowledgement loss and retires it after a write', async () => {
    const source = (await create({ template: 'empty', name: 'Receipt source' })).json<Project>();
    const copy = { ...source, id: 'copy-with-receipt', name: 'Copy with receipt' };
    const headers = { 'x-aidc-import-id': copy.id };
    const created = await app.inject({ method: 'POST', url: '/api/projects/import', payload: copy, headers });
    expect(created.statusCode).toBe(201);
    const original = created.json<Project>();
    const url = `/api/projects/${copy.id}`;
    const edited = { ...copy, client: 'Draft edit after acknowledgement loss' };
    const put = (extra: Record<string, string> = {}, payload = edited) => app.inject({ method: 'PUT', url, payload, headers: { ...headers, ...extra } });
    const receipt = await put();
    expect(receipt.statusCode).toBe(428);
    expect(receipt.json()).toMatchObject({ code: 'if-match-required', importRevision: original.updatedAt });
    expect((await put({}, { ...edited, createdAt: '2000-01-01T00:00:00.000Z' })).json()).not.toHaveProperty('importRevision');
    const saved = await put({ 'if-match': created.headers.etag! });
    expect(saved.statusCode).toBe(200);
    expect(saved.json()).toMatchObject({ id: copy.id, client: edited.client });
    expect((await put()).json()).not.toHaveProperty('importRevision');
    expect((await put({ 'if-match': created.headers.etag! })).statusCode).toBe(412);
    expect((await app.inject(url)).json()).not.toHaveProperty('_aidcImportRevision');
  });

  it('rejects the same invalid file on online import and first publication of an offline copy', async () => {
    const project = createGpuExampleProject('mi355x', 128);
    project.id = 'invalid-import-schedule';
    project.name = 'Invalid import schedule';
    project.schedule.waves = [{ id: 'legacy-phase', name: 'Legacy incomplete phase' }] as Project['schedule']['waves'];
    const headers = { 'x-aidc-import-id': project.id };
    const url = `/api/projects/${project.id}`;
    const online = await app.inject({ method: 'POST', url: '/api/projects/import', headers, payload: project });
    const offline = await app.inject({ method: 'PUT', url, headers, payload: project });
    expect(online.statusCode).toBe(422);
    expect(offline.statusCode).toBe(422);
    expect(offline.json()).toEqual(online.json());
    expect((await app.inject(url)).statusCode).toBe(404);
  });
});

it('refreshes cached project summaries after an outside replacement or deletion', async () => {
  const original = (await create({ template: 'empty', name: 'External replacement A' })).json<Project>();
  const file = join(dataDir(), `${original.id}.json`);
  expect((await list()).find(entry => entry.id === original.id)?.name).toBe(original.name);
  const replacement = { ...original, name: 'External replacement B' };
  await writeFile(`${file}.tmp`, JSON.stringify(replacement));
  await rename(`${file}.tmp`, file);
  expect((await list()).find(entry => entry.id === original.id)?.name).toBe(replacement.name);
  await rm(file);
  expect((await list()).find(entry => entry.id === original.id)).toBeUndefined();
});

it('counts project-specific GPU racks in the list using the same catalog as the detail summary', async () => {
  const project = createGpuExampleProject('mi355x', 128);
  const builtin = project.equipment.map(item => findCatalogItem(item.catalogId)).find(item => item?.category === 'gpu-rack')!;
  const extension = { ...builtin, id: 'local-custom-gpu-rack', name: 'Local custom GPU rack' };
  project.catalogExtensions = [extension];
  project.equipment = project.equipment.map(item => item.catalogId === builtin.id ? { ...item, catalogId: extension.id } : item);
  const saved = (await create({ ...project, name: 'Project-specific rack listing' })).json<Project>();
  const row = (await list()).find(entry => entry.id === saved.id);
  const detail = (await app.inject(`/api/projects/${saved.id}/summary`)).json();
  expect(row).toMatchObject({ gpus: 128, racks: detail.racks });
  expect(detail.gpus).toBe(128);
});

it('reads the saved project once per update and transfers comparison bodies only when the file changed', async () => {
  const project = (await create({ template: 'empty', name: 'Read-once project' })).json<Project>();
  const url = `/api/projects/${project.id}`;
  const sourceUrl = `${url}/comparison-source`;
  const before = (await app.inject(sourceUrl)).json<{ revision: string; project: Project }>();
  expect(before.project.id).toBe(project.id);
  const read = vi.spyOn(ProjectStore.prototype, 'read');
  try {
    const unchanged = await app.inject(`${sourceUrl}?revision=${encodeURIComponent(before.revision)}`);
    expect(unchanged.json()).toEqual({ revision: before.revision });
    expect(read).not.toHaveBeenCalled();
    const updated = await app.inject({ method: 'PUT', url, headers: { 'if-match': `"${project.updatedAt}"` }, payload: { ...project, author: 'Edited' } });
    expect(updated.statusCode).toBe(200);
    expect(read.mock.calls).toEqual([[project.id]]);
    const saved = updated.json<Project>();
    const file = join(dataDir(), `${project.id}.json`);
    const latest = (await app.inject(sourceUrl)).json<{ revision: string; project: Project }>();
    await writeFile(`${file}.tmp`, JSON.stringify({ ...saved, author: 'Edited externally' }));
    await rename(`${file}.tmp`, file);
    const external = (await app.inject(`${sourceUrl}?revision=${encodeURIComponent(latest.revision)}`)).json();
    expect(external.revision).not.toBe(latest.revision);
    expect(external.project).toMatchObject({ author: 'Edited externally', updatedAt: saved.updatedAt });
  } finally { read.mockRestore(); }
});

describe('restore from a project file', () => {
  it('requires the reviewed revision, respects editing locks and keeps the pre-restore project', async () => {
    const original = (await create({ template: 'empty', name: 'File restore target', hallName: 'Current hall' })).json<Project>();
    const incoming = { ...original, name: 'Archived project name', halls: [{ ...original.halls[0], name: 'Archived hall' }] };
    const url = `/api/projects/${original.id}`;
    const restore = (headers: Record<string, string> = {}) => app.inject({ method: 'POST', url: `${url}/restore-file`, headers, payload: incoming });
    expect((await restore()).statusCode).toBe(428);
    expect((await restore({ 'if-match': '*' })).statusCode).toBe(428);
    expect((await restore({ 'if-match': '"stale-revision"' })).statusCode).toBe(412);
    const lock = (await app.inject({ method: 'POST', url: `${url}/lock`, payload: { holder: 'Other editor', clientId: 'other-editor-001' } })).json<{ token: string }>();
    const revision = { 'if-match': `"${original.updatedAt}"` };
    expect((await restore(revision)).statusCode).toBe(423);
    const invalid = await app.inject({ method: 'POST', url: `${url}/restore-file`, headers: { ...revision, 'x-aidc-lock': lock.token },
      payload: { ...incoming, schedule: { ...incoming.schedule, adjustments: 42 } } });
    expect(invalid.statusCode).toBe(400);
    expect(invalid.json()).toMatchObject({ code: 'invalid-import', field: 'schedule.adjustments' });
    expect((await app.inject({ method: 'GET', url })).json<Project>().halls[0].name).toBe('Current hall');
    expect((await app.inject({ method: 'GET', url: `${url}/versions` })).json()).toEqual([]);

    const result = await restore({ ...revision, 'x-aidc-lock': lock.token });
    expect(result.statusCode).toBe(200);
    const { project, preRestore } = result.json<{ project: Project; preRestore: { id: string; kind: string } }>();
    expect(project).toMatchObject({ id: original.id, name: original.name, createdAt: original.createdAt });
    expect(project.updatedAt).not.toBe(original.updatedAt);
    expect(project.halls[0].name).toBe('Archived hall');
    expect(preRestore.kind).toBe('pre-restore');
    const backup = (await app.inject({ method: 'GET', url: `${url}/versions/${preRestore.id}` })).json<Project>();
    expect(backup.halls[0].name).toBe('Current hall');
    expect((await restore({ ...revision, 'x-aidc-lock': lock.token })).statusCode).toBe(412);
  });
});

describe('rename via the save path', () => {
  it('a changed name is validated (400 / 409); an unchanged duplicate legacy name still saves', async () => {
    const a = (await create({ template: 'reference', pods: 1, name: 'Rename A' })).json() as Project;
    const b = (await create({ template: 'reference', pods: 1, name: 'Rename B' })).json() as Project;
    const put = (p: Project) => app.inject({ method: 'PUT', url: `/api/projects/${p.id}`, headers: { 'if-match': '*' }, payload: p });
    expect((await put({ ...b, name: 'rename a' })).json()).toMatchObject({ code: 'name-taken' });
    expect((await put({ ...b, name: '' })).json()).toMatchObject({ code: 'name-empty' });
    const ok = await put({ ...b, name: '  Rename B2 ' });
    expect(ok.statusCode).toBe(200);
    expect((ok.json() as Project).name).toBe('Rename B2');
    expect((await put({ ...a, description: 'edited' })).statusCode).toBe(200);
  });
});

describe('recoverable delete → trash → restore', () => {
  it('moves <id>.json + <id>.versions into trash/<id>-<timestamp>/ with a manifest; list excludes it; restore brings it back', async () => {
    const p = (await create({ template: 'reference', pods: 1, name: 'Trash Me' })).json() as Project;
    const moved = structuredClone(p);
    moved.equipment[0].position.x += 1;
    expect((await app.inject({ method: 'PUT', url: `/api/projects/${p.id}`, payload: moved, headers: { ...USER, 'if-match': '*' } })).statusCode).toBe(200);
    const res = await del(p.id);
    expect(res.statusCode).toBe(200);
    const { trash: m } = res.json() as { trash: { entry: string; name: string; deletedBy: string; versions: number } };
    expect(m).toMatchObject({ name: 'Trash Me', deletedBy: 'Consultant Kim' });
    expect(m.versions).toBeGreaterThanOrEqual(1);
    expect(m.entry).toMatch(new RegExp(`^${p.id}-\\d{8}T\\d{9}Z$`));
    expect(existsSync(join(dataDir(), `${p.id}.json`))).toBe(false);
    expect(existsSync(join(dataDir(), `${p.id}.versions`))).toBe(false);
    for (const f of ['manifest.json', 'project.json', 'versions/index.json']) expect(existsSync(join(trashDir(), m.entry, f))).toBe(true);
    expect((await list()).some((x) => x.id === p.id)).toBe(false);
    expect((await trash()).find((x) => x.entry === m.entry)).toMatchObject({ id: p.id, name: 'Trash Me' });
    expect((await app.inject({ method: 'GET', url: `/api/projects/${p.id}` })).statusCode).toBe(404);
    expect((await del(p.id)).statusCode).toBe(404);

    // an autosave from a client that still has the deleted project open must not re-create it
    const stale = await app.inject({ method: 'PUT', url: `/api/projects/${p.id}`, payload: moved, headers: { 'if-match': `"${moved.updatedAt}"` } });
    expect(stale.statusCode).toBe(404);
    expect(stale.json()).toMatchObject({ code: 'deleted' });
    expect((await app.inject({ method: 'PUT', url: `/api/projects/${p.id}`, headers: { 'if-match': '*' }, payload: moved })).statusCode).toBe(404); // trashed id, no If-Match
    expect(existsSync(join(dataDir(), `${p.id}.json`))).toBe(false);

    const restored = await app.inject({ method: 'POST', url: `/api/projects/trash/${m.entry}/restore`, headers: USER });
    expect(restored.statusCode).toBe(200);
    expect(restored.json()).toMatchObject({ originalId: p.id, renamedId: false, renamedName: false, project: { id: p.id, name: 'Trash Me' } });
    expect(existsSync(join(dataDir(), `${p.id}.json`))).toBe(true);
    expect(((await app.inject({ method: 'GET', url: `/api/projects/${p.id}/versions` })).json() as unknown[]).length).toBe(m.versions);
    expect(existsSync(join(trashDir(), m.entry))).toBe(false);
    expect((await trash()).some((x) => x.entry === m.entry)).toBe(false);
    expect((await app.inject({ method: 'POST', url: `/api/projects/trash/${m.entry}/restore` })).statusCode).toBe(404);
  });

  it('keeps the history with the trash entry when the restored project cannot be written', async () => {
    const p = (await create({ template: 'empty', name: 'Retry trash restore' })).json<Project>();
    const url = `/api/projects/${p.id}`;
    const saved = await app.inject({ method: 'POST', url: `${url}/versions`, payload: { note: 'Before deletion' } });
    expect(saved.statusCode).toBe(201);
    const snapshotId = saved.json().id;
    const deletion = await del(p.id);
    expect(deletion.statusCode).toBe(200);
    const entry = deletion.json().trash.entry;
    const restoreUrl = `/api/projects/trash/${entry}/restore`;
    const failWrite = vi.spyOn(ProjectStore.prototype, 'put').mockRejectedValueOnce(Object.assign(new Error('No space left on device'), { code: 'ENOSPC' }));
    try {
      expect((await app.inject({ method: 'POST', url: restoreUrl })).statusCode).toBe(500);
    } finally {
      failWrite.mockRestore();
    }
    expect((await app.inject(url)).statusCode).toBe(404);
    expect(existsSync(join(trashDir(), entry, 'versions', `${snapshotId}.json`))).toBe(true);
    expect((await trash()).find(project => project.entry === entry)).toMatchObject({ id: p.id, versions: 1 });

    expect((await app.inject({ method: 'POST', url: restoreUrl })).json()).toMatchObject({ renamedId: false, project: { id: p.id } });
    expect((await app.inject(`${url}/versions/${snapshotId}`)).json()).toMatchObject({ id: p.id });
  });

  it('does not create detached history when an editor sends a conflict copy after deletion', async () => {
    const project = (await create({ template: 'empty', name: 'Deleted conflict copy target' })).json<Project>();
    expect((await del(project.id)).statusCode).toBe(200);
    const response = await app.inject({ method: 'POST', url: `/api/projects/${project.id}/versions`,
      payload: { kind: 'conflict-copy', project: { ...project, description: 'Edit awaiting recovery' } } });
    expect(response.statusCode).toBe(404);
    expect(existsSync(join(dataDir(), `${project.id}.versions`))).toBe(false);
  });

  it('lists and restores trash entries for projects with a maximum-length id', async () => {
    const fixture = (await create({ template: 'empty', name: 'Long id fixture' })).json<Project>();
    const id = 'p'.repeat(128);
    const project = { ...fixture, id, name: 'Project with a long id' };
    const imported = await app.inject({ method: 'POST', url: '/api/projects/import', headers: { 'x-aidc-import-id': id }, payload: project });
    expect(imported.statusCode).toBe(201);
    const deleted = await del(id);
    expect(deleted.statusCode).toBe(200);
    const entry = deleted.json().trash.entry;
    expect((await trash()).find(item => item.entry === entry)).toMatchObject({ id });
    expect((await app.inject({ method: 'PUT', url: `/api/projects/${id}`, payload: project })).statusCode).toBe(404);
    const restored = await app.inject({ method: 'POST', url: `/api/projects/trash/${entry}/restore` });
    expect(restored.statusCode).toBe(200);
    expect(restored.json()).toMatchObject({ renamedId: false, project: { id } });
  });

  it('restore under a suffixed id and name when the original id and name are taken again (history re-keyed)', async () => {
    const p = (await create({ template: 'reference', pods: 1, name: 'Twice' })).json() as Project;
    const moved = structuredClone(p);
    moved.equipment[0].position.x += 1;
    await app.inject({ method: 'PUT', url: `/api/projects/${p.id}`, payload: moved, headers: { ...USER, 'if-match': '*' } });
    const m = ((await del(p.id)).json() as { trash: { entry: string } }).trash;
    // the id and the name are live again (a file written straight into the temp store)
    const clash = JSON.parse(await readFile(join(trashDir(), m.entry, 'project.json'), 'utf8')) as Project;
    await writeFile(join(dataDir(), `${p.id}.json`), JSON.stringify({ ...clash, name: 'TWICE' }), 'utf8');
    const res = await app.inject({ method: 'POST', url: `/api/projects/trash/${m.entry}/restore` });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { project: Project; originalId: string; renamedId: boolean; renamedName: boolean };
    expect(body).toMatchObject({ originalId: p.id, renamedId: true, renamedName: true });
    expect(body.project.id).not.toBe(p.id);
    expect(body.project.id).toMatch(/restored-[a-z0-9]{6}$/);
    expect(body.project.name).toBe('Twice (restored)');
    expect(((await app.inject({ method: 'GET', url: `/api/projects/${p.id}` })).json() as Project).name).toBe('TWICE');
    const versions = (await app.inject({ method: 'GET', url: `/api/projects/${body.project.id}/versions` })).json() as { id: string; projectId: string }[];
    expect(versions.length).toBeGreaterThan(0);
    expect(versions.every((v) => v.projectId === body.project.id)).toBe(true);
    const snapshot = await app.inject(`/api/projects/${body.project.id}/versions/${versions[0].id}`);
    expect(snapshot.statusCode).toBe(200);
    expect(snapshot.json()).toMatchObject({ id: body.project.id });
  });

  it('deleting while another client holds the edit lock → 409; the holder (lock token) may delete', async () => {
    const p = (await create({ template: 'reference', pods: 1, name: 'Locked Delete' })).json() as Project;
    const alice = (await app.inject({ method: 'POST', url: `/api/projects/${p.id}/lock`, payload: { holder: 'Alice', clientId: 'client-alice-0002' } })).json() as { token: string };
    const res = await del(p.id);
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ code: 'locked', lock: { holder: 'Alice' } });
    expect((await del(p.id, { 'x-aidc-lock': 'wrong' })).statusCode).toBe(409);
    expect(existsSync(join(dataDir(), `${p.id}.json`))).toBe(true);
    expect((await del(p.id, { 'x-aidc-lock': alice.token })).statusCode).toBe(200);
    expect(((await app.inject({ method: 'GET', url: `/api/projects/${p.id}/lock` })).json() as { lock: unknown }).lock).toBeNull();
  });
});

describe('last project + shared secret', () => {
  it('refuses deleting the last remaining project (400)', async () => {
    const d = await mkdtemp(join(tmpdir(), 'aidc-projmgmt-last-'));
    const s = await buildServer({ dataDir: join(d, 'projects'), webDist: join(d, 'no-dist'), logger: false, seed: false });
    try {
      const only = (await s.inject({ method: 'POST', url: '/api/projects', payload: { template: 'empty', name: 'Only' } })).json() as Project;
      const res = await s.inject({ method: 'DELETE', url: `/api/projects/${only.id}` });
      expect(res.statusCode).toBe(400);
      expect(res.json()).toMatchObject({ code: 'last-project' });
      expect(existsSync(join(d, 'projects', `${only.id}.json`))).toBe(true);
      const second = (await s.inject({ method: 'POST', url: '/api/projects', payload: { template: 'empty', name: 'Second' } })).json() as Project;
      expect((await s.inject({ method: 'DELETE', url: `/api/projects/${only.id}` })).statusCode).toBe(200);
      expect((await s.inject({ method: 'DELETE', url: `/api/projects/${second.id}` })).statusCode).toBe(400);
      expect(existsSync(join(d, 'trash'))).toBe(true);
    } finally {
      await s.close();
      await rm(d, { recursive: true, force: true });
    }
  });

  it('with AIDC_SHARED_SECRET every project-management route needs x-aidc-secret', async () => {
    const d = await mkdtemp(join(tmpdir(), 'aidc-projmgmt-secret-'));
    process.env.AIDC_SHARED_SECRET = 'lan-secret-pm';
    const s = await buildServer({ dataDir: join(d, 'projects'), webDist: join(d, 'no-dist'), logger: false, seed: false });
    delete process.env.AIDC_SHARED_SECRET;
    const H = { 'x-aidc-secret': 'lan-secret-pm' };
    try {
      expect((await s.inject({ method: 'POST', url: '/api/projects', payload: { template: 'empty', name: 'S1' } })).statusCode).toBe(401);
      const a = (await s.inject({ method: 'POST', url: '/api/projects', headers: H, payload: { template: 'empty', name: 'S1' } })).json() as Project;
      await s.inject({ method: 'POST', url: '/api/projects', headers: H, payload: { template: 'empty', name: 'S2' } });
      expect((await s.inject({ method: 'GET', url: '/api/projects/trash' })).statusCode).toBe(401);
      expect((await s.inject({ method: 'DELETE', url: `/api/projects/${a.id}` })).statusCode).toBe(401);
      expect((await s.inject({ method: 'DELETE', url: `/api/projects/${a.id}`, headers: { 'x-aidc-secret': 'wrong' } })).statusCode).toBe(401);
      const ok = await s.inject({ method: 'DELETE', url: `/api/projects/${a.id}`, headers: H });
      expect(ok.statusCode).toBe(200);
      const entry = (ok.json() as { trash: { entry: string } }).trash.entry;
      expect((await s.inject({ method: 'POST', url: `/api/projects/trash/${entry}/restore` })).statusCode).toBe(401);
      expect((await s.inject({ method: 'POST', url: `/api/projects/trash/${entry}/restore`, headers: H })).statusCode).toBe(200);
      expect(JSON.stringify((await s.inject({ method: 'GET', url: '/api/health' })).json())).not.toContain('lan-secret-pm');
    } finally {
      await s.close();
      await rm(d, { recursive: true, force: true });
    }
  });
});
