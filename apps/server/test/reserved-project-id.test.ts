// The id "trash" collides with the trash routes: GET /api/projects/trash lists the trash and DELETE /api/projects/trash purges
// it. A project stored under that id — possible through a PUT or an import — could be written but never read, and deleting it
// purged the whole trash instead of moving one project there. The id is reserved like the Windows device names.
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createReferenceProject } from '../../../packages/core/src/index.ts';
import { buildServer } from '../src/app.ts';
import { isValidId } from '../src/storage.ts';

let app: FastifyInstance;
let dir: string;
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'aidc-reserved-id-'));
  app = await buildServer({ dataDir: join(dir, 'projects'), webDist: join(dir, 'no-dist'), seed: false, logger: false });
});
afterAll(async () => { await app.close(); await rm(dir, { recursive: true, force: true }); });

it('"trash" is not a project id; names that merely contain the word are', () => {
  expect(isValidId('trash')).toBe(false);
  for (const id of ['trash-1', 'my-trash', 'Trash', 'confluence', 'trashes']) expect(isValidId(id), id).toBe(true);
});

it('the project routes refuse the id, so it can neither be created by a save nor by an import', async () => {
  const project = { ...createReferenceProject({ pods: 1 }).project, id: 'trash', name: 'Collision' };
  const put = await app.inject({ method: 'PUT', url: '/api/projects/trash', payload: project, headers: { 'if-match': '*' } });
  expect(put.statusCode, put.body).toBe(400);
  const imported = await app.inject({ method: 'PUT', url: '/api/projects/trash', payload: project, headers: { 'if-match': '*', 'x-aidc-import-id': 'trash' } });
  expect(imported.statusCode, imported.body).toBe(400);
  expect((await app.inject('/api/projects')).json().some((p: { id: string }) => p.id === 'trash')).toBe(false);
});

it('the trash routes themselves are untouched by the reservation', async () => {
  const list = await app.inject('/api/projects/trash');
  expect(list.statusCode).toBe(200);
  expect(list.json()).toEqual([]);
  const purge = await app.inject({ method: 'DELETE', url: '/api/projects/trash' });
  expect(purge.statusCode, purge.body).toBe(200);
});
