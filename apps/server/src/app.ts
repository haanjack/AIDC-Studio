import { createInferenceXBaselineReader, inferenceXBaselineFile } from './inferencexBaseline.ts';
import { importInferenceXBaseline } from './inferencexImport.ts';
import { registerOperationsRoutes } from './operations.ts';
import { registerNativeViewRoutes, type NativeViewOptions } from './nativeView.ts';
import cors from '@fastify/cors';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance, type FastifyReply } from 'fastify';
import { existsSync, statSync } from 'node:fs';
import { join, normalize, resolve } from 'node:path';
import releaseManifest from '../../../package.json' with { type: 'json' };
import {
  analyzeProject,
  analyzeProjectSummary,
  cableTypes,
  catalogItems,
  EXPORT_FORMATS,
  inferenceXApiUrl,
  inferenceXModelName,
  resolveCatalog,
  upgradeProject,
  validateProjectFile,
  withCatalog,
  type AnalyzeProjectOptions,
  type CatalogLibrary,
  type InferenceXBaseline,
  type ExportFormat,
  type Project,
  type ProjectAnalysis,
  type ProjectSummaryMetrics,
} from '../../../packages/core/src/index.ts';
import { closeAllExportJobs, runExportJob } from './export.ts';
import { CatalogStore, catalogLibraryErrors, libraryRevision, projectCatalogImageErrors } from './catalogStore.ts';
import { DEFAULTS, DATA_DIR_OVERRIDE_FILE, DATA_DIR_SOURCE } from './paths.ts';
import { isProjectLike, isValidId, ProjectStore, summarize } from './storage.ts';
import { closeAllThermalJobs, encodeThermalResult, runThermalJob, ThermalNotReadyError } from './thermal.ts';
// v2 2차 (T8): route modules — bodies live in their own files; app.ts only registers them
import { registerLlmAccess, registerLlmRoutes } from './llm.ts';
import { endpointLocality, isLoopbackHost } from './llmSettings.ts';
import { registerSettingsRoutes } from './settings.ts';
import { acquireMutex, parseIfMatch, registerVersionRoutes } from './versions.ts';
import { headerString, redactUrl, registerLockRoutes, routedPath } from './locks.ts';
import { isLocalRequest, parseProxyTrust, peerAddress } from './localRequest.ts';
// v2-2 project management: list · create (templates / copy) · recoverable delete (trash) · restore · rename rule
import { PROJECT_ROUTE_PARAM_LENGTH, registerProjectRoutes } from './projects.ts';
import { createLatestReleaseLookup } from './releaseInfo.ts';

export interface ServerOptions {
  dataDir?: string;
  /** stored data-dir override file (settings.ts tests inject a temp path) */
  dataDirOverrideFile?: string;
  webDist?: string;
  publicAssets?: string;
  templatesRoot?: string;
  thermalModule?: string;
  logger?: boolean;
  /** seed the reference project when the store is empty */
  seed?: boolean;
  /** directory of the server-global catalog library (custom.json); default `<dataDir>/../catalog` (S3) */
  catalogDir?: string;
  /** deleted projects (recoverable); default `<dataDir>/../trash` */
  trashDir?: string;
  nativeView?: NativeViewOptions;
}

const inferenceXCache = new Map<string, { expiresAt: number; fetchedAt: string; rows: unknown[] }>();

/**
 * Server-global catalog library (stream S3 fills this from data/catalog/*.json via GET/PUT /api/catalog/custom).
 * Every request that resolves catalog ids runs inside `withCatalog(resolveCatalog(project, library), …)`.
 */
let lastLibrary: CatalogLibrary = { items: [], cables: [] };
export function getCatalogLibrary(): CatalogLibrary {
  return lastLibrary;
}
/** Run a synchronous function with the project's effective catalog (builtin ∪ library ∪ project extensions). */
function withProjectCatalog<T>(library: CatalogLibrary, project: Project | null | undefined, fn: () => T): T {
  return withCatalog(resolveCatalog(project ?? undefined, library), fn);
}

