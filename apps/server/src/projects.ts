// Project management routes (v2-2 project management, docs/research/project-management-v2-2.md):
// list · create (templates / copy) · recoverable delete (trash) · restore · rename rules on the save path.
//
// Routes:
//   GET    /api/projects                         → ProjectListEntry[] (newest first; trash excluded)
//   POST   /api/projects                         { template?: 'reference'|'empty', name?, pods?, gpuRackCatalogId?, dryRun? } | Project
//                                                → 201 Project | 200 Project (dryRun: not stored) | 400 {code} | 409 {code:'name-taken', suggestion}
//   POST   /api/projects/import                  Project file → validated copy with a new project ID
//                                                x-aidc-import-id fixes the copy ID so a failed response can be recovered
//   DELETE /api/projects/:id                     (x-aidc-lock when this client holds the lock) → 200 { trash: TrashManifest }
//                                                | 404 | 409 {code:'locked', lock} | 400 {code:'last-project'}
//   GET    /api/projects/trash                   → TrashManifest[] (newest first)
//   DELETE /api/projects/trash[?olderThanDays=N]  → 200 { removed, entries } — permanent: all entries, or those deleted more than N days ago
//                                                (backlog T3 (8); the client confirms first) | 400 {code:'invalid-days'}
//   POST   /api/projects/trash/:entry/restore    → 200 { project, originalId, renamedId, renamedName } | 404
//   PUT    /api/projects/:id (hook)              name changed → 400 {code:'name-empty'|'name-too-long'} | 409 {code:'name-taken'};
//                                                missing project + If-Match (or a trashed id) → 404 {code:'deleted'} (no resurrection by autosave)
//
// Trash layout: <trashDir>/<id>-<yyyymmddThhmmssmmmZ>/{manifest.json, project.json, versions/} — trashDir defaults to
// <dataDir>/../trash (a sibling of the project store, so ProjectStore.list never sees it). Entries are kept until restored or purged;
// optional retention AIDC_TRASH_RETENTION_DAYS=N purges entries older than N days when the trash is listed and at start-up.
// Every route sits behind the shared-secret hook of locks.ts (AIDC_SHARED_SECRET).
import { existsSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { cp, mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  cleanProjectName, createGpuExampleProject, findGpuExample, createShowcaseProject, createEmptyProject, createReferenceProject, createVendorSampleProject, isStandardsPresetId, PROJECT_NAME_MAX, PROJECT_TEMPLATE_IDS, PROJECT_TEMPLATE_NAMES, projectIdFor, projectNameError,
  resolveCatalog, uniqueProjectName, validateProjectFile, withCatalog, type Project, type ProjectNameError, type ProjectTemplateId,
} from '../../../packages/core/src/index.ts';
import type { RouteContext } from './app.ts';
import { projectCatalogImageErrors } from './catalogStore.ts';
import { headerString, lockManagerFor, userFromHeader } from './locks.ts';
import { isProjectLike, isValidId, nextProjectRevision, parseStoredProject, summarize, type ProjectSummary } from './storage.ts';
import { acquireMutex, listVersions, parseIfMatch, recordVersion } from './versions.ts';

export interface ProjectListEntry extends ProjectSummary {
  createdAt?: string;
  /** saved versions kept for the project */
  versions: number;
  /** newest version's author / time (who last saved it) */
  savedBy?: string;
  savedAt?: string;
}

export interface TrashManifest {
  entry: string;
  id: string;
  name: string;
  deletedAt: string;
  deletedBy: string | null;
  updatedAt: string;
  halls: number;
  racks: number;
  gpus: number;
  versions: number;
  savedBy?: string;
}

const NAMES_MUTEX = 'projects:names';
// A 128-character project ID, the UTC timestamp and an optional numeric collision suffix.
export const PROJECT_ROUTE_PARAM_LENGTH = 128 + 20 + 17;

function isValidTrashEntry(entry: string): boolean {
  return isValidId(entry) || isValidId(entry.replace(/-\d{8}T\d{9}Z(?:-\d{1,16})?$/, ''));
}

function nameErrorReply(err: ProjectNameError, name: string, taken: string[]) {
  if (err === 'taken') return { status: 409, body: { code: 'name-taken', error: `a project named "${cleanProjectName(name)}" already exists`, suggestion: uniqueProjectName(name, taken) } };
  if (err === 'too-long') return { status: 400, body: { code: 'name-too-long', error: `project name longer than ${PROJECT_NAME_MAX} characters`, max: PROJECT_NAME_MAX } };
  return { status: 400, body: { code: 'name-empty', error: 'project name is required' } };
}

/** Rename or publish a complete copy when moving between file systems. */
async function move(from: string, to: string, options: { keepSourceOnCopy?: boolean } = {}): Promise<'moved' | 'copied'> {
  try {
    await rename(from, to);
    return 'moved';
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'EXDEV') throw e;
  }
  const temp = `${to}.${randomUUID()}.tmp`;
  try {
    await cp(from, temp, { recursive: true, errorOnExist: true, force: false });
    await rename(temp, to);
  } catch (error) {
    await rm(temp, { recursive: true, force: true }).catch(() => undefined);
    throw error;
  }
  if (options.keepSourceOnCopy) return 'copied';
  await rm(from, { recursive: true, force: true });
  return 'moved';
}

