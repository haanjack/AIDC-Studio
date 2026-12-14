// Saved-version history + two-version comparison (stream T8, DECISIONS-v2 #12, DECISIONS-v2-2 §C, r2-platform.md §4).
//
// Storage: history folders beside the project files — <dataDir>/<projectId>.versions/{index.json, <versionId>.json}
// (ProjectStore.list() only reads *.json files, so the folders are invisible to it). Retention: the newest 50 versions.
//
// A snapshot is stored on every successful project save (PUT /api/projects/:id) whose content changed. Consecutive
// autosaves by the same person within 10 min replace the previous autosave snapshot (autosave fires 1.5 s after each
// edit; without coalescing 50 versions would cover a few minutes of work). Manual versions, pre-restore,
// pre-force-release and conflict copies are always kept.
//
// Save preconditions (PUT /api/projects/:id in projects.ts):
//   If-Match: "<updatedAt>" of the client's base revision → 412 { error, rev } when the head moved (RFC 9110 §13.1.1);
//   backlog T3 (5): a PUT without If-Match on an existing project → 428 { code: 'if-match-required' } (RFC 6585 §3); a first save of a
//   new id needs none; `If-Match: *` is an explicit "overwrite whatever is there". An active lock held by another client → 423 { lock } unless
//   the request carries the lock token in `x-aidc-lock`. `x-aidc-user` (URI-encoded display name) = savedBy.
//   GET/PUT responses carry `ETag: "<updatedAt>"`.
//
// Routes:
//   GET  /api/projects/:id/versions                 → StoredVersion[] (newest first)
//   POST /api/projects/:id/versions                 { note?, savedBy?, kind?: 'manual'|'conflict-copy', project? } → 201 StoredVersion
//   GET  /api/projects/:id/versions/:vid            → Project snapshot
//   POST /api/projects/:id/versions/:vid/restore    { savedBy? } → { project, preRestore }
//   GET  /api/projects/:id/diff?from=<vid|current>&to=<vid|current> → { from, to, diff, kpisFrom, kpisTo, byCategory, changedFields }
import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import {
  diffProjectsDetailed, projectContentKey, resolveCatalog, withCatalog, type Project, type ProjectVersion,
  upgradeProject,
  validateProjectFile,
} from '../../../packages/core/src/index.ts';
import type { RouteContext } from './app.ts';
import { projectCatalogImageErrors } from './catalogStore.ts';
import { cleanDisplayName, headerString, lockManagerFor, userFromHeader } from './locks.ts';
import { isProjectLike, isValidId, nextProjectRevision, writeFileAtomically } from './storage.ts';

/** Versions kept per project — DECISIONS-v2-2 §C. */
export const VERSION_RETENTION = 50;
/** Autosaves by the same person within this window replace the previous autosave snapshot — estimate. */
export const AUTOSAVE_COALESCE_MS = 10 * 60_000;

export type VersionKind = 'autosave' | 'manual' | 'pre-restore' | 'pre-force-release' | 'pre-reset' | 'conflict-copy';

export interface StoredVersion extends ProjectVersion {
  kind: VersionKind;
  sha256: string;
  bytes: number;
  /** the editing session an autosave was made in (the client id of the lock it was saved under): consecutive autosaves of one session replace each other */
  session?: string;
}

// ─────────── per-key async mutex (single process) ───────────
const chains = new Map<string, Promise<void>>();
export async function acquireMutex(key: string): Promise<() => void> {
  const prev = chains.get(key) ?? Promise.resolve();
  let unlock!: () => void;
  const mine = new Promise<void>((r) => (unlock = r));
  const tail = prev.then(() => mine);
  chains.set(key, tail);
  await prev;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    unlock();
    if (chains.get(key) === tail) chains.delete(key);
  };
}

const versionsDir = (ctx: RouteContext, projectId: string) => join(ctx.dataDir, `${projectId}.versions`);

const MAX_CONFLICT_COPIES = 10;