export type AnalyzeOutcome = { ok: true; analysis: ProjectAnalysis } | { ok: false; status: number; message: string };
export type AnalyzeSummaryOutcome = { ok: true; summary: ProjectSummaryMetrics } | { ok: false; status: number; message: string };

/** What v2 2차 route modules (llm.ts, versions.ts, locks.ts) get from buildServer. */
export interface RouteContext {
  /** project store directory (versions / locks live in sibling folders — r2-platform.md §4) */
  dataDir: string;
  /** recoverable deletes: <trashDir>/<id>-<timestamp>/ (projects.ts) */
  trashDir: string;
  /** persisted edit locks (locks.ts); default <dataDir>/.locks/locks.json */
  locksFile?: string;
  /** stored data-dir override (settings.ts); default <package>/data/settings/data-dir.json */
  dataDirOverrideFile: string;
  /** how the effective dataDir was chosen: injected option · env · stored setting · deployment default */
  dataDirSource: 'option' | 'env' | 'file' | 'default';
  store: ProjectStore;
  /** server-global catalog library (mutated in place by PUT /api/catalog/custom) */
  library: CatalogLibrary;
  /** analyze under builtin ∪ library ∪ project catalog */
  analyze(project: Project, opts?: AnalyzeProjectOptions): AnalyzeOutcome;
  /** lightweight 5-metric summary under builtin ∪ library ∪ project catalog (for version snapshots) */
  analyzeSummary(project: Project): AnalyzeSummaryOutcome;
}

function tryAnalyze(library: CatalogLibrary, project: Project, benchmarkBaseline?: InferenceXBaseline, opts?: AnalyzeProjectOptions): AnalyzeOutcome {
  try {
    // analyzeProject resolves project.catalogExtensions itself; the wrapper adds the server library
    return { ok: true, analysis: withProjectCatalog(library, project, () => analyzeProject(project, benchmarkBaseline, opts)) };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    return { ok: false, status: /not implemented/i.test(message) ? 501 : 500, message };
  }
}

function tryAnalyzeSummary(library: CatalogLibrary, project: Project): AnalyzeSummaryOutcome {
  try {
    return { ok: true, summary: withProjectCatalog(library, project, () => analyzeProjectSummary(project)) };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    return { ok: false, status: /not implemented/i.test(message) ? 501 : 500, message };
  }
}

function sendZip(reply: FastifyReply, zip: { buffer: Buffer; filename: string }) {
  return reply
    .header('content-type', 'application/zip')
    .header('content-disposition', `attachment; filename="${zip.filename}"`)
    .header('content-length', zip.buffer.length)
    .send(zip.buffer);
}