const stamp = (d: Date) => d.toISOString().replace(/[-:.]/g, '');

async function checkProjectFile(body: unknown, analyze?: RouteContext['analyze']) {
  const checked = validateProjectFile(body);
  if ('field' in checked) return { status: 400, body: { code: 'invalid-import', error: 'Invalid AIDC project file', field: checked.field } };
  const imageErrors = projectCatalogImageErrors(checked.project);
  if (imageErrors.length) return { status: 400, body: { code: 'invalid-image', error: 'invalid catalog extension', details: imageErrors } };
  const result = await analyze?.(checked.project);
  if (result && !result.ok) return { status: 422, body: { code: 'invalid-import', error: result.message } };
  return { project: checked.project };
}

export async function registerProjectRoutes(app: FastifyInstance, ctx: RouteContext): Promise<void> {
  const locks = lockManagerFor(app);
  const trashDir = ctx.trashDir;
  const versionsDir = (id: string) => join(ctx.dataDir, `${id}.versions`);
  const withLib = <T>(p: Project | undefined, fn: () => T): T => withCatalog(resolveCatalog(p, ctx.library), fn);

  async function readTrash(): Promise<TrashManifest[]> {
    let names: string[];
    try {
      names = await readdir(trashDir);
    } catch {
      return [];
    }
    const out: TrashManifest[] = [];
    for (const n of names) {
      if (!isValidTrashEntry(n)) continue;
      try {
        const m = JSON.parse(await readFile(join(trashDir, n, 'manifest.json'), 'utf8')) as TrashManifest;
        if (m && typeof m.id === 'string' && existsSync(join(trashDir, n, 'project.json'))) out.push({ ...m, entry: n });
      } catch {
        // incomplete / foreign folder — not listed
      }
    }
    return out.sort((a, b) => b.deletedAt.localeCompare(a.deletedAt));
  }

  const idTaken = async (id: string) => (await ctx.store.exists(id)) || existsSync(versionsDir(id));

  // ─────────── list ───────────
  app.get('/api/projects', async (): Promise<ProjectListEntry[]> => {
    const list = await ctx.store.list();
    return Promise.all(
      list.map(async (s) => {
        const v = await listVersions(ctx, s.id).catch(() => []);
        const newest = v[0];
        return { ...s, versions: v.length, ...(newest?.savedBy ? { savedBy: newest.savedBy } : {}), ...(newest ? { savedAt: newest.savedAt } : {}) };
      }),
    );
  });

  // ─────────── create ───────────
  async function createProject(req: FastifyRequest, reply: FastifyReply) {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const importing = req.routeOptions.url === '/api/projects/import';
    const importId = importing ? headerString(req.headers['x-aidc-import-id']) : undefined;
    const savedBy = userFromHeader(req.headers['x-aidc-user']);
    let project: Project;
    let requestedName: string | undefined;
    let defaultName = PROJECT_TEMPLATE_NAMES.reference;
    let source: string;
    if (importing || Object.hasOwn(body, 'schemaVersion') || Object.hasOwn(body, 'halls') || Object.hasOwn(body, 'equipment')) {
      const checked = await checkProjectFile(body, importing ? ctx.analyze : undefined);
      if (!checked.project) return reply.code(checked.status).send(checked.body);
      project = checked.project;
      requestedName = project.name;
      source = importing ? 'file' : 'copy';
    } else {
      const template = (body.template ?? 'reference') as ProjectTemplateId;
      if (!PROJECT_TEMPLATE_IDS.includes(template)) return reply.code(400).send({ code: 'unknown-template', error: `unknown template: ${String(body.template)}` });
      const gpuExample = findGpuExample(body.gpuExampleId);
      if (template === 'gpu-example') {
        if (!gpuExample) return reply.code(400).send({ code: 'unknown-gpu-example', error: 'Choose a supported GPU example' });
        if (typeof body.gpuCount !== 'number' || !gpuExample.sizes.includes(body.gpuCount)) {
          return reply.code(400).send({ code: 'invalid-gpu-count', error: 'Choose a GPU quantity from the selected reference' });
        }
      }
      // stream D (P4): standards profile preset of an empty site (DO-1 default orv3-hpr-liquid); unknown presets are refused
      if (body.preset !== undefined && !isStandardsPresetId(body.preset)) return reply.code(400).send({ code: 'unknown-preset', error: `unknown standards preset: ${String(body.preset)}` });
      if (body.hallName !== undefined && (typeof body.hallName !== 'string' || !body.hallName.trim() || body.hallName.trim().length > 160)) {
        return reply.code(400).send({ code: 'invalid-hall-name', error: 'hall name must contain 1 to 160 characters' });
      }
      const hallName = typeof body.hallName === 'string' ? body.hallName.trim() : undefined;
      const preset = isStandardsPresetId(body.preset) ? body.preset : undefined;
      const pods = typeof body.pods === 'number' ? Math.max(1, Math.min(64, Math.floor(body.pods))) : undefined;
      const gpuRackCatalogId = typeof body.gpuRackCatalogId === 'string' ? body.gpuRackCatalogId : undefined;
      // S3: the template may reference a server-library rack id → resolve builtin ∪ library while generating
      project = withLib(undefined, () =>
        template === 'gpu-example' ? createGpuExampleProject(gpuExample!.id, body.gpuCount as number)
        : template === 'showcase' ? createShowcaseProject()
        : template === 'empty' ? createEmptyProject({ gpuRackCatalogId, preset })
        : template === 'nvidia-reference' ? createVendorSampleProject('nvidia-reference', { pods, gpuRackCatalogId }).project
        : createReferenceProject({ pods, gpuRackCatalogId }).project);
      if (hallName !== undefined) {
        if (project.halls.some((h, i) => i > 0 && h.name.trim().toLowerCase() === hallName.toLowerCase())) {
          return reply.code(400).send({ code: 'invalid-hall-name', error: 'another hall already uses this name' });
        }
        project.halls[0].name = hallName;
        for (const space of project.facilitySpaces ?? []) if (space.hallId === project.halls[0].id) space.name = hallName;
      }
      requestedName = typeof body.name === 'string' ? body.name : undefined;
      defaultName = template === 'gpu-example' ? project.name : PROJECT_TEMPLATE_NAMES[template];
      source = `template ${template}`;
      if (body.dryRun === true) {
        // template preview (the in-place "reset to template" of the web app): nothing is stored, no name rule
        return reply.code(200).send({ ...project, name: cleanProjectName(requestedName) || defaultName });
      }
    }
    if (importId !== undefined && (!isValidId(importId) || project.id !== importId || !Number.isFinite(Date.parse(project.createdAt)))) {
      return reply.code(400).send({ code: 'invalid-import-id', error: 'the import copy requires a valid ID and creation date' });
    }
    const releaseProject = importId ? await acquireMutex(`project:${importId}`) : undefined;
    const release = await acquireMutex(NAMES_MUTEX);
    try {
      if (importId && (await idTaken(importId) || (await readTrash()).some(entry => entry.id === importId))) {
        return reply.code(409).send({ code: 'import-id-taken', error: 'the import copy ID is already in use' });
      }
      const existing = await ctx.store.list();
      const taken = existing.map((p) => p.name);
      let name: string;
      if (requestedName !== undefined) {
        const err = projectNameError(requestedName, existing);
        if (err) {
          const r = nameErrorReply(err, requestedName, taken);
          return reply.code(r.status).send(r.body);
        }
        name = cleanProjectName(requestedName);
      } else {
        name = uniqueProjectName(defaultName, taken);
      }
      let id = importId ?? projectIdFor(name);
      if (!importId) while (await idTaken(id)) id = projectIdFor(name);
      const now = new Date().toISOString();
      // a new id: the source project's versions (<old>.versions/) and lock stay with the source; history starts with the first save
      project = { ...project, id, name, createdAt: importId ? project.createdAt : now, updatedAt: now };
      await ctx.store.put(project, { imported: !!importId });
      app.log.info({ projectId: id, source, by: savedBy }, 'project created');
      reply.header('etag', `"${project.updatedAt}"`);
      return reply.code(201).send(project);
    } finally {
      release();
      releaseProject?.();
    }
  }
  app.post('/api/projects', createProject);
  app.post('/api/projects/import', createProject);

  // ─────────── recoverable delete ───────────
  app.delete<{ Params: { id: string } }>('/api/projects/:id', async (req, reply) => {
    const id = req.params.id;
    if (!isValidId(id)) return reply.code(400).send({ code: 'invalid-id', error: 'invalid project id' });
    const releaseProject = await acquireMutex(`project:${id}`);
    let releaseNames: (() => void) | undefined;
    try {
      let head: Project | null = null;
      let corrupt = false;
      try {
        head = await ctx.store.get(id);
      } catch (err) {
        if (await ctx.store.exists(id)) {
          corrupt = true;
          app.log.warn({ err, projectId: id }, 'trashing unreadable project file');
        } else {
          throw err;
        }
      }
      if (!head && !corrupt) return reply.code(404).send({ code: 'not-found', error: 'project not found' });
      const allowed = locks.allowsWrite(id, headerString(req.headers['x-aidc-lock']));
      if (!allowed.ok) return reply.code(409).send({ code: 'locked', error: `project is being edited by ${allowed.lock.holder}`, lock: allowed.lock });
      releaseNames = await acquireMutex(NAMES_MUTEX);
      const others = (await ctx.store.list()).filter((p) => p.id !== id);
      if (!others.length && !corrupt) return reply.code(400).send({ code: 'last-project', error: 'the last remaining project cannot be deleted' });

      const releaseVersions = await acquireMutex(`versions:${id}`);
      try {
        const deleted = new Date();
        let entry = `${id}-${stamp(deleted)}`;
        for (let i = 2; existsSync(join(trashDir, entry)); i++) entry = `${id}-${stamp(deleted)}-${i}`;
        const dir = join(trashDir, entry);
        await mkdir(dir, { recursive: true });
        const versions = await listVersions(ctx, id).catch(() => []);
        const sum = head ? withLib(head, () => summarize(head)) : { halls: 0, racks: 0, gpus: 0 };
        const manifest: TrashManifest = {
          entry, id, name: head?.name ?? id, deletedAt: deleted.toISOString(), deletedBy: userFromHeader(req.headers['x-aidc-user']) ?? null,
          updatedAt: head?.updatedAt ?? deleted.toISOString(), halls: sum.halls, racks: sum.racks, gpus: sum.gpus, versions: versions.length,
          ...(versions[0]?.savedBy ? { savedBy: versions[0].savedBy } : {}),
        };
        await writeFile(join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');
        // project file first: from here on the project is out of the list; the history follows it
        await move(join(ctx.dataDir, `${id}.json`), join(dir, 'project.json'));
        if (existsSync(versionsDir(id))) await move(versionsDir(id), join(dir, 'versions'));
        locks.release(id);
        app.log.info({ projectId: id, entry }, 'project moved to trash');
        return reply.code(200).send({ trash: manifest });
      } finally {
        releaseVersions();
      }
    } finally {
      releaseNames?.();
      releaseProject();
    }
  });

  // ─────────── trash ───────────
  const retentionDays = Number(process.env.AIDC_TRASH_RETENTION_DAYS ?? '');
  /** permanently remove trash entries (all, or deleted more than `olderThanDays` days ago); returns the removed entry names */
  async function purgeTrash(olderThanDays?: number): Promise<string[]> {
    const cutoff = olderThanDays === undefined ? Infinity : Date.now() - olderThanDays * 86_400_000;
    const removed: string[] = [];
    const removedSet = new Set<string>();
    for (const m of await readTrash()) {
      if (olderThanDays !== undefined && !(Date.parse(m.deletedAt) < cutoff)) continue;
      await rm(join(trashDir, m.entry), { recursive: true, force: true });
      removed.push(m.entry);
      removedSet.add(m.entry);
    }
    if (olderThanDays === undefined) {
      let names: string[] = [];
      try { names = await readdir(trashDir); } catch { /* empty */ }
      for (const n of names) {
        if (!isValidTrashEntry(n) || removedSet.has(n)) continue;
        await rm(join(trashDir, n), { recursive: true, force: true });
        removed.push(n);
      }
    }
    return removed;
  }
  const applyRetention = async () => {
    if (!(retentionDays > 0)) return;
    const release = await acquireMutex(NAMES_MUTEX);
    try {
      const removed = await purgeTrash(retentionDays).catch(() => []);
      if (removed.length) app.log.info({ removed: removed.length, retentionDays }, 'trash retention purge');
    } finally {
      release();
    }
  };
  await applyRetention();

  app.get('/api/projects/trash', async () => {
    await applyRetention();
    return readTrash();
  });

  app.delete<{ Querystring: { olderThanDays?: string } }>('/api/projects/trash', async (req, reply) => {
    const raw = req.query.olderThanDays;
    let days: number | undefined;
    if (raw !== undefined && raw !== '') {
      days = Number(raw);
      if (!Number.isFinite(days) || days < 0 || days > 3650) return reply.code(400).send({ code: 'invalid-days', error: 'olderThanDays must be a number of days between 0 and 3650' });
    }
    const release = await acquireMutex(NAMES_MUTEX);
    try {
      const entries = await purgeTrash(days);
      app.log.info({ removed: entries.length, olderThanDays: days ?? null }, 'trash purged');
      return { removed: entries.length, entries };
    } finally {
      release();
    }
  });

  app.post<{ Params: { entry: string } }>('/api/projects/trash/:entry/restore', async (req, reply) => {
    const entry = req.params.entry;
    if (!isValidTrashEntry(entry)) return reply.code(400).send({ code: 'invalid-entry', error: 'invalid trash entry' });
    const dir = join(trashDir, entry);
    const release = await acquireMutex(NAMES_MUTEX);
    try {
      let manifest: TrashManifest;
      let project: Project;
      try {
        manifest = JSON.parse(await readFile(join(dir, 'manifest.json'), 'utf8')) as TrashManifest;
        project = parseStoredProject(await readFile(join(dir, 'project.json'), 'utf8')).project;
      } catch {
        return reply.code(404).send({ code: 'not-found', error: 'trash entry not found' });
      }
      if (!isProjectLike(project)) return reply.code(422).send({ code: 'invalid-project', error: 'the trashed file is not an AIDC project' });
      const originalId = isValidId(manifest.id) ? manifest.id : isValidId(project.id) ? project.id : projectIdFor(project.name);
      let id = originalId;
      const renamedId = await idTaken(id);
      if (renamedId) {
        id = projectIdFor(`${originalId.slice(0, 60)} restored`);
        while (await idTaken(id)) id = projectIdFor(`${originalId.slice(0, 60)} restored`);
      }
      const existing = await ctx.store.list();
      const renamedName = projectNameError(project.name, existing) !== null;
      const name = renamedName ? uniqueProjectName(`${cleanProjectName(project.name) || 'Project'} (restored)`, existing.map((p) => p.name)) : cleanProjectName(project.name);
      const restored: Project = { ...project, id, name, updatedAt: nextProjectRevision(project.updatedAt) };
      const trashedVersions = join(dir, 'versions');
      const destination = versionsDir(id);
      const history = existsSync(trashedVersions) ? await move(trashedVersions, destination, { keepSourceOnCopy: true }) : undefined;
      try {
        await ctx.store.put(restored);
      } catch (error) {
        if (history === 'moved') await rename(destination, trashedVersions);
        if (history === 'copied') await rm(destination, { recursive: true, force: true });
        throw error;
      }
      await rm(dir, { recursive: true, force: true });
      app.log.info({ projectId: id, entry }, 'project restored from trash');
      reply.header('etag', `"${restored.updatedAt}"`);
      return { project: restored, originalId, renamedId, renamedName };
    } finally {
      release();
    }
  });

  // Release write locks when the work finishes, even when the response connection closes first.
  app.put<{ Params: { id: string } }>('/api/projects/:id', async (req, reply) => {
    const { id } = req.params;
    if (!isValidId(id)) return reply.code(400).send({ error: 'invalid project id' });
    const releaseProject = await acquireMutex(`project:${id}`);
    let releaseNames: (() => void) | undefined;
    try {
      const allowed = locks.allowsWrite(id, headerString(req.headers['x-aidc-lock']));
      if (!allowed.ok) return reply.code(423).send({ error: `project is being edited by ${allowed.lock.holder}`, lock: allowed.lock });
      let head: Awaited<ReturnType<typeof ctx.store.read>> = null;
      let corruptHead = false;
      const readHead = async () => {
        try {
          return await ctx.store.read(id);
        } catch (err) {
          if (await ctx.store.exists(id)) {
            corruptHead = true;
            app.log.warn({ err, projectId: id }, 'existing project head is unreadable');
            return null;
          }
          throw err;
        }
      };
      head = await readHead();
      if (!head && !corruptHead) {
        releaseNames = await acquireMutex(NAMES_MUTEX);
        // A trash restore or new project may have claimed this ID while we waited.
        head = await readHead();
      }
      const previous = head?.project;
      const importing = headerString(req.headers['x-aidc-import-id']) === id;
      const supplied = headerString(req.headers['if-match']);
      const tags = parseIfMatch(supplied);
      if (corruptHead && (!tags || !tags.includes('*'))) {
        return reply.code(409).send({ code: 'corrupt-project', error: 'stored project is unreadable — send If-Match: * to overwrite it or DELETE to move it to trash' });
      }
      if (head) {
        const receipt = head.saveReceipt ? { saveReceipt: head.saveReceipt, rev: head.project.updatedAt } : {};
        if (!tags) {
          const originalCopy = importing && (req.body as Partial<Project> | undefined)?.createdAt === head.project.createdAt;
          return reply.code(428).send({ code: 'if-match-required',
            error: 'If-Match with the base revision (ETag) is required to overwrite an existing project — reload it and save again',
            ...receipt, ...(originalCopy && head.importRevision ? { importRevision: head.importRevision } : {}),
          });
        }
        if (!tags.includes('*') && !tags.includes(head.project.updatedAt)) {
          return reply.code(412).send({ error: 'the project was changed since your base revision', rev: head.project.updatedAt, ...receipt });
        }
      }

      let body = req.body;
      if (importing) {
        const checked = await checkProjectFile(body, ctx.analyze);
        if (!checked.project) return reply.code(checked.status).send(checked.body);
        if (checked.project.id !== id) return reply.code(400).send({ code: 'invalid-import', error: 'The project ID does not match the draft', field: 'id' });
        body = checked.project;
      } else {
        if (!isProjectLike(body)) return reply.code(400).send({ error: 'body is not an AIDC project (schemaVersion 1)' });
        const validated = validateProjectFile({ ...body, id });
        if ('field' in validated) return reply.code(400).send({ error: `invalid AIDC project field: ${validated.field}`, field: validated.field });
        body = validated.project;
      }
      if (!isProjectLike(body)) return reply.code(400).send({ error: 'body is not an AIDC project (schemaVersion 1)' });

      let name = body.name;
      if (!previous || previous.name !== name) {
        releaseNames ??= await acquireMutex(NAMES_MUTEX);
        if (!previous && !corruptHead && (supplied || (await readTrash()).some(entry => entry.id === id))) {
          return reply.code(404).send({ code: 'deleted', error: 'project not found — it was deleted (restore it from Recently deleted)' });
        }
        const existing = await ctx.store.list();
        const err = projectNameError(name, existing, id);
        if (err) {
          const response = nameErrorReply(err, name, existing.filter(project => project.id !== id).map(project => project.name));
          return reply.code(response.status).send(response.body);
        }
        name = cleanProjectName(name);
      }
      const imageErrors = importing ? [] : projectCatalogImageErrors(body);
      if (imageErrors.length) return reply.code(400).send({ error: 'invalid catalog extension', details: imageErrors });
      const updatedAt = nextProjectRevision(previous?.updatedAt);
      const saved: Project = { ...body, id, name, createdAt: previous?.createdAt ?? body.createdAt ?? updatedAt, updatedAt };
      // A reset to the template replaces the whole design with one save. What it replaces is kept as a version of its own:
      // as it is, the reset would be an autosave of the same person a few minutes later and coalesce away the snapshot of the
      // last minutes of work on the old design (versions.ts AUTOSAVE_COALESCE_MS).
      if (previous && headerString(req.headers['x-aidc-before']) === 'template-reset') {
        try {
          await recordVersion(ctx, previous, { kind: 'pre-reset', savedBy: userFromHeader(req.headers['x-aidc-user']), note: 'before the reset to the reference template' });
        } catch (error) { app.log.warn({ err: error }, 'pre-reset snapshot failed'); }
      }
      const receipt = headerString(req.headers['x-aidc-save-receipt']);
      await ctx.store.put(saved, { saveReceipt: receipt && /^[A-Za-z0-9_.-]{12,80}$/.test(receipt) ? receipt : undefined });
      try {
        // the editing session the save was made in: the lock it carries the token of (versions.ts — whose autosave replaces whose)
        const lock = locks.active(id);
        const session = lock && headerString(req.headers['x-aidc-lock']) === lock.token ? lock.clientId : undefined;
        await recordVersion(ctx, saved, { kind: 'autosave', savedBy: userFromHeader(req.headers['x-aidc-user']), session });
      } catch (error) { app.log.warn({ err: error }, 'version snapshot failed'); }
      reply.header('etag', `"${updatedAt}"`);
      return reply.code(previous ? 200 : 201).send(saved);
    } finally {
      releaseNames?.();
      releaseProject();
    }
  });
}

