// Invariants of the server's concurrency, under simultaneous requests (app.inject runs them at once, in one process).
// The per-key mutex of versions.ts, the edit locks of locks.ts and the If-Match precondition of the save route hold these; a
// change to any of the three is caught here rather than by a user losing work:
//   · of autosaves built on the same revision, exactly one lands (the others get 412) — two people never overwrite each other;
//   · a name is never given twice, whether asked for or picked by the server;
//   · one lock has one holder;
//   · version history is never lost: what was recorded is indexed, on disk and readable, each exactly once;
//   · a project being deleted cannot be saved back into existence, and leaves no lock behind.
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import type { Response as InjectedResponse } from 'light-my-request';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { createNvidiaReferenceProject, type Project } from '../../../packages/core/src/index.ts';
import { buildServer } from '../src/app.ts';

let dir: string;
let app: FastifyInstance;
beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'aidc-concurrency-'));
  app = await buildServer({ dataDir: join(dir, 'projects'), seed: false });
});
afterEach(async () => {
  await app.close();
  rmSync(dir, { recursive: true, force: true });
});

/** how many responses came back with each status code, as `{ [code]: n }` with the codes in order */
function tally(codes: number[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const code of codes.sort((a, b) => a - b)) out[code] = (out[code] ?? 0) + 1;
  return out;
}
const create = (payload: Record<string, unknown>) => app.inject({ method: 'POST', url: '/api/projects', payload }) as Promise<InjectedResponse>;
const at = (p: { id: string }) => `/api/projects/${p.id}`;

it('eight projects created at once without a name get eight different names', async () => {
  const responses = await Promise.all(Array.from({ length: 8 }, () => create({ template: 'empty' })));
  const names = responses.filter((r) => r.statusCode === 201).map((r) => (r.json() as Project).name);
  expect(tally(responses.map((r) => r.statusCode))).toEqual({ 201: 8 });
  expect(new Set(names).size).toBe(8);
});

it('twelve projects created at once with the same name: one is created, eleven are told the name is taken', async () => {
  const responses = await Promise.all(Array.from({ length: 12 }, () => create({ template: 'empty', name: 'Same Name' })));
  expect(tally(responses.map((r) => r.statusCode))).toEqual({ 201: 1, 409: 11 });
  expect(responses.find((r) => r.statusCode === 409)!.json()).toMatchObject({ code: 'name-taken' });
});

it('of sixty autosaves built on the same revision, exactly one lands', async () => {
  const created = await create({ template: 'empty', name: 'Contended' });
  const base = created.json<Project>();
  const responses = await Promise.all(Array.from({ length: 60 }, (_, i) =>
    app.inject({ method: 'PUT', url: at(base), headers: { 'if-match': `"${base.updatedAt}"` }, payload: { ...base, name: `Contended ${i}` } })));
  expect(tally(responses.map((r) => r.statusCode))).toEqual({ 200: 1, 412: 59 });
  // … and what landed is one complete project, with a new revision
  const head = (await app.inject(at(base))).json<Project>();
  expect(head.name).toMatch(/^Contended \d+$/);
  expect(head.updatedAt).not.toBe(base.updatedAt);
});

it('fifteen clients ask for the lock at once: one holds it, fourteen are refused', async () => {
  const project = (await create({ template: 'empty', name: 'Locks' })).json<Project>();
  const responses = await Promise.all(Array.from({ length: 15 }, (_, i) =>
    app.inject({ method: 'POST', url: `${at(project)}/lock`, payload: { holder: `H${i}`, clientId: `client-${i}-xxxxxxxxxxxx` } })));
  expect(tally(responses.map((r) => r.statusCode))).toEqual({ 200: 1, 423: 14 });
  const holder = responses.find((r) => r.statusCode === 200)!.json() as { lock: { holder: string } };
  const refused = responses.filter((r) => r.statusCode === 423).map((r) => (r.json() as { lock: { holder: string } }).lock.holder);
  // every refused client is told who holds it
  expect(new Set(refused)).toEqual(new Set([holder.lock.holder]));
});

it('twenty-five versions recorded at once are each listed, indexed, on disk and readable exactly once', async () => {
  const project = (await create({ template: 'empty', name: 'History' })).json<Project>();
  const token = (await app.inject({ method: 'POST', url: `${at(project)}/lock`, payload: { holder: 'Kim', clientId: 'kim-client-xxxxxxxxxxxx' } })).json<{ token: string }>().token;
  const recorded = await Promise.all(Array.from({ length: 25 }, (_, i) =>
    app.inject({ method: 'POST', url: `${at(project)}/versions`, headers: { 'x-aidc-lock': token }, payload: { note: `v${i}` } })));
  expect(tally(recorded.map((r) => r.statusCode))).toEqual({ 201: 25 });

  const listed = (await app.inject(`${at(project)}/versions`)).json() as { id: string; note?: string }[];
  const versionsDir = join(dir, 'projects', `${project.id}.versions`);
  const files = readdirSync(versionsDir).filter((f) => f !== 'index.json');
  const index = JSON.parse(readFileSync(join(versionsDir, 'index.json'), 'utf8')) as { id: string }[];
  // all four views of the history agree
  expect(listed).toHaveLength(25);
  expect(new Set(listed.map((v) => v.id)).size).toBe(25);
  expect(new Set(listed.map((v) => v.note)).size).toBe(25);
  expect(index.map((v) => v.id).sort()).toEqual(listed.map((v) => v.id).sort());
  expect(files.map((f) => f.replace(/\.json$/, '')).sort()).toEqual(listed.map((v) => v.id).sort());
  // … and every one reads back as the project
  const read = await Promise.all(listed.map((v) => app.inject(`${at(project)}/versions/${v.id}`)));
  expect(tally(read.map((r) => r.statusCode))).toEqual({ 200: 25 });
});

it('a delete racing a stale save, a new lock and a second delete: deleted once, not resurrected, no lock left', async () => {
  const project = (await create({ template: 'empty', name: 'Doomed' })).json<Project>();
  await create({ template: 'empty', name: 'Survivor' }); // (the last project cannot be deleted)
  const [first, save, lock, second] = await Promise.all([
    app.inject({ method: 'DELETE', url: at(project) }),
    app.inject({ method: 'PUT', url: at(project), headers: { 'if-match': `"${project.updatedAt}"` }, payload: project }),
    app.inject({ method: 'POST', url: `${at(project)}/lock`, payload: { holder: 'Late', clientId: 'late-client-xxxxxxxxxxxx' } }),
    app.inject({ method: 'DELETE', url: at(project) }),
  ]);
  expect(tally([first.statusCode, second.statusCode])).toEqual({ 200: 1, 404: 1 });
  // the stale save did not bring the project back: it is told the project is gone
  expect(save.statusCode).toBe(404);
  expect(save.json()).toMatchObject({ code: 'deleted' });
  expect(lock.statusCode).toBe(404);
  expect((await app.inject(at(project))).statusCode).toBe(404);
  const trash = (await app.inject('/api/projects/trash')).json() as { id: string }[];
  expect(trash.filter((entry) => entry.id === project.id)).toHaveLength(1);
  expect((await app.inject(`${at(project)}/lock`)).json()).toMatchObject({ lock: null });
});