async function readIndexState(ctx: RouteContext, projectId: string): Promise<{ entries: StoredVersion[]; recoveredCorrupt: boolean }> {
  const dir = versionsDir(ctx, projectId);
  const indexFile = join(dir, 'index.json');
  let rawIndex: string;
  try {
    rawIndex = await readFile(indexFile, 'utf8');
  } catch {
    return { entries: [], recoveredCorrupt: false };
  }
  try {
    const list = JSON.parse(rawIndex) as StoredVersion[];
    // The directory identifies the project even if a trash restore assigned a different ID.
    if (Array.isArray(list)) return { entries: list.map(version => ({ ...version, projectId })), recoveredCorrupt: false };
  } catch {
    /* malformed JSON — recover below */
  }
  // Index file is unreadable JSON: reconstruct entries from remaining snapshot files
  // so existing history snapshots on disk are never silently orphaned.
  try {
    const names = (await readdir(dir)).filter((n) => /^v.+\.json$/.test(n)).sort();
    const recovered: StoredVersion[] = [];
    for (const name of names) {
      const id = name.slice(0, -5);
      try {
        const raw = await readFile(join(dir, name), 'utf8');
        const parsed = JSON.parse(raw) as Project;
        const sha256 = createHash('sha256').update(projectContentKey(parsed)).digest('hex');
        recovered.push({
          id,
          projectId,
          savedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
          summary: { gpus: 0, racks: 0, itMW: 0, capexUSD: 0 },
          kind: 'manual',
          sha256,
          bytes: Buffer.byteLength(raw),
        });
      } catch { /* skip unreadable snapshot */ }
    }
    return { entries: recovered, recoveredCorrupt: true };
  } catch {
    return { entries: [], recoveredCorrupt: false };
  }
}

async function readIndex(ctx: RouteContext, projectId: string): Promise<StoredVersion[]> {
  return (await readIndexState(ctx, projectId)).entries;
}

function versionId(now: Date, existing: StoredVersion[]): string {
  const base = `v${now.toISOString().replace(/[-:.]/g, '')}`;
  let id = base;
  for (let i = 2; existing.some((v) => v.id === id); i++) id = `${base}-${i}`;
  return id;
}

async function summaryOf(ctx: RouteContext, project: Project): Promise<ProjectVersion['summary']> {
  const out = await ctx.analyzeSummary(project);
  if (!out.ok) return { gpus: 0, racks: 0, itMW: 0, capexUSD: 0 };
  const s = out.summary;
  return { gpus: s.gpus, racks: s.racks, itMW: Math.round(s.itMW * 1000) / 1000, capexUSD: Math.round(s.capexUSD), rfs: s.readyForService };
}

/**
 * Store a snapshot for an active project. Skip an autosave whose content equals the newest version.
 * Serialised per project; prunes to VERSION_RETENTION.
 */