export async function buildServer(opts: ServerOptions = {}): Promise<FastifyInstance> {
  // read once here, so that a value that cannot be read stops the server before it listens
  parseProxyTrust();
  const cfg = {
    dataDir: opts.dataDir ?? DEFAULTS.dataDir,
    webDist: opts.webDist ?? DEFAULTS.webDist,
    publicAssets: opts.publicAssets ?? DEFAULTS.publicAssets,
    templatesRoot: opts.templatesRoot ?? DEFAULTS.templatesRoot,
    thermalModule: opts.thermalModule ?? DEFAULTS.thermalModule,
  };
  // polish v2 2차: request logs never carry secrets / lock tokens from query strings
  const logger = opts.logger ? { serializers: { req: (r: { method: string; url: string; hostname?: string; ip?: string }) => ({ method: r.method, url: redactUrl(r.url), hostname: r.hostname, remoteAddress: r.ip }) } } : false;
  const app = Fastify({ logger, bodyLimit: 32 * 1024 * 1024, requestTimeout: 120_000, routerOptions: { maxParamLength: PROJECT_ROUTE_PARAM_LENGTH } });
  registerLlmAccess(app);
  app.addHook('onRequest', async (req, reply) => {
    const path = routedPath(req);
    if (!path.startsWith('/api/') || path === '/api/chat' || path.startsWith('/api/llm/')) return;
    const host = req.headers.host;
    const sharedSecretConfigured = !!process.env.AIDC_SHARED_SECRET;
    // the server's own browser, or a client a trusted proxy names as that (AIDC_TRUST_PROXY): the one whose Host is held to this computer
    const loopbackClient = isLocalRequest(req);
    const tlsProxy = sharedSecretConfigured && isLoopbackHost(peerAddress(req)) && req.headers['x-forwarded-proto'] === 'https';
    const self = `${tlsProxy ? 'https' : req.protocol}://${host ?? ''}`;
    if (!host || /[/?#@\s\\]/.test(host) || !URL.canParse(self)) return reply.code(403).send({ error: 'Invalid request host' });
    const authority = new URL(self);
    if (loopbackClient && !sharedSecretConfigured) {
      const loc = endpointLocality(authority.origin);
      if (loc !== 'loopback' && loc !== 'lan') return reply.code(403).send({ error: 'Invalid request host' });
    }
    const origin = req.headers.origin;
    let originAllowed = true;
    if (origin) {
      if (origin === authority.origin) {
        originAllowed = true;
      } else {
        try {
          const parsed = new URL(origin);
          originAllowed = isLoopbackHost(authority.hostname) && isLoopbackHost(parsed.hostname) && (parsed.protocol === 'http:' || parsed.protocol === 'https:');
        } catch {
          originAllowed = false;
        }
      }
      if (!originAllowed) return reply.code(403).send({ error: 'Cross-origin API requests are not allowed' });
    }
    const site = req.headers['sec-fetch-site'];
    if (site && site !== 'same-origin' && site !== 'none') {
      const localSameSite = site === 'same-site' && !!origin && originAllowed && isLoopbackHost(authority.hostname);
      if (!localSameSite) return reply.code(403).send({ error: 'Cross-origin API requests are not allowed' });
    }
  });
  await app.register(cors, { origin: false, exposedHeaders: ['content-disposition'] });
  await registerNativeViewRoutes(app, cfg, opts.nativeView);

  const library: CatalogLibrary = { items: [], cables: [] };
  lastLibrary = library;
  // its revision (a digest of its content), for the saves made on a condition — see libraryRevision
  let libraryRev = libraryRevision(library);
  const readBaseline = createInferenceXBaselineReader(inferenceXBaselineFile(cfg.dataDir));
  const benchmarkBaseline = () => readBaseline().snapshot;
  const analyze = (project: Project, opts?: AnalyzeProjectOptions) => tryAnalyze(library, project, benchmarkBaseline(), opts);
  const analyzeSummary = (project: Project) => tryAnalyzeSummary(library, project);
  app.get('/api/inferencex/baseline', async () => benchmarkBaseline() ?? { datasets: {} });
  app.get<{ Querystring: { revision?: string } }>('/api/inferencex/baseline/sync', async (req, reply) => {
    const { revision, snapshot } = readBaseline();
    reply.header('Cache-Control', 'no-store');
    return req.query.revision === revision ? { revision } : { revision, baseline: snapshot ?? { datasets: {} } };
  });
  const store = new ProjectStore(cfg.dataDir, library);
  await store.init();
  if (opts.seed) await store.seedIfEmpty();

  // S3: server-global catalog library (data/catalog/custom.json) → the module-level `library` (mutated in place)
  const catalogStore = new CatalogStore(opts.catalogDir ?? resolve(cfg.dataDir, '..', 'catalog'));
  await catalogStore.init();
  {
    const loaded = await catalogStore.load();
    library.items = loaded.library.items;
    library.cables = loaded.library.cables;
    libraryRev = libraryRevision(library);
    if (loaded.errors.length) app.log.warn({ errors: loaded.errors }, 'catalog library ignored (invalid custom.json)');
  }

  const zipCfg = { templatesRoot: cfg.templatesRoot, modelsDir: join(cfg.publicAssets, 'models') };

  app.setErrorHandler((err: Error & { statusCode?: number }, _req, reply) => {
    const status = err.statusCode && err.statusCode >= 400 ? err.statusCode : 500;
    if (status >= 500) app.log.error(err);
    void reply.code(status).send({ error: err.message });
  });

  // ─────────── meta ───────────
  app.get('/api/health', async () => ({
    ok: true,
    name: 'aidc-studio',
    version: releaseManifest.version,
    releaseRuntime: { platform: process.platform, arch: process.arch, edition: process.env.AIDC_RELEASE_EDITION === 'desktop' ? 'desktop' : 'server' },
    time: new Date().toISOString(),
    dataDir: cfg.dataDir,
    webBuilt: existsSync(join(cfg.webDist, 'index.html')),
    // clients enable New / Delete / Recently deleted only against a server with recoverable deletes
    features: ['project-trash', 'trash-purge', 'if-match-required', 'data-dir-settings', 'inferencex-baseline-import'],
  }));
  const latestRelease = createLatestReleaseLookup(process.env.AIDC_RELEASE_READ_TOKEN?.trim());
  app.get('/api/release/latest', async (_req, reply) => {
    reply.header('Cache-Control', 'no-store');
    return { release: await latestRelease() };
  });

  // builtin ∪ server library (project extensions travel with the project itself)
  app.get('/api/catalog', async () => withCatalog(resolveCatalog(undefined, library), () => ({ items: catalogItems(), cables: cableTypes() })));

  // Public, read-only benchmark bridge. The upstream API has no browser CORS contract, so the local server performs the
  // fixed-origin request; clients still rank rows against topology, precision, ISL/OSL and SLO locally.
  app.get<{ Querystring: { presetId?: string; sequence?: string; refresh?: string } }>('/api/inferencex/benchmarks', async (req, reply) => {
    const publicModel = inferenceXModelName(req.query.presetId);
    if (!publicModel) return reply.code(400).send({ error: 'no exact InferenceX model mapping for this preset' });
    const sequence = req.query.sequence === 'agentic-traces' ? 'agentic-traces' as const : undefined;
    if (req.query.sequence && !sequence) return reply.code(400).send({ error: 'unsupported InferenceX sequence' });
    const cacheKey = `${publicModel}:${sequence ?? 'default'}`;
    const cached = inferenceXCache.get(cacheKey);
    const imported = benchmarkBaseline()?.datasets[req.query.presetId!];
    const importedRows = sequence ? imported?.agenticRows : imported?.rows;
    const useImport = () => imported && importedRows?.length
      ? { model: publicModel, rows: importedRows, fetchedAt: imported.fetchedAt, cached: true }
      : undefined;
    if (req.query.refresh !== 'true' && cached && cached.expiresAt > Date.now()) return { model: publicModel, rows: cached.rows, fetchedAt: cached.fetchedAt, cached: true };
    let upstream: Response;
    try {
      upstream = await fetch(inferenceXApiUrl(publicModel, sequence), { headers: { accept: 'application/json', 'user-agent': 'AIDC-Studio/0.1' }, redirect: 'error', signal: AbortSignal.timeout(15000) });
    } catch (error) {
      return useImport() ?? reply.code(502).send({ error: `InferenceX API unavailable: ${error instanceof Error ? error.message : String(error)}` });
    }
    if (!upstream.ok) return useImport() ?? reply.code(502).send({ error: `InferenceX API returned ${upstream.status}` });
    let body: unknown;
    try {
      const MAX_BENCH_BYTES = 8 * 1024 * 1024;
      if (upstream.body) {
        const reader = upstream.body.getReader();
        const decoder = new TextDecoder();
        let total = 0;
        let text = '';
        try {
          for (;;) {
            const part = await reader.read();
            if (part.done) { text += decoder.decode(); break; }
            total += part.value.byteLength;
            if (total > MAX_BENCH_BYTES) throw new Error('InferenceX response exceeded 8 MB');
            text += decoder.decode(part.value, { stream: true });
          }
        } finally {
          await reader.cancel().catch(() => undefined);
        }
        body = JSON.parse(text);
      } else {
        body = await upstream.json();
      }
    } catch {
      body = undefined;
    }
    if (!Array.isArray(body)) return useImport() ?? reply.code(502).send({ error: 'InferenceX API returned an unexpected response shape' });
    const rows = body.slice(0, 5000);
    const fetchedAt = new Date().toISOString();
    inferenceXCache.set(cacheKey, { expiresAt: Date.now() + 15 * 60_000, fetchedAt, rows });
    return { model: publicModel, rows, fetchedAt, cached: false };
  });

  // ─────────── S3: server-global catalog library (data/catalog/custom.json) ───────────
  // loadError: the file on disk is not a library, so the library is empty until it is put right or replaced.
  // revision: of the library as it is — a field, and the ETag. A save is made on it (If-Match), as a project's is.
  app.get('/api/catalog/custom', async (_req, reply) => {
    reply.header('etag', `"${libraryRev}"`);
    return {
      items: library.items ?? [], cables: library.cables ?? [], file: catalogStore.file, revision: libraryRev,
      ...(catalogStore.loadErrors().length ? { loadError: catalogStore.loadErrors().slice(0, 50) } : {}),
    };
  });

  app.put('/api/catalog/custom', { bodyLimit: 8 * 1024 * 1024 }, async (req, reply) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const errors = catalogLibraryErrors(body);
    if (errors.length) return reply.code(400).send({ error: 'invalid catalog library', errors: errors.slice(0, 50) });
    const tags = parseIfMatch(headerString(req.headers['if-match']));
    const unlock = await acquireMutex(`catalog:${catalogStore.file}`);
    try {
      // A save replaces the library whole. Made on a revision that is no longer current, it would take away what was saved
      // in the meantime — by another editor, or by whoever came while this one was offline — and neither would be told.
      // It is refused, with the library as it is: to be merged with and made again on its revision.
      if (tags && !tags.includes('*') && !tags.includes(libraryRev)) {
        return reply.code(412).send({
          code: 'library-changed', error: 'the catalog library was changed since your base revision — merge and save again',
          revision: libraryRev, items: library.items ?? [], cables: library.cables ?? [],
        });
      }
      const saved = await catalogStore.save({ items: body.items as CatalogLibrary['items'], cables: body.cables as CatalogLibrary['cables'] });
      library.items = saved.items;
      library.cables = saved.cables;
      libraryRev = libraryRevision(library);
      reply.header('etag', `"${libraryRev}"`);
      // setAside: the file that could not be loaded, copied aside as it was replaced by this save.
      return { items: saved.items, cables: saved.cables, file: catalogStore.file, revision: libraryRev, ...(catalogStore.setAside ? { setAside: catalogStore.setAside } : {}) };
    } finally {
      unlock();
    }
  });

  // ─────────── projects ───────────
  // Project list and mutations are registered in projects.ts.

  app.get<{ Params: { id: string } }>('/api/projects/:id', async (req, reply) => {
    if (!isValidId(req.params.id)) return reply.code(400).send({ error: 'invalid project id' });
    const p = await store.get(req.params.id);
    if (typeof p?.updatedAt === 'string') reply.header('etag', `"${p.updatedAt}"`);
    return p ?? reply.code(404).send({ error: 'project not found' });
  });

  app.get<{ Params: { id: string }; Querystring: { revision?: string } }>('/api/projects/:id/comparison-source', async (req, reply) => {
    if (!isValidId(req.params.id)) return reply.code(400).send({ error: 'invalid project id' });
    reply.header('cache-control', 'no-store');
    const source = await store.comparisonSource(req.params.id, req.query.revision);
    return source ?? reply.code(404).send({ error: 'project not found' });
  });

  app.get<{ Params: { id: string } }>('/api/projects/:id/summary', async (req, reply) => {
    if (!isValidId(req.params.id)) return reply.code(400).send({ error: 'invalid project id' });
    const p = await store.get(req.params.id);
    return p ? withProjectCatalog(library, p, () => summarize(p)) : reply.code(404).send({ error: 'project not found' });
  });

  const validateInputProject = (raw: unknown): { project: Project } | { error: string } => {
    const checked = validateProjectFile(raw);
    if ('field' in checked) return { error: `invalid project field: ${checked.field}` };
    const extErrors = projectCatalogImageErrors(checked.project);
    if (extErrors.length) return { error: extErrors[0] };
    return { project: checked.project };
  };

  // ─────────── analysis ───────────
  app.post('/api/analyze', async (req, reply) => {
    const body = req.body as Record<string, unknown> | undefined;
    const rawProject = isProjectLike(body) ? body : isProjectLike(body?.project) ? body!.project : null;
    if (!rawProject) return reply.code(400).send({ error: 'body must be a Project or { project }' });
    const checked = validateInputProject(rawProject);
    if ('error' in checked) return reply.code(400).send({ error: checked.error });
    const out = analyze(checked.project);
    return out.ok ? out.analysis : reply.code(out.status).send({ error: out.message });
  });

  // ─────────── export ───────────
  const exportHandler = async (project: Project, format: string, reply: FastifyReply) => {
    if (!EXPORT_FORMATS.includes(format as ExportFormat)) return reply.code(400).send({ error: `unknown format '${format}' (expected ${EXPORT_FORMATS.join(', ')})` });
    try {
      // the bundle, the analysis of the project it is built from included, is made in a worker thread (export.ts): on this thread
      // it took the event loop for as long as it took to make — seconds, for a hall of a few hundred items
      const zip = await runExportJob({ project, format: format as ExportFormat, library: { items: library.items, cables: library.cables }, baseline: benchmarkBaseline(), templatesRoot: zipCfg.templatesRoot, modelsDir: zipCfg.modelsDir });
      return sendZip(reply, zip);
    } catch (e) {
      const status = (e as { statusCode?: unknown }).statusCode;
      if (typeof status === 'number' && status >= 400 && status < 600) return reply.code(status).send({ error: (e as Error).message });
      throw e;
    }
  };

  app.post<{ Params: { format: string } }>('/api/export/:format', async (req, reply) => {
    const body = req.body as Record<string, unknown> | undefined;
    const rawProject = isProjectLike(body?.project) ? body!.project : isProjectLike(body) ? body : null;
    if (!rawProject) return reply.code(400).send({ error: 'body must be { project } or a Project' });
    const checked = validateInputProject(rawProject);
    if ('error' in checked) return reply.code(400).send({ error: checked.error });
    // Always compute analysis server-side rather than trusting unvalidated client analysis blobs in generated scripts.
    return exportHandler(checked.project, req.params.format, reply);
  });

  app.get<{ Params: { id: string; format: string } }>('/api/projects/:id/export/:format', async (req, reply) => {
    if (!isValidId(req.params.id)) return reply.code(400).send({ error: 'invalid project id' });
    const p = await store.get(req.params.id);
    if (!p) return reply.code(404).send({ error: 'project not found' });
    return exportHandler(p, req.params.format, reply);
  });

  // ─────────── thermal ───────────
  app.addHook('onClose', async () => { await closeAllThermalJobs(); await closeAllExportJobs(); });
  app.post('/api/thermal', async (req, reply) => {
    const body = (req.body ?? {}) as { project?: unknown; options?: unknown; timeoutMs?: unknown };
    if (!isProjectLike(body.project)) return reply.code(400).send({ error: 'body must be { project, options }' });
    const checked = validateInputProject(body.project);
    if ('error' in checked) return reply.code(400).send({ error: checked.error });
    if (body.options !== undefined && (typeof body.options !== 'object' || body.options === null || Array.isArray(body.options))) {
      return reply.code(400).send({ error: 'options must be a plain object' });
    }
    if (body.timeoutMs !== undefined && (typeof body.timeoutMs !== 'number' || !Number.isFinite(body.timeoutMs) || body.timeoutMs <= 0)) {
      return reply.code(400).send({ error: 'timeoutMs must be a positive finite number' });
    }
    const rawOpts = (body.options ?? {}) as Record<string, unknown>;
    if (rawOpts.cellSize !== undefined && (typeof rawOpts.cellSize !== 'number' || !Number.isFinite(rawOpts.cellSize) || rawOpts.cellSize < 0.05 || rawOpts.cellSize > 5)) {
      return reply.code(400).send({ error: 'options.cellSize must be between 0.05 and 5 m' });
    }
    if (rawOpts.maxSteps !== undefined && (typeof rawOpts.maxSteps !== 'number' || !Number.isFinite(rawOpts.maxSteps) || rawOpts.maxSteps < 1 || rawOpts.maxSteps > 5000)) {
      return reply.code(400).send({ error: 'options.maxSteps must be between 1 and 5000' });
    }
    const options = { hallId: checked.project.halls[0]?.id, ...rawOpts };
    const controller = new AbortController();
    const onClose = () => { if (!reply.raw.writableEnded) controller.abort(); };
    reply.raw.once('close', onClose);
    try {
      // the worker thread activates resolveCatalog(project, library) itself (thermal-worker.ts)
      const result = await runThermalJob(checked.project, options, body.timeoutMs ?? 10 * 60_000, cfg.thermalModule, library, controller.signal);
      return encodeThermalResult(result);
    } catch (e) {
      if (e instanceof ThermalNotReadyError) return reply.code(501).send({ error: e.message });
      if (e instanceof Error && /^thermal: /.test(e.message)) return reply.code(400).send({ error: e.message });
      throw e;
    } finally {
      reply.raw.off('close', onClose);
    }
  });

  // ─────────── v2 2차 (T8): LLM Q&A · version history · project locks ───────────
  const routeCtx: RouteContext = {
    dataDir: cfg.dataDir,
    trashDir: opts.trashDir ?? resolve(cfg.dataDir, '..', 'trash'),
    dataDirOverrideFile: opts.dataDirOverrideFile ?? DATA_DIR_OVERRIDE_FILE,
    dataDirSource: opts.dataDir ? 'option' : DATA_DIR_SOURCE,
    store,
    library,
    analyze,
    analyzeSummary,
  };
  await registerSettingsRoutes(app, routeCtx);
  await registerLlmRoutes(app, routeCtx);
  await registerVersionRoutes(app, routeCtx);
  await registerLockRoutes(app, routeCtx);
  let importingBaseline: ReturnType<typeof importInferenceXBaseline> | undefined;
  app.post('/api/inferencex/baseline/refresh', async (_req, reply) => {
    importingBaseline ??= importInferenceXBaseline(cfg.dataDir).finally(() => { importingBaseline = undefined; });
    const { imported, models, regression } = await importingBaseline;
    if (!imported) return reply.code(502).send({ error: 'InferenceX returned no usable benchmark reports', models });
    inferenceXCache.clear();
    return { imported, models, regression };
  });
  await registerProjectRoutes(app, routeCtx);
  await registerOperationsRoutes(app, routeCtx);

  // ─────────── static web app + assets ───────────
  const hasDist = existsSync(join(cfg.webDist, 'index.html'));
  const hasAssets = existsSync(cfg.publicAssets);
  if (hasDist) {
    await app.register(fastifyStatic, { root: cfg.webDist, prefix: '/' });
  } else if (hasAssets) {
    await app.register(fastifyStatic, { root: cfg.publicAssets, prefix: '/assets/' });
    app.get('/', async (_req, reply) =>
      reply.type('text/html').send('<h1>AIDC Studio API</h1><p>Web app not built. Run <code>npm run build</code> or use the Vite dev server (<code>npm run dev</code>).</p>'),
    );
  }

  app.setNotFoundHandler(async (req, reply) => {
    let path: string;
    try {
      path = decodeURIComponent(req.url.split('?')[0]);
    } catch {
      return reply.code(400).send({ error: 'invalid URL encoding' });
    }
    if (path.startsWith('/api/')) return reply.code(404).send({ error: 'not found' });
    if (hasDist && hasAssets && path.startsWith('/assets/')) {
      const rel = normalize(path.slice('/assets/'.length));
      const abs = join(cfg.publicAssets, rel);
      if (!rel.startsWith('..') && existsSync(abs) && statSync(abs).isFile()) return reply.sendFile(rel, cfg.publicAssets);
    }
    if (hasDist && req.method === 'GET' && !/\.[a-z0-9]+$/i.test(path)) return reply.sendFile('index.html', cfg.webDist);
    return reply.code(404).send({ error: 'not found' });
  });

  return app;
}