export async function recordVersion(ctx: RouteContext, project: Project, opts: { kind: VersionKind; savedBy?: string; note?: string; session?: string }): Promise<StoredVersion | null> {
  if (!isValidId(project.id)) return null;
  const release = await acquireMutex(`versions:${project.id}`);
  try {
    // Deletion moves the project and its version directory under this same lock.
    if (!await ctx.store.exists(project.id)) return null;
    const dir = versionsDir(ctx, project.id);
    await mkdir(dir, { recursive: true });
    const { entries: index, recoveredCorrupt } = await readIndexState(ctx, project.id);
    const persistRecovered = async () => {
      if (!recoveredCorrupt) return;
      await rename(join(dir, 'index.json'), join(dir, `index.corrupt.${Date.now()}.json`)).catch(() => undefined);
      await writeFileAtomically(join(dir, 'index.json'), JSON.stringify(index, null, 1)).catch(() => undefined);
    };
    const content = projectContentKey(project);
    const sha256 = createHash('sha256').update(content).digest('hex');
    const last = index[index.length - 1];
    const cleanNote = opts.note ? String(opts.note).slice(0, 500) : undefined;
    if (opts.kind === 'autosave' && last?.sha256 === sha256) { await persistRecovered(); return null; }
    if (opts.kind === 'pre-force-release' && last?.kind === 'pre-force-release' && last.sha256 === sha256) { await persistRecovered(); return last; }
    if (opts.kind === 'manual' && last?.kind === 'manual' && last.sha256 === sha256 && (last.note ?? '') === (cleanNote ?? '')) { await persistRecovered(); return last; }
    if (opts.kind === 'conflict-copy' && last?.kind === 'conflict-copy' && last.sha256 === sha256) { await persistRecovered(); return last; }
    const now = new Date();
    const id = versionId(now, index);
    const savedBy = opts.savedBy ? cleanDisplayName(opts.savedBy) : undefined;
    const session = opts.session ? String(opts.session).slice(0, 80) : undefined;
    let replaced: StoredVersion | undefined;
    if (opts.kind === 'autosave' && last?.kind === 'autosave' && now.getTime() - Date.parse(last.savedAt) < AUTOSAVE_COALESCE_MS) {
      // "By the same person" is the same editing session (the lock the save was made under), not the same display name: two people
      // who chose no name — or the same name — are two people. Measured: the next editor's first save, within the window, took the
      // previous one's last state out of the history and deleted its file. A version made without a lock has no session known; those
      // replace each other by name, as they did.
      const sameSession = session !== undefined || last.session !== undefined ? last.session === session : last.savedBy === savedBy;
      if (sameSession) replaced = index.pop();
    }
    const json = JSON.stringify(project);
    const version: StoredVersion = {
      id,
      projectId: project.id,
      savedAt: now.toISOString(),
      ...(savedBy ? { savedBy } : {}),
      ...(session ? { session } : {}),
      ...(cleanNote ? { note: cleanNote } : {}),
      summary: await summaryOf(ctx, project),
      kind: opts.kind,
      sha256,
      bytes: Buffer.byteLength(json),
    };
    const snapshot = join(dir, `${version.id}.json`);
    await writeFileAtomically(snapshot, json);
    index.push(version);
    const pruned: StoredVersion[] = [];
    // Keep conflict-copy and regular retention budgets separate so conflict copies never evict regular history.
    let conflictCount = 0;
    let regularCount = 0;
    for (const v of index) {
      if (v.kind === 'conflict-copy') conflictCount++;
      else regularCount++;
    }
    while (conflictCount > MAX_CONFLICT_COPIES) {
      const oldestConflict = index.findIndex((v) => v.kind === 'conflict-copy');
      if (oldestConflict < 0) break;
      pruned.push(...index.splice(oldestConflict, 1));
      conflictCount--;
    }
    while (regularCount > VERSION_RETENTION) {
      const oldestRegular = index.findIndex((v) => v.kind !== 'conflict-copy');
      if (oldestRegular < 0) break;
      pruned.push(...index.splice(oldestRegular, 1));
      regularCount--;
    }
    if (recoveredCorrupt) {
      await rename(join(dir, 'index.json'), join(dir, `index.corrupt.${Date.now()}.json`)).catch(() => undefined);
    }
    try {
      await writeFileAtomically(join(dir, 'index.json'), JSON.stringify(index, null, 1));
    } catch (error) {
      await rm(snapshot, { force: true }).catch(() => undefined);
      throw error;
    }
    for (const old of [...pruned, ...(replaced ? [replaced] : [])]) await rm(join(dir, `${old.id}.json`), { force: true });
    return version;
  } finally {
    release();
  }
}

/** The history as it is told to a client: newest first, and without the editing sessions (they are the server's to tell autosaves apart by). */
export async function listVersions(ctx: RouteContext, projectId: string): Promise<StoredVersion[]> {
  return (await readIndex(ctx, projectId)).slice().reverse().map(({ session: _session, ...version }) => version);
}

export async function readVersion(ctx: RouteContext, projectId: string, vid: string): Promise<Project | null> {
  if (!isValidId(vid) || vid === 'index') return null;
  try {
    const snapshot = JSON.parse(await readFile(join(versionsDir(ctx, projectId), `${vid}.json`), 'utf8')) as Project;
    const candidate = { ...snapshot, id: projectId };
    return withCatalog(resolveCatalog(candidate, ctx.library), () => upgradeProject(candidate));
  } catch {
    return null;
  }
}

export function parseIfMatch(v: string | undefined): string[] | null {
  if (!v) return null;
  return v.split(',').map((s) => s.trim().replace(/^W\//, '').replace(/^"|"$/g, '')).filter(Boolean);
}

export async function registerVersionRoutes(app: FastifyInstance, ctx: RouteContext): Promise<void> {
  const locks = lockManagerFor(app);

  // ─────────── routes ───────────
  app.get<{ Params: { id: string } }>('/api/projects/:id/versions', async (req, reply) => {
    if (!isValidId(req.params.id)) return reply.code(400).send({ error: 'invalid project id' });
    return listVersions(ctx, req.params.id);
  });

  app.post<{ Params: { id: string } }>('/api/projects/:id/versions', async (req, reply) => {
    const id = req.params.id;
    if (!isValidId(id)) return reply.code(400).send({ error: 'invalid project id' });
    const body = (req.body ?? {}) as { note?: unknown; savedBy?: unknown; kind?: unknown; project?: unknown };
    const kind: VersionKind = body.kind === 'conflict-copy' ? 'conflict-copy' : 'manual';
    if (kind === 'manual') {
      const allowed = locks.allowsWrite(id, headerString(req.headers['x-aidc-lock']));
      if (!allowed.ok) return reply.code(423).send({ error: `project is being edited by ${allowed.lock.holder}`, lock: allowed.lock });
    }
    let project: Project | null;
    if (body.project !== undefined) {
      if (!isProjectLike(body.project)) return reply.code(400).send({ error: 'project is not an AIDC project (schemaVersion 1)' });
      const checked = validateProjectFile({ ...body.project, id });
      if ('field' in checked) return reply.code(400).send({ error: `invalid AIDC project field: ${checked.field}`, field: checked.field });
      const imgErrs = projectCatalogImageErrors(checked.project);
      if (imgErrs.length) return reply.code(400).send({ error: 'invalid catalog extension image', details: imgErrs });
      project = checked.project;
    } else {
      project = await ctx.store.get(id);
      if (!project) return reply.code(404).send({ error: 'project not found' });
    }
    const savedBy = typeof body.savedBy === 'string' ? body.savedBy : userFromHeader(req.headers['x-aidc-user']);
    const v = await recordVersion(ctx, project, { kind, savedBy, note: typeof body.note === 'string' ? body.note : undefined });
    return v ? reply.code(201).send(v) : reply.code(404).send({ error: 'project not found' });
  });

  app.get<{ Params: { id: string; vid: string } }>('/api/projects/:id/versions/:vid', async (req, reply) => {
    if (!isValidId(req.params.id)) return reply.code(400).send({ error: 'invalid project id' });
    const p = await readVersion(ctx, req.params.id, req.params.vid);
    return p ?? reply.code(404).send({ error: 'version not found' });
  });

  app.post<{ Params: { id: string; vid: string } }>('/api/projects/:id/versions/:vid/restore', async (req, reply) => {
    const { id, vid } = req.params;
    if (!isValidId(id)) return reply.code(400).send({ error: 'invalid project id' });
    const release = await acquireMutex(`project:${id}`);
    try {
      const allowed = locks.allowsWrite(id, headerString(req.headers['x-aidc-lock']));
      if (!allowed.ok) return reply.code(423).send({ error: `project is being edited by ${allowed.lock.holder}`, lock: allowed.lock });
      const head = await ctx.store.get(id);
      if (!head) return reply.code(404).send({ error: 'project not found' });
      const snap = await readVersion(ctx, id, vid);
      if (!snap) return reply.code(404).send({ error: 'version not found' });
      const checkedSnap = validateProjectFile({ ...snap, id });
      if ('field' in checkedSnap) return reply.code(400).send({ error: `stored version is invalid (${checkedSnap.field})` });
      const snapImgErrs = projectCatalogImageErrors(checkedSnap.project);
      if (snapImgErrs.length) return reply.code(400).send({ error: 'stored version contains invalid catalog images', details: snapImgErrs });
      const body = (req.body ?? {}) as { savedBy?: unknown };
      const savedBy = typeof body.savedBy === 'string' ? body.savedBy : userFromHeader(req.headers['x-aidc-user']);
      const preRestore = await recordVersion(ctx, head, { kind: 'pre-restore', savedBy, note: `before restoring ${vid}` });
      const project: Project = { ...checkedSnap.project, id, name: head.name, createdAt: head.createdAt, updatedAt: nextProjectRevision(head.updatedAt) };
      await ctx.store.put(project);
      reply.header('etag', `"${project.updatedAt}"`);
      return { project, preRestore };
    } finally {
      release();
    }
  });

  app.post<{ Params: { id: string } }>('/api/projects/:id/restore-file', async (req, reply) => {
    const { id } = req.params;
    const checked = validateProjectFile(req.body);
    if ('field' in checked) return reply.code(400).send({ code: 'invalid-import', error: 'Invalid AIDC project file', field: checked.field });
    if (checked.project.id !== id) {
      return reply.code(400).send({ code: 'invalid-import', error: 'The project file does not match the project being restored', field: 'id' });
    }
    const revisions = parseIfMatch(headerString(req.headers['if-match']));
    if (!revisions || revisions.length !== 1 || !revisions[0] || revisions[0] === '*') {
      return reply.code(428).send({ code: 'import-revision-required', error: 'Review the current project before restoring it' });
    }
    const release = await acquireMutex(`project:${id}`);
    try {
      const current = await ctx.store.get(id);
      if (!current) return reply.code(404).send({ code: 'not-found', error: 'Project not found' });
      if (revisions[0] !== current.updatedAt) {
        return reply.code(412).send({ code: 'import-revision-changed', error: 'The saved project changed after the review' });
      }
      const allowed = locks.allowsWrite(id, headerString(req.headers['x-aidc-lock']));
      if (!allowed.ok) return reply.code(423).send({ code: 'locked', error: `Project is being edited by ${allowed.lock.holder}`, lock: allowed.lock });
      const project: Project = {
        ...checked.project, id, name: current.name, createdAt: current.createdAt,
        updatedAt: nextProjectRevision(current.updatedAt),
      };
      const imageErrors = projectCatalogImageErrors(project);
      if (imageErrors.length) return reply.code(400).send({ code: 'invalid-image', error: 'Invalid catalog extension in project file', details: imageErrors });
      const analysis = await ctx.analyze(project);
      if (!analysis.ok) return reply.code(422).send({ code: 'invalid-import', error: analysis.message });
      const preRestore = await recordVersion(ctx, current, { kind: 'pre-restore', savedBy: userFromHeader(req.headers['x-aidc-user']), note: 'Before restoring a project file' });
      await ctx.store.put(project);
      reply.header('etag', `"${project.updatedAt}"`);
      return { project, preRestore };
    } finally {
      release();
    }
  });

  app.get<{ Params: { id: string }; Querystring: { from?: string; to?: string } }>('/api/projects/:id/diff', async (req, reply) => {
    const id = req.params.id;
    if (!isValidId(id)) return reply.code(400).send({ error: 'invalid project id' });
    const load = async (ref: string | undefined): Promise<Project | null> => (!ref || ref === 'current' ? ctx.store.get(id) : readVersion(ctx, id, ref));
    const [a, b] = await Promise.all([load(req.query.from), load(req.query.to ?? 'current')]);
    if (!a || !b) return reply.code(404).send({ error: 'version not found' });
    const [outA, outB] = await Promise.all([ctx.analyze(a, { skipPlacement: true }), ctx.analyze(b, { skipPlacement: true })]);
    if (!outA.ok || !outB.ok) return reply.code(500).send({ error: `analysis failed: ${!outA.ok ? outA.message : !outB.ok ? outB.message : ''}` });
    const details = withCatalog(resolveCatalog(b, ctx.library), () => diffProjectsDetailed(a, b, { analysisA: outA.analysis, analysisB: outB.analysis }));
    return { from: req.query.from ?? 'current', to: req.query.to ?? 'current', ...details };
  });
}
